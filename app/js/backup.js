// Backup & restore: one-tap full-library backup (.standlight zip) to iCloud / USB drive / Google Drive /
// any Files location; streaming zip so big libraries work; merge or replace restore; daily automatic
// metadata snapshots; folder-structured PDF export; CSV metadata.
import { BACKUP_FORMAT, BACKUP_VERSION, MANIFEST, LEGACY } from './format.js';
import { state, db, setSetting, notify, loadState, storageEstimate, uid, getTombstones, setTombstones, scoreFileIds } from './db.js';
import { h, icon, btn, sheet, toast, confirmDlg, saveFile, fmtBytes, fmtAgo, pickFiles, download } from './util.js';
import { progressUI, exportCsvMetadata, importCsvMetadata } from './importer.js';
import { liveScores } from './model.js';

const META_STORES = ['scores', 'bookmarks', 'setlists', 'folders', 'hubs', 'goals', 'journal', 'sessions'];

// ---------- Optional password encryption (WebCrypto; nothing leaves the device) ----------
// File layout: "FSENC1\n" (7 bytes) + salt (16) + base IV (12) + chunk size (uint32, big-endian), then the
// ordinary .standlight zip in chunks, each sealed with AES-256-GCM (ciphertext + 16-byte tag). Chunk i uses the base
// IV with its last 4 bytes XORed with i, and authenticates [i as uint32, 1 if last chunk else 0] as additional data,
// so chunks can't be reordered, dropped or cut off. Working a chunk at a time keeps memory low for big libraries.
// Key: PBKDF2-SHA-256, 600,000 iterations. A wrong password or a damaged file fails the first bad chunk cleanly.
export const ENC_MAGIC = 'FSENC1\n';
export const ENC_ITERATIONS = 600000;
export const ENC_CHUNK = 4 * 1024 * 1024;
const MAGIC_BYTES = new TextEncoder().encode(ENC_MAGIC);
const HEADER = MAGIC_BYTES.length + 16 + 12 + 4, TAG = 16;
async function deriveKey(password, salt, iterations = ENC_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function chunkParams(baseIv, i, last) {
  const iv = baseIv.slice(); const dv = new DataView(iv.buffer); dv.setUint32(8, dv.getUint32(8) ^ i);
  const ad = new Uint8Array(5); new DataView(ad.buffer).setUint32(0, i); ad[4] = last ? 1 : 0;
  return { name: 'AES-GCM', iv, additionalData: ad };
}
export async function encryptBackup(blob, password, { chunkSize = ENC_CHUNK, onProgress } = {}) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, chunkSize);
  const parts = [MAGIC_BYTES, salt, iv, size], n = Math.max(1, Math.ceil(blob.size / chunkSize));
  for (let i = 0; i < n; i++) {
    const plain = await blob.slice(i * chunkSize, (i + 1) * chunkSize).arrayBuffer();
    parts.push(new Blob([await crypto.subtle.encrypt(chunkParams(iv, i, i === n - 1), key, plain)]));
    onProgress && onProgress(i + 1, n);
  }
  return new Blob(parts, { type: 'application/octet-stream' });
}
export async function isEncryptedBackup(file) {
  const head = new Uint8Array(await file.slice(0, MAGIC_BYTES.length).arrayBuffer());
  return head.length === MAGIC_BYTES.length && head.every((b, i) => b === MAGIC_BYTES[i]);
}
/** Returns the decrypted .standlight zip as a File, or throws Error('wrong-password') (wrong password or damaged file). */
export async function decryptBackup(file, password, { onProgress } = {}) {
  const head = new Uint8Array(await file.slice(0, HEADER).arrayBuffer());
  if (head.length < HEADER) throw new Error('wrong-password');
  const m = MAGIC_BYTES.length, salt = head.slice(m, m + 16), iv = head.slice(m + 16, m + 28);
  const chunkSize = new DataView(head.buffer).getUint32(m + 28);
  if (!chunkSize) throw new Error('wrong-password');
  const key = await deriveKey(password, salt);
  const body = file.size - HEADER, step = chunkSize + TAG, n = Math.max(1, Math.ceil(body / step)), parts = [];
  for (let i = 0; i < n; i++) {
    const ct = await file.slice(HEADER + i * step, HEADER + (i + 1) * step).arrayBuffer();
    try { parts.push(new Blob([await crypto.subtle.decrypt(chunkParams(iv, i, i === n - 1), key, ct)])); }
    catch { throw new Error('wrong-password'); }
    onProgress && onProgress(i + 1, n);
  }
  return new File(parts, file.name, { type: 'application/zip' });
}
/** Password sheet. confirm: ask twice (when encrypting). Resolves the password, or null if cancelled. */
export function passwordDlg({ title, confirm = false, note = '', error = '' }) {
  return new Promise(resolve => {
    let done = false;
    const p1 = h('input', { type: 'password', placeholder: 'Password', autocomplete: confirm ? 'new-password' : 'current-password', 'aria-label': 'Password' });
    const p2 = confirm ? h('input', { type: 'password', placeholder: 'Type it again', autocomplete: 'new-password', 'aria-label': 'Confirm password' }) : null;
    const msg = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.2em' }, role: 'alert' }, error);
    const submit = () => {
      if (confirm && p1.value.length < 8) { msg.textContent = 'Use at least 8 characters.'; return p1.focus(); }
      if (confirm && p1.value !== p2.value) { msg.textContent = "The two passwords don't match."; return p2.focus(); }
      if (!p1.value) return p1.focus();
      done = true; s.close(); resolve(p1.value);
    };
    for (const i of [p1, p2].filter(Boolean)) i.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    const s = sheet(title, h('div', { class: 'dlg' }, note ? h('p', { class: 'small muted' }, note) : null, p1, p2, msg,
      h('div', { class: 'row end gap' }, btn('Cancel', () => { done = true; s.close(); resolve(null); }), btn(confirm ? 'Encrypt' : 'Unlock', submit, { class: 'primary' }))),
      { size: 'small', right: h('span'), onClose: () => { if (!done) resolve(null); } });
    setTimeout(() => p1.focus(), 60);
  });
}


// ---------- Build ----------
export async function buildBackupZip({ scoreIds = null, setlistIds = null, includeSettings = true, title = 'Standlight Backup', onProgress } = {}) {
  const { Zip, ZipPassThrough, strToU8 } = window.fflate;
  const chunks = [];
  let err = null;
  const zip = new Zip((e, data) => { if (e) err = e; else chunks.push(data); });
  const scores = scoreIds ? scoreIds.map(id => state.scores.get(id)).filter(Boolean) : Array.from(state.scores.values());
  const scoreSet = new Set(scores.map(s => s.id));
  const manifest = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, created: Date.now(), title, tombstones: scoreIds ? {} : await getTombstones(),
    scores, bookmarks: Array.from(state.bookmarks.values()).filter(b => scoreSet.has(b.scoreId)),
    setlists: setlistIds ? setlistIds.map(id => state.setlists.get(id)) : (scoreIds ? [] : Array.from(state.setlists.values())),
    folders: scoreIds ? [] : Array.from(state.folders.values()),
    hubs: scoreIds ? [] : Array.from(state.hubs.values()),
    goals: scoreIds ? [] : Array.from(state.goals.values()),
    journal: scoreIds ? [] : Array.from(state.journal.values()),
    sessions: scoreIds ? [] : await db.all('sessions'),
    annotations: (await db.all('annotations')).filter(a => scoreSet.has(a.scoreId)),
    settings: includeSettings ? Object.entries(state.settings).filter(([k]) => !['driveClientId', 'driveApiKey', 'dropboxAppKey', 'onedriveClientId', 'lastBackup'].includes(k)).map(([key, value]) => ({ key, value })) : [],
  };
  if (includeSettings) { const rec = await db.get('settings', 'recordings'); if (rec) manifest.settings.push(rec); }
  const fileIds = new Set();
  for (const s of scores) for (const f of scoreFileIds(s)) fileIds.add(f);
  if (includeSettings) for (const r of (await db.get('settings', 'recordings'))?.value || []) fileIds.add(r.fileId);
  const add = (name, bytes) => { const f = new ZipPassThrough(name); zip.add(f); f.push(bytes, true); };
  add(MANIFEST, strToU8(JSON.stringify(manifest)));
  let i = 0, total = fileIds.size;
  for (const id of fileIds) {
    i++;
    const rec = await db.get('files', id);
    if (!rec) continue;
    onProgress && onProgress(i, total, rec.name);
    add('files/' + id, new Uint8Array(await rec.blob.arrayBuffer()));
    if (err) throw err;
  }
  zip.end();
  if (err) throw err;
  return new Blob(chunks, { type: 'application/zip' });
}

export async function backupNow(target = 'share', { encrypt = false } = {}) {
  let password = null;
  if (encrypt) {
    password = await passwordDlg({ title: 'Encrypt Backup', confirm: true,
      note: 'The backup is encrypted on this device with AES-256 before it is saved. You will need this password to restore it. If you forget it, the backup cannot be opened by anyone, including you.' });
    if (!password) return;
  }
  const ui = progressUI('Backing up');
  try {
    let blob = await buildBackupZip({ onProgress: (i, n, name) => ui.set(i, n, `Packing ${i}/${n} · ${name || ''}`) });
    if (password) { blob = await encryptBackup(blob, password, { onProgress: (i, n) => ui.set(i, n, `Encrypting ${i}/${n}`) }); password = null; }
    const name = `Standlight Backup ${new Date().toISOString().slice(0, 10)}${encrypt ? ' (encrypted)' : ''}.standlight`;
    ui.done(`Backup ready · ${fmtBytes(blob.size)}${encrypt ? ' · encrypted' : ''}`);
    if (target === 'drive') { const { uploadToDrive } = await import('./drive.js'); await uploadToDrive(blob, name); }
    else if (target === 'download') download(blob, name);
    else { const ok = await saveFile(blob, name, 'Standlight Backup'); if (!ok) return; }
    await setSetting('lastBackup', Date.now());
    toast('Backup saved ✓');
  } catch (e) { console.error(e); ui.log(e.message || String(e), 'err'); ui.done('Backup failed'); }
}

// ---------- Restore (streaming unzip) ----------
async function readZipStreaming(file, onFile, onProgress) {
  const { Unzip, UnzipInflate, UnzipPassThrough } = window.fflate;
  return new Promise(async (resolve, reject) => {
    const pending = [];
    const uz = new Unzip(f => {
      const parts = [];
      const p = new Promise((res, rej) => {
        f.ondata = (e, data, final) => { if (e) return rej(e); parts.push(data); if (final) res(); };
      }).then(() => onFile(f.name, parts));
      pending.push(p);
      f.start();
    });
    uz.register(UnzipInflate); uz.register(UnzipPassThrough);
    const reader = file.stream().getReader();
    let read = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) { uz.push(new Uint8Array(0), true); break; }
        read += value.length; onProgress && onProgress(read, file.size);
        uz.push(value);
      }
      await Promise.all(pending);
      resolve();
    } catch (e) { reject(e); }
  });
}

export async function restoreBackup(file) {
  if (await isEncryptedBackup(file)) {
    let error = '';
    for (;;) {
      const pw = await passwordDlg({ title: 'Encrypted Backup', error, note: `“${file.name}” is protected with a password.` });
      if (!pw) return;
      try { file = await decryptBackup(file, pw); break; }
      catch { error = "That password doesn't open this backup. Check it and try again."; }
    }
  }
  const mode = await new Promise(res => {
    const sh = sheet('Restore Backup', h('div', { class: 'dlg' },
      h('p', {}, `Restore from “${file.name}” (${fmtBytes(file.size)})?`),
      h('div', { class: 'group' },
        h('div', { class: 'gi click', onclick: () => { res('sync'); sh.close(); } }, icon('sync'), h('div', { class: 'grow' }, h('b', {}, 'Sync (for a backup from your other device)'), h('div', { class: 'small muted' }, 'Combine both libraries item by item — the newest edit of every score, marking, bookmark and setlist wins, and deletions carry over. A restore point is saved first.'))),
        h('div', { class: 'gi click', onclick: () => { res('merge'); sh.close(); } }, icon('plus'), h('div', { class: 'grow' }, h('b', {}, 'Merge'), h('div', { class: 'small muted' }, 'Add everything from the backup; keep what you have. Items in both are updated to the backup version.'))),
        h('div', { class: 'gi click', onclick: () => { res('replace'); sh.close(); } }, icon('rotate'), h('div', { class: 'grow' }, h('b', { style: { color: 'var(--danger)' } }, 'Replace'), h('div', { class: 'small muted' }, 'Erases this library, then restores the backup exactly.'))))), { size: 'small', onClose: () => res(null) });
  });
  if (!mode) return;
  if (mode === 'replace' && !(await confirmDlg('This permanently erases your current library on this device before restoring. Continue?', { ok: 'Erase & Restore', danger: true }))) return;
  const ui = progressUI('Restoring');
  try {
    let manifest = null; const files = [];
    await readZipStreaming(file, async (name, parts) => {
      if (name === MANIFEST || name === LEGACY.manifest) manifest = JSON.parse(new TextDecoder().decode(concat(parts)));
      else if (name.startsWith('files/')) files.push({ id: name.slice(6), blob: new Blob(parts) });
    }, (r, n) => ui.set(r, n, `Reading ${fmtBytes(r)} of ${fmtBytes(n)}`));
    if (!manifest || ![BACKUP_FORMAT, LEGACY.format].includes(manifest.format)) throw new Error('Not a Standlight backup');
    if (mode === 'sync') {
      const S = await import('./sync.js');
      const byId = new Map(files.map(f => [f.id, f.blob]));
      const typeOf = id => manifest.scores.some(s => s.fileId === id) ? 'application/pdf' : '';
      const stats = await S.mergeManifest(manifest, async id => byId.has(id) ? new Blob([byId.get(id)], { type: typeOf(id) }) : null, (i, n) => ui.set(i, n, `Adding files ${i}/${n}`));
      ui.done(S.describe(stats)); return;
    }
    if (mode === 'replace') for (const s of [...META_STORES, 'files', 'annotations']) await db.clear(s);
    ui.set(0, 1, 'Writing files…');
    const typeOf = id => { for (const s of manifest.scores) { if (s.fileId === id) return 'application/pdf'; } return ''; };
    for (const f of files) {
      const s = manifest.scores.find(x => x.fileId === f.id);
      await db.put('files', { id: f.id, blob: new Blob([f.blob], { type: typeOf(f.id) }), name: s ? (s.filename || s.title + '.pdf') : f.id, size: f.blob.size });
    }
    for (const st of META_STORES) if (manifest[st]?.length) await db.putMany(st, manifest[st].filter(Boolean));
    if (manifest.annotations?.length) await db.putMany('annotations', manifest.annotations);
    // Restoring is an explicit "bring these back": forget any deletion records for them, so a later sync doesn't re-delete
    { const t = { ...(await getTombstones()) }; const KEYS = { folders: 'path' };
      for (const st of [...META_STORES, 'annotations']) for (const r of manifest[st] || []) if (r) delete t[st + ':' + (st === 'annotations' ? r.key : r[KEYS[st] || 'id'])];
      await setTombstones(t); }
    for (const s of manifest.settings || []) if (mode === 'replace' || !['pins', 'presets', 'customStamps'].includes(s.key) || !state.settings[s.key]?.length) await db.put('settings', s);
    for (const m of [state.scores, state.bookmarks, state.setlists, state.folders, state.hubs, state.goals]) m.clear();
    await loadState();
    ui.done(`Restored ${manifest.scores.length} scores, ${manifest.setlists.length} setlists`);
    notify('all');
  } catch (e) { console.error(e); ui.log(e.message || String(e), 'err'); ui.done('Restore failed'); }
}
function concat(parts) { const n = parts.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; }

// ---------- Automatic metadata snapshots (protects against accidental edits/deletes) ----------
export async function autoSnapshot(force = false, label = '') {
  const snaps = await db.all('snapshots');
  const last = snaps.sort((a, b) => b.at - a.at)[0];
  if (!force && last && Date.now() - last.at < 20 * 3600e3) return;
  if (!state.scores.size) return;
  const data = {};
  for (const s of ['scores', 'bookmarks', 'setlists', 'folders', 'journal']) data[s] = await db.all(s);
  data.annotations = await db.all('annotations');
  await db.put('snapshots', { id: uid('n_'), at: Date.now(), count: data.scores.length, label, data });
  const old = snaps.sort((a, b) => b.at - a.at).slice(9);
  if (old.length) await db.delMany('snapshots', old.map(o => o.id));
}
async function restoreSnapshot(snap) {
  if (!(await confirmDlg(`Restore metadata, setlists, bookmarks, annotations and the journal to how they were ${fmtAgo(snap.at)}? Your PDFs are untouched.`, { ok: 'Restore' }))) return;
  // Roll back everything that existed at snapshot time; keep anything created since (e.g. newly imported scores).
  for (const s of ['scores', 'bookmarks', 'setlists', 'folders', 'journal', 'annotations']) {
    const now = Date.now(); const old = (snap.data[s] || []).map(x => ({ ...x, updatedAt: now })); // newer stamp so a later sync keeps the restored version
    const keyOf = x => x.id ?? x.key ?? x.path;
    const had = new Set(old.map(keyOf));
    const newer = s === 'folders' ? [] : (await db.all(s)).filter(x => !had.has(keyOf(x))); // folders restore exactly
    await db.clear(s); await db.putMany(s, [...old, ...newer]);
  }
  for (const m of [state.scores, state.bookmarks, state.setlists, state.folders]) m.clear();
  await loadState(); notify('all'); toast('Snapshot restored');
}

// ---------- Page ----------
export async function renderBackup(content, top) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Backup & Restore' });
  const est = await storageEstimate();
  const snaps = (await db.all('snapshots')).sort((a, b) => b.at - a.at);
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  const s = state.settings;
  const row = (ic, title, sub, fn, cls = '') => h('div', { class: 'gi click ' + cls, onclick: fn }, icon(ic, 24), h('div', { class: 'grow' }, h('b', {}, title), h('div', { class: 'small muted' }, sub)), icon('fwd', 16));
  content.replaceChildren(
    h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('div', { class: 'v' }, String(liveScores().length)), h('div', { class: 'l' }, 'Scores')),
      h('div', { class: 'stat' }, h('div', { class: 'v' }, est ? fmtBytes(est.usage) : '—'), h('div', { class: 'l' }, 'Storage used')),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: { fontSize: '20px' } }, fmtAgo(s.lastBackup)), h('div', { class: 'l' }, 'Last backup')),
      h('div', { class: 'stat' }, h('div', { class: 'v', style: { fontSize: '20px' } }, persisted ? 'Protected' : 'Standard'), h('div', { class: 'l' }, 'Storage mode'))),
    h('div', { class: 'group-title', style: { marginTop: '18px' } }, 'Back up the whole library'),
    h('div', { class: 'group' },
      row('cloud', 'Back Up Now…', 'Every score, annotation, setlist, bookmark, recording and setting in one .standlight file. Choose “Save to Files” and pick iCloud Drive, Google Drive, Dropbox, OneDrive, or a USB drive plugged into this device.', () => backupNow('share')),
      row('drive', 'Back Up to Google Drive (direct)', s.driveClientId ? 'Uploads to a “Standlight Backups” folder in your Drive' : 'Needs Google Drive set up in Settings', () => s.driveClientId ? backupNow('drive') : import('./app.js').then(a => a.go({ name: 'settings' }))),
      row('usb', 'Download Backup File', 'Same file, saved straight to Downloads (handy on a Mac/PC)', () => backupNow('download')),
      row('lock', 'Back Up with a Password…', 'The same backup, encrypted on this device (AES-256). Restoring asks for the password; without it the file cannot be opened.', () => backupNow('share', { encrypt: true }))),
    h('div', { class: 'group-title' }, 'Sync between your devices (iPad ⇄ iPhone ⇄ computer)'),
    h('div', { class: 'group' },
      row('sync', 'Sync Now with Google Drive', s.driveClientId ? `Two-way: the newest version of every item wins, deletions carry over, only changed files move. ${s.lastSync ? 'Last synced ' + fmtAgo(s.lastSync) + '.' : ''}` : 'Needs Google Drive set up in Settings (free, about 5 minutes)', () => s.driveClientId ? import('./drive.js').then(d => d.syncWithDrive()).then(() => renderBackup(content, top)).catch(() => { }) : import('./app.js').then(a => a.go({ name: 'settings' }))),
      h('div', { class: 'gi small muted' }, 'Without a Google account, a backup file made on one device can be synced into another with Restore From Backup › Sync. Either way, a restore point is saved before every sync, so it can always be undone.')),
    h('div', { class: 'group-title' }, 'Restore'),
    h('div', { class: 'group' },
      row('import', 'Restore From Backup…', 'Pick a .standlight backup from Files, iCloud, Drive or USB — sync, merge or replace', async () => { const [f] = await pickFiles({ accept: '.freescore,.zip', multiple: false }); if (f) restoreBackup(f); })),
    h('div', { class: 'group-title' }, 'Automatic safety snapshots'),
    h('div', { class: 'group' },
      snaps.length ? snaps.map(sn => h('div', { class: 'gi' }, icon('clock'), h('div', { class: 'grow' }, new Date(sn.at).toLocaleString(), h('div', { class: 'small muted' }, (sn.label ? sn.label + ' · ' : '') + `${sn.count} scores · metadata, setlists, bookmarks & annotations`)), btn('Restore', () => restoreSnapshot(sn), { class: 'sm' })))
        : h('div', { class: 'gi muted small' }, 'Standlight saves a snapshot of your organization once a day (last 10 kept), so an accidental mass edit or delete can be undone.')),
    h('div', { class: 'group-title' }, 'Export for other apps'),
    h('div', { class: 'group' },
      row('folder', 'Export Library as Folders (.zip)', 'Plain PDFs in your exact folder structure — readable anywhere, perfect for a USB stick', async () => { const m = await import('./export.js'); m.exportScoresZip(liveScores().map(x => x.id), 'Standlight Library'); }),
      row('list', 'Export Metadata (CSV)', 'Titles, composers, genres, tags, ratings, folders — opens in Excel/Numbers', () => saveFile(exportCsvMetadata(), 'Standlight Metadata.csv')),
      row('import', 'Import Metadata (CSV)', 'Update scores by filename/title (forScore CSV works too)', async () => { const [f] = await pickFiles({ accept: '.csv,.tsv,text/csv', multiple: false }); if (f) { const n = await importCsvMetadata(await f.text()); toast(`Updated ${n} scores`); } })),
    h('div', { class: 'group-title' }, 'Reminders'),
    h('div', { class: 'group' }, h('label', { class: 'gi' }, h('div', { class: 'grow' }, 'Remind me to back up every'),
      h('select', { style: { width: 'auto' }, onchange: e => setSetting('backupReminderDays', +e.target.value) }, [[0, 'Never'], [7, '7 days'], [14, '14 days'], [30, '30 days']].map(([v, l]) => h('option', { value: v, selected: s.backupReminderDays === v }, l))))),
    h('p', { class: 'small muted' }, 'Your library lives on this device inside Standlight. ' + (persisted ? 'Storage is marked persistent, so the browser won’t clear it automatically. ' : 'Safari can clear a website’s storage after 7 days without a visit; installed to the Home Screen, Standlight is exempt. ') + 'A backup is a copy that survives if this device is lost or reset.'));
}
