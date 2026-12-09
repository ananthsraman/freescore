// Duplicate finder: after migrating from other apps, libraries are often full of copies.
//  • Identical files (same content hash) → "Merge": keep one score, show it in every folder the copies
//    were in (aliases), move bookmarks / setlist entries / annotations-if-none onto the keeper, and move
//    the extra copies to Recently Deleted (restorable).
//  • Likely duplicates (same title + composer, different file — e.g. two editions) are listed for review only.
import { state, db, saveScore, saveBookmark, saveSetlist } from './db.js';
import { h, icon, btn, sheet, toast, norm, fmtAgo, cleanPath } from './util.js';
import { liveScores } from './model.js';

export function findDuplicates() {
  const live = liveScores();
  const byHash = new Map(), byName = new Map();
  for (const s of live) {
    if (s.hash) { if (!byHash.has(s.hash)) byHash.set(s.hash, []); byHash.get(s.hash).push(s); }
    const k = norm(s.title).replace(/[^a-z0-9]+/g, ' ').trim() + '|' + norm((s.composers || [])[0] || '').split(/\s+/).pop();
    if (!byName.has(k)) byName.set(k, []); byName.get(k).push(s);
  }
  const exact = [...byHash.values()].filter(g => g.length > 1);
  const exactIds = new Set(exact.flat().map(s => s.id));
  const similar = [...byName.values()].filter(g => g.length > 1 && !g.every(s => exactIds.has(s.id)));
  return { exact, similar };
}

async function annotationCount(id) { return (await db.byIndex('annotations', 'scoreId', id)).reduce((a, r) => a + (r.items?.length || 0), 0); }

export async function mergeGroup(group) {
  // keeper: most annotations, then most played, then most recently opened
  const scored = await Promise.all(group.map(async s => ({ s, a: await annotationCount(s.id) })));
  scored.sort((x, y) => (y.a - x.a) || ((y.s.playCount || 0) - (x.s.playCount || 0)) || ((y.s.openedAt || 0) - (x.s.openedAt || 0)));
  const keep = scored[0].s, drop = scored.slice(1).map(x => x.s);
  const paths = new Set([keep.path, ...(keep.aliases || [])].map(cleanPath));
  for (const d of drop) for (const p of [d.path, ...(d.aliases || [])]) paths.add(cleanPath(p));
  paths.delete(cleanPath(keep.path));
  keep.aliases = [...paths];
  for (const f of ['composers', 'genres', 'tags', 'labels']) keep[f] = [...new Set([...(keep[f] || []), ...drop.flatMap(d => d[f] || [])])];
  for (const d of drop) for (const f of ['key', 'bpm', 'notes', 'reference', 'status']) if (!keep[f] && d[f]) keep[f] = d[f];
  for (const d of drop) if (d.noteLog?.length) keep.noteLog = [...(keep.noteLog || []), ...d.noteLog.filter(n => !(keep.noteLog || []).some(k => k.id === n.id))];
  keep.rating = Math.max(keep.rating || 0, ...drop.map(d => d.rating || 0));
  keep.favorite = keep.favorite || drop.some(d => d.favorite);
  keep.playCount = (keep.playCount || 0) + drop.reduce((a, d) => a + (d.playCount || 0), 0);
  keep.related = [...new Set([...(keep.related || []), ...drop.flatMap(d => d.related || [])])].filter(id => id !== keep.id && !drop.some(d => d.id === id));
  keep.spots = [...(keep.spots || []), ...drop.flatMap(d => (d.spots || []).filter(sp => keep.pages?.some(p => p.uid === sp.uid)))];
  await saveScore(keep);
  const dropIds = new Set(drop.map(d => d.id));
  for (const b of [...state.bookmarks.values()]) if (dropIds.has(b.scoreId)) { b.scoreId = keep.id; await saveBookmark(b); }
  for (const sl of state.setlists.values()) {
    let ch = false;
    for (const it of sl.items || []) if (it.type === 'score' && dropIds.has(it.id)) { it.id = keep.id; ch = true; }
    if (ch) await saveSetlist(sl);
  }
  for (const d of drop) { d.deletedAt = Date.now(); d.mergedInto = keep.id; await saveScore(d); }
  return keep;
}

export function duplicatesSheet() {
  const body = h('div', {});
  const draw = () => {
    const { exact, similar } = findDuplicates();
    const row = s => h('div', { class: 'lrow' }, s.thumb ? h('img', { class: 'mini', src: s.thumb }) : icon('music', 18),
      h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, `📁 ${s.path || 'Files'} · ${s.pageCount} pp · ${s.openedAt ? 'played ' + fmtAgo(s.openedAt) : 'never opened'}`)));
    body.replaceChildren(
      !exact.length && !similar.length ? h('p', { class: 'muted' }, 'No duplicates found. 🎉') : null,
      exact.length ? [
        h('div', { class: 'row gap' }, h('div', { class: 'group-title grow' }, `Identical files (${exact.length} groups)`),
          btn('Merge All', async () => { let n = 0; for (const g of exact) { await mergeGroup(g); n += g.length - 1; } toast(`Merged ${n} copies — they now appear as aliases`); draw(); }, { class: 'sm primary' })),
        h('p', { class: 'small muted' }, 'Merging keeps the copy with the most annotations, shows it in every folder the copies were in, and moves bookmarks and setlist entries onto it. Extra copies go to Recently Deleted.'),
        exact.map(g => h('div', { class: 'group', style: { marginBottom: '10px' } }, g.map(row),
          h('div', { class: 'gi' }, h('span', { class: 'grow' }), btn('Merge', async () => { await mergeGroup(g); toast('Merged'); draw(); }, { class: 'sm' }))))] : null,
      similar.length ? [
        h('div', { class: 'group-title' }, `Same title & composer, different file (${similar.length})`),
        h('p', { class: 'small muted' }, 'Often different editions or parts — review these yourself. Tip: link them as Related scores instead of deleting.'),
        similar.map(g => h('div', { class: 'group', style: { marginBottom: '10px' } }, g.map(s => { const r = row(s); r.onclick = () => import('./library.js').then(L => L.editScore(s)); return r; })))] : null);
  };
  draw();
  sheet('Find Duplicates', body, { size: 'large' });
}
