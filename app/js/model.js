// Library queries: folder tree, categories, search, smart rules, sorting.
import { state, db, saveScore, saveFolder, saveSetlist, saveBookmark, notify, uid } from './db.js';
import { cleanPath, parentPath, baseName, isUnder, norm, joinPath } from './util.js';

export const liveScores = () => Array.from(state.scores.values()).filter(s => !s.deletedAt);
export const trashedScores = () => Array.from(state.scores.values()).filter(s => s.deletedAt);
export const liveBookmarks = () => Array.from(state.bookmarks.values()).filter(b => { const s = state.scores.get(b.scoreId); return s && !s.deletedAt; });

export function scorePaths(s) { return [s.path || '', ...(s.aliases || [])].map(cleanPath); }

// ---------- Folder tree ----------
// Folders exist if (a) explicitly created, or (b) some score lives under them.
export function allFolderPaths() {
  const set = new Set();
  const add = p => { p = cleanPath(p); while (p) { set.add(p); p = parentPath(p); } };
  for (const f of state.folders.keys()) add(f);
  for (const s of liveScores()) scorePaths(s).forEach(add);
  for (const b of liveBookmarks()) if (b.path) add(b.path);
  return set;
}
export function childFolders(path) {
  path = cleanPath(path);
  const depth = path ? path.split('/').length + 1 : 1;
  return Array.from(allFolderPaths()).filter(p => p.split('/').length === depth && isUnder(p, path))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}
export function scoresIn(path, recursive = false) {
  path = cleanPath(path);
  return liveScores().filter(s => scorePaths(s).some(p => recursive ? isUnder(p, path) : p === path));
}
export function bookmarksIn(path) {
  path = cleanPath(path);
  return liveBookmarks().filter(b => cleanPath(b.path || '') === path && b.path);
}
export function folderStats(path) {
  const all = scoresIn(path, true);
  return { count: all.length, sub: childFolders(path).length };
}

export async function createFolder(path) {
  path = cleanPath(path);
  if (!path) return;
  let p = path;
  while (p) { if (!state.folders.has(p)) await saveFolder({ path: p, createdAt: Date.now() }); p = parentPath(p); }
}

// Move/rename a folder: rewrites every score path/alias, explicit folder, bookmark, pin under it.
export async function renameFolder(oldPath, newPath) {
  oldPath = cleanPath(oldPath); newPath = cleanPath(newPath);
  if (!oldPath || oldPath === newPath || isUnder(newPath, oldPath)) return;
  const re = p => isUnder(p, oldPath) ? cleanPath(newPath + p.slice(oldPath.length)) : p;
  for (const s of state.scores.values()) {
    const np = re(cleanPath(s.path)), na = (s.aliases || []).map(a => re(cleanPath(a)));
    if (np !== cleanPath(s.path) || JSON.stringify(na) !== JSON.stringify(s.aliases || [])) { s.path = np; s.aliases = na; await saveScore(s); }
  }
  for (const b of state.bookmarks.values()) if (b.path && isUnder(b.path, oldPath)) { b.path = re(b.path); await saveBookmark(b); }
  for (const [p, f] of Array.from(state.folders.entries())) {
    if (isUnder(p, oldPath)) { state.folders.delete(p); await db.del('folders', p); await saveFolder({ ...f, path: re(p) }); }
  }
  await createFolder(newPath);
  const pins = (state.settings.pins || []).map(x => x.type === 'folder' && isUnder(x.ref, oldPath) ? { ...x, ref: re(x.ref) } : x);
  state.settings.pins = pins; await db.put('settings', { key: 'pins', value: pins });
  for (const sl of state.setlists.values()) {
    let ch = false;
    for (const it of sl.items || []) if (it.type === 'folder' && isUnder(it.id, oldPath)) { it.id = re(it.id); ch = true; }
    if (ch) await saveSetlist(sl);
  }
  notify('folders');
}

// Delete a folder: scores inside move to the parent (never deleted silently) unless deleteScores.
export async function deleteFolder(path, deleteScores = false) {
  path = cleanPath(path);
  const parent = parentPath(path);
  for (const s of state.scores.values()) {
    let ch = false;
    if (isUnder(s.path, path)) { if (deleteScores) { s.deletedAt = Date.now(); } else s.path = parent; ch = true; }
    const na = (s.aliases || []).filter(a => !isUnder(a, path));
    if (na.length !== (s.aliases || []).length) { s.aliases = na; ch = true; }
    if (ch) await saveScore(s);
  }
  for (const p of Array.from(state.folders.keys())) if (isUnder(p, path)) { state.folders.delete(p); await db.del('folders', p); }
  notify('folders');
}

// ---------- Categories ----------
export const CATEGORY_FIELDS = {
  composers: 'Composers', genres: 'Genres', tags: 'Tags', labels: 'Labels', key: 'Keys', status: 'Status',
};
export function categoryValues(field) {
  const m = new Map();
  for (const s of liveScores()) {
    const vals = Array.isArray(s[field]) ? s[field] : (s[field] ? [s[field]] : []);
    for (const v of vals) { const k = v.trim(); if (k) m.set(k, (m.get(k) || 0) + 1); }
  }
  return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }));
}
export function scoresWith(field, value) {
  return liveScores().filter(s => Array.isArray(s[field]) ? s[field].includes(value) : s[field] === value);
}

// ---------- Search ----------
export function scoreMatches(s, q) {
  const n = norm(q);
  if (!n) return true;
  const hay = norm([s.title, ...(s.composers || []), ...(s.genres || []), ...(s.tags || []), ...(s.labels || []), s.key, s.reference, s.notes, s.path, ...(s.aliases || []), s.status].join(' '));
  return n.split(/\s+/).every(w => hay.includes(w));
}
export function search(q, { deep = false } = {}) {
  const n = norm(q);
  if (!n) return { scores: [], bookmarks: [], setlists: [], folders: [], text: [] };
  const words = n.split(/\s+/);
  const has = (str) => { const h = norm(str); return words.every(w => h.includes(w)); };
  const scores = liveScores().filter(s => scoreMatches(s, q));
  const bookmarks = liveBookmarks().filter(b => has(b.title + ' ' + (state.scores.get(b.scoreId)?.title || '')));
  const setlists = Array.from(state.setlists.values()).filter(sl => has(sl.title + ' ' + (sl.folder || '')));
  const folders = Array.from(allFolderPaths()).filter(p => has(p));
  const text = deep ? liveScores().filter(s => !scores.includes(s) && s.text && has(s.text)) : [];
  return { scores: sortScores(scores, 'relevance', q), bookmarks, setlists, folders, text };
}

export function sortScores(list, by = 'title', q = '') {
  const t = s => norm(s.title);
  const cmp = {
    title: (a, b) => t(a).localeCompare(t(b), undefined, { numeric: true }),
    composer: (a, b) => norm(a.composers?.[0]).localeCompare(norm(b.composers?.[0])) || t(a).localeCompare(t(b)),
    added: (a, b) => b.addedAt - a.addedAt,
    opened: (a, b) => (b.openedAt || 0) - (a.openedAt || 0),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || t(a).localeCompare(t(b)),
    difficulty: (a, b) => (a.difficulty || 0) - (b.difficulty || 0) || t(a).localeCompare(t(b)),
    plays: (a, b) => (b.playCount || 0) - (a.playCount || 0),
    fresh: (a, b) => (a.openedAt || 0) - (b.openedAt || 0), // least recently played first
    relevance: (a, b) => {
      const n = norm(q); const sa = t(a).startsWith(n) ? 0 : t(a).includes(n) ? 1 : 2, sb = t(b).startsWith(n) ? 0 : t(b).includes(n) ? 1 : 2;
      return sa - sb || t(a).localeCompare(t(b));
    },
  }[by] || ((a, b) => t(a).localeCompare(t(b)));
  return list.slice().sort(cmp);
}

// ---------- Smart rules ----------
// rule: {field, op, value}. fields: title, composer, genre, tag, label, key, path, rating, difficulty, status, favorite, added(days), opened(days), setlist
export const RULE_FIELDS = [
  ['path', 'Folder'], ['composer', 'Composer'], ['genre', 'Genre'], ['tag', 'Tag'], ['label', 'Label'], ['key', 'Key'],
  ['title', 'Title'], ['status', 'Status'], ['rating', 'Rating'], ['difficulty', 'Difficulty'], ['favorite', 'Favorite'],
  ['addedDays', 'Added within (days)'], ['openedDays', 'Played within (days)'], ['notOpenedDays', 'Not played for (days)'], ['setlist', 'In setlist'],
];
export function ruleMatch(s, r) {
  const v = (r.value ?? '').toString();
  const nv = norm(v);
  const arr = f => (s[f] || []).map(norm);
  const negate = r.op === 'not';
  let res;
  switch (r.field) {
    case 'path': res = scorePaths(s).some(p => isUnder(p, v)); break;
    case 'composer': res = arr('composers').some(x => x.includes(nv)); break;
    case 'genre': res = arr('genres').some(x => x.includes(nv)); break;
    case 'tag': res = arr('tags').includes(nv); break;
    case 'label': res = arr('labels').includes(nv); break;
    case 'key': res = norm(s.key) === nv; break;
    case 'title': res = norm(s.title).includes(nv); break;
    case 'status': res = norm(s.status) === nv; break;
    case 'rating': res = r.op === 'lt' ? (s.rating || 0) < +v : (s.rating || 0) >= +v; return res;
    case 'difficulty': res = r.op === 'lt' ? (s.difficulty || 0) < +v : (s.difficulty || 0) >= +v; return res;
    case 'favorite': res = !!s.favorite; break;
    case 'addedDays': res = Date.now() - s.addedAt < +v * 864e5; break;
    case 'openedDays': res = s.openedAt && Date.now() - s.openedAt < +v * 864e5; break;
    case 'notOpenedDays': res = !s.openedAt || Date.now() - s.openedAt > +v * 864e5; break;
    case 'setlist': { const sl = Array.from(state.setlists.values()).find(x => norm(x.title) === nv); res = !!sl && (sl.items || []).some(it => it.type === 'score' && it.id === s.id); break; }
    case 'text': res = scoreMatches(s, v); break;
    default: res = true;
  }
  return negate ? !res : res;
}
export function smartResults(smart) {
  const rules = smart.rules || [];
  const all = liveScores();
  const f = smart.match === 'any' ? (s => rules.some(r => ruleMatch(s, r))) : (s => rules.every(r => ruleMatch(s, r)));
  return sortScores(all.filter(rules.length ? f : () => true), smart.sort || 'title');
}

// ---------- Setlists ----------
// Expand setlist items into playable entries [{kind:'score'|'bookmark'|'placeholder', score, bookmark, title}]
export function expandSetlist(sl) {
  if (sl.smart) return smartResults(sl.smart).map(s => ({ kind: 'score', score: s, title: s.title }));
  const out = [];
  for (const it of sl.items || []) {
    if (it.type === 'score') { const s = state.scores.get(it.id); if (s && !s.deletedAt) out.push({ kind: 'score', score: s, title: s.title, item: it }); }
    else if (it.type === 'bookmark') { const b = state.bookmarks.get(it.id); const s = b && state.scores.get(b.scoreId); if (s && !s.deletedAt) out.push({ kind: 'bookmark', score: s, bookmark: b, title: b.title, item: it }); }
    else if (it.type === 'folder') { for (const s of sortScores(scoresIn(it.id, !!it.recursive), 'title')) out.push({ kind: 'score', score: s, title: s.title, item: it, fromFolder: it.id }); }
    else if (it.type === 'placeholder') out.push({ kind: 'placeholder', title: it.title || 'Placeholder', item: it });
  }
  return out;
}
export function setlistsContaining(scoreId) {
  return Array.from(state.setlists.values()).filter(sl => !sl.smart && (sl.items || []).some(it => it.type === 'score' && it.id === scoreId));
}
export async function addToSetlist(sl, items) {
  sl.items = sl.items || [];
  for (const it of items) sl.items.push({ ...it, key: uid('i') });
  await saveSetlist(sl);
}
export async function newSetlist(title, folder = '') {
  const sl = { id: uid('l_'), title, folder: cleanPath(folder), items: [], createdAt: Date.now(), smart: null, sort: 'manual' };
  await saveSetlist(sl);
  return sl;
}

// ---------- Recents ----------
export async function pushRecent(type, id) {
  const r = (state.settings.recent || []).filter(x => !(x.type === type && x.id === id));
  r.unshift({ type, id, at: Date.now() });
  state.settings.recent = r.slice(0, 40);
  await db.put('settings', { key: 'recent', value: state.settings.recent });
}

export function folderDisplayName(path) { return baseName(path) || 'Library'; }
export { joinPath };
