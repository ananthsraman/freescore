// Device-to-device sync: per-record merge (newest edit wins), dated tombstones for deletions, and a restore point before every merge.
// Designed so sync can never silently lose or clobber work:
//
//  • Every record carries updatedAt; deletions leave a dated tombstone. Merging is per item: the newest
//    version wins, whichever device it came from. Nothing is replaced wholesale.
//  • A restore point is taken before every sync (Backup › Restore Points), so a bad sync is one tap to undo.
//  • Two transports:
//      1. Sync file — works everywhere, no accounts: save a .freescore file to iCloud Drive / AirDrop /
//         USB on one device, open it on the other and choose "Sync". (Any freeScore backup works.)
//      2. Google Drive — one "Sync Now" button: only changed files are transferred, both ways.
import { state, db, loadState, notify, setSetting, getTombstones, setTombstones } from './db.js';
import { toast, fmtAgo } from './util.js';

const SYNC_STORES = ['scores', 'bookmarks', 'setlists', 'folders', 'hubs', 'goals', 'sessions'];
const KEY = { scores: 'id', bookmarks: 'id', setlists: 'id', folders: 'path', hubs: 'id', goals: 'id', sessions: 'id', annotations: 'key' };
const stamp = r => r?.updatedAt || r?.start || r?.createdAt || r?.addedAt || 0;

export const tombstones = getTombstones;

// ---------- Merge a remote manifest into this device ----------
// manifest: { scores:[], bookmarks:[], …, annotations:[], tombstones:{} }
// getFile(id) → Blob|null for files we don't have yet.
export async function mergeManifest(manifest, getFile, onProgress) {
  const { autoSnapshot } = await import('./backup.js');
  await autoSnapshot(true, 'Before sync');
  const localTomb = { ...(await getTombstones()) };
  const remoteTomb = manifest.tombstones || {};
  const stats = { added: 0, updated: 0, deleted: 0, files: 0 };
  for (const store of [...SYNC_STORES, 'annotations']) {
    const remote = manifest[store] || [];
    const local = new Map((await db.all(store)).map(r => [r[KEY[store]], r]));
    const puts = [];
    for (const r of remote) {
      if (!r) continue;
      const k = r[KEY[store]], mine = local.get(k), dead = localTomb[store + ':' + k];
      if (dead && dead >= stamp(r)) continue;                 // deleted here after their last edit
      if (!mine) { puts.push(r); stats.added++; local.set(k, r); }
      else if (stamp(r) > stamp(mine)) { puts.push(r); stats.updated++; local.set(k, r); }
    }
    if (puts.length) await db.putMany(store, puts);
    // their deletions
    const dels = [];
    for (const [tk, at] of Object.entries(remoteTomb)) {
      const i = tk.indexOf(':'); if (tk.slice(0, i) !== store) continue;
      const k = tk.slice(i + 1), mine = local.get(k);
      if (mine && at >= stamp(mine)) dels.push(k);
    }
    if (dels.length) { await db.delMany(store, dels); stats.deleted += dels.length; }
  }
  // merge tombstone lists
  for (const [k, at] of Object.entries(remoteTomb)) if (!localTomb[k] || localTomb[k] < at) localTomb[k] = at;
  await setTombstones(localTomb);
  // fetch files we're missing
  const need = new Set();
  for (const s of await db.all('scores')) { if (s.fileId) need.add(s.fileId); if (s.source?.fileId) need.add(s.source.fileId); for (const a of s.audio || []) a.fileId && need.add(a.fileId); }
  const have = new Set(await db.keys('files'));
  const missing = [...need].filter(id => !have.has(id));
  let i = 0;
  for (const id of missing) {
    i++; onProgress && onProgress(i, missing.length);
    const blob = await getFile(id);
    if (blob) { await db.put('files', { id, blob, name: id, size: blob.size }); stats.files++; }
  }
  for (const m of [state.scores, state.bookmarks, state.setlists, state.folders, state.hubs, state.goals]) m.clear();
  await loadState();
  await setSetting('lastSync', Date.now());
  notify('all');
  return stats;
}

export async function localManifest() {
  const m = { format: 'freescore-sync', version: 1, created: Date.now(), tombstones: await tombstones() };
  for (const st of [...SYNC_STORES, 'annotations']) m[st] = await db.all(st);
  return m;
}

export function describe(stats) {
  const parts = [];
  if (stats.added) parts.push(`${stats.added} new`);
  if (stats.updated) parts.push(`${stats.updated} updated`);
  if (stats.deleted) parts.push(`${stats.deleted} removed`);
  if (stats.files) parts.push(`${stats.files} files downloaded`);
  return parts.length ? 'Synced: ' + parts.join(', ') : 'Already up to date';
}
export const lastSyncText = () => state.settings.lastSync ? 'Last synced ' + fmtAgo(state.settings.lastSync) : 'Never synced';
