// Library views: home, folders (file-path browser), lists, setlists, bookmarks, categories, search, trash.
import { state, db, saveScore, saveSetlist, saveBookmark, saveFolder, setSetting, uid, notify, newScore, putFile, getFileBlob, rememberPlace } from './db.js';
import { h, icon, btn, menu, toast, sheet, confirmDlg, promptDlg, $, $$, fmtDur, fmtAgo, fmtBytes, cleanPath, parentPath, baseName, joinPath, isUnder, hashColor, LABEL_COLORS, count, norm, pickFiles, debounce, saveFile, safeOpen } from './util.js';
import * as M from './model.js';
import { app, go, back, toggleSidebar, longPress, currentFolder } from './app.js';
import { importItems, itemsFromFileList, itemsFromDataTransfer, ACCEPT_ALL } from './importer.js';

const sel = { on: false, ids: new Set() };
export function clearSelection() { sel.on = false; sel.ids.clear(); $('.selbar')?.remove(); }

// ---------- Router ----------
let renderAtLeast = 0;
let shownIds = new Set(); // every score listed on the current page (incl. not-yet-rendered), for "Select All"
export async function renderRoute(route) {
  clearSelection();
  shownIds = new Set();
  const content = $('#content'), top = $('#topbar');
  if (!content) return;
  content.scrollTop = 0;
  const r = route;
  const pages = {
    home: renderHome, search: renderSearch, recent: renderRecent, all: renderAll, folder: renderFolder,
    setlists: renderSetlists, setlist: renderSetlist, bookmarks: renderBookmarks, favorites: renderFavorites,
    flags: renderFlags, category: renderCategory, cat: renderCatScores, trash: renderTrash, import: renderImport,
  };
  if (pages[r.name]) return pages[r.name](content, top, r);
  const ext = {
    hubs: ['./hubs.js', 'renderHubs'], hub: ['./hubs.js', 'renderHub'], tools: ['./tools.js', 'renderToolsPage'],
    dashboard: ['./dashboard.js', 'renderDashboard'], journal: ['./journal.js', 'renderJournal'], imslp: ['./find.js', 'renderFind'], web: ['./discover.js', 'renderWeb'],
    drive: ['./drive.js', 'renderDrive'], backup: ['./backup.js', 'renderBackup'], settings: ['./settings.js', 'renderSettings'],
  }[r.name];
  if (ext) { const mod = await import(ext[0]); return mod[ext[1]](content, top, r); }
  renderHome(content, top, r);
}
export const rerender = debounce(() => {
  if (document.activeElement && document.activeElement.matches('#content input, #content textarea, #topbar input')) return; // don't clobber typing
  if ($('.sheet-wrap .live-edit')) return;
  const keepScroll = $('#content')?.scrollTop || 0;
  const ids = new Set(sel.ids), on = sel.on;
  renderAtLeast = $$('#content .card, #content .lrow[data-id]').length;
  renderRoute(app.route).then(() => {
    renderAtLeast = 0;
    const c = $('#content'); if (c) c.scrollTop = keepScroll;
    if (on) { sel.on = true; ids.forEach(i => sel.ids.add(i)); refreshSelection(); }
  });
}, 80);

// ---------- Topbar ----------
export function topbar(top, { title, crumbs, actions = [], search = true }) {
  const left = h('div', { class: 'row gap grow', style: { minWidth: 0 } },
    btn('Sidebar', () => toggleSidebar(), { icon: 'menu', iconOnly: true, class: 'ghost' }),
    app.history.length ? btn('Back', () => back(), { icon: 'back', iconOnly: true, class: 'ghost' }) : null,
    crumbs || h('h1', { class: 'ellipsis' }, title));
  const sb = search ? h('div', { class: 'searchbox' }, icon('search', 18), h('input', {
    type: 'search', placeholder: 'Search everything', onfocus: () => { if (app.route.name !== 'search') go({ name: 'search', q: '' }); },
  })) : null;
  top.replaceChildren(left, ...actions.filter(Boolean), sb);
}

function crumbsFor(path) {
  const parts = cleanPath(path).split('/').filter(Boolean);
  // Deep paths show as Files / … / parent / current on one line; the "…" opens the levels in between.
  const mid = i => parts.length > 2 && i < parts.length - 2;
  const out = [h('button', { onclick: () => go({ name: 'folder', path: '' }) }, 'Files')];
  if (parts.length > 2) out.push(h('span', { class: 'sep more' }, '/'), h('button', { class: 'more', 'aria-label': 'Show the full folder path',
    onclick: e => menu(e.currentTarget, [{ label: 'Files', icon: 'folder', fn: () => go({ name: 'folder', path: '' }) }, ...parts.slice(0, -2).map((p, i) => ({ label: parts.slice(0, i + 1).join(' / '), icon: 'folder', fn: () => go({ name: 'folder', path: parts.slice(0, i + 1).join('/') }) }))]) }, '…'));
  parts.forEach((p, i) => {
    out.push(h('span', { class: 'sep' + (mid(i) ? ' mid' : '') }, '/'));
    const b = h('button', { class: mid(i) ? 'mid' : '', title: p, onclick: () => go({ name: 'folder', path: parts.slice(0, i + 1).join('/') }) }, p);
    makeDropTarget(b, { folder: parts.slice(0, i + 1).join('/') });
    out.push(b);
  });
  const c = h('div', { class: 'crumbs' }, out);
  makeDropTarget(c.firstChild, { folder: '' });
  return c;
}

// ---------- Score presentation ----------
function stars(n) { return n ? '★'.repeat(n) + '☆'.repeat(5 - n) : ''; }
function subline(s) {
  return [s.composers?.join(', '), s.key, s.pageCount ? s.pageCount + ' pp' : '', s.duration ? fmtDur(s.duration) : ''].filter(Boolean).join(' · ');
}
function thumbEl(s, cls = '') {
  if (s.thumb) return h('img', { src: s.thumb, class: cls, loading: 'lazy', alt: '' });
  return h('div', { class: 'ph ' + cls }, icon('music', 28));
}
function labelDots(s) { return (s.labels || []).map(l => h('span', { class: 'dot', style: { background: LABEL_COLORS[l] || hashColor(l) } })); }

/** " · from …" for Score Info. `source` is a URL or name for downloaded PDFs, or {kind: 'musicxml', semis} for MusicXML imports. */
export function sourceNote(s) {
  const src = s.source;
  if (!src) return '';
  if (typeof src === 'string') return ` · from ${src.slice(0, 60)}`;
  if (src.kind === 'musicxml') return ' · engraved from MusicXML' + (src.semis ? ` (transposed ${src.semis > 0 ? 'up' : 'down'} ${Math.abs(src.semis)} semitone${Math.abs(src.semis) === 1 ? '' : 's'})` : '');
  return '';
}
export function scoreCard(s, ctx) {
  const card = h('div', { class: 'card', draggable: 'true', 'data-id': s.id },
    h('div', { class: 'thumb' }, thumbEl(s), h('div', { class: 'labels' }, labelDots(s)),
      s.favorite ? h('div', { class: 'fav' }, icon('star', 18)) : null,
      s.hub ? h('div', { class: 'hubmark', title: 'From a shared hub' }, icon('hub', 14), s.hub.updatedAt > (s.openedAt || 0) ? h('span', {}, s.openedAt ? 'Updated' : 'New') : null) : null,
      h('div', { class: 'sel hidden' })),
    h('div', { class: 't' }, s.title),
    h('div', { class: 'c ellipsis' }, s.composers?.join(', ') || (ctx.showPath && s.path) || ''));
  wireItem(card, s, ctx);
  return card;
}
export function scoreRow(s, ctx) {
  const row = h('div', { class: 'lrow', draggable: 'true', 'data-id': s.id },
    s.thumb ? h('img', { class: 'mini', src: s.thumb, loading: 'lazy' }) : h('div', { class: 'mini' }),
    h('div', { class: 'grow' },
      h('div', { class: 'ttl ellipsis' }, s.title, ' ', ...labelDots(s)),
      h('div', { class: 'sub ellipsis' }, subline(s) || '—', ctx.showPath && s.path ? '  ·  ' + s.path : '')),
    s.rating ? h('span', { class: 'stars' }, stars(s.rating)) : null,
    s.favorite ? icon('star', 16) : null,
    btn('Info', e => { e.stopPropagation(); editScore(s); }, { icon: 'info', iconOnly: true, class: 'ghost' }));
  wireItem(row, s, ctx);
  return row;
}
function wireItem(el, s, ctx) {
  el.tabIndex = 0; el.setAttribute('role', 'button');
  el.setAttribute('aria-label', [s.title, s.composers?.join(', ')].filter(Boolean).join(', '));
  el.addEventListener('click', () => {
    if (sel.on) { sel.ids.has(s.id) ? sel.ids.delete(s.id) : sel.ids.add(s.id); refreshSelection(); return; }
    openScore(s.id, { list: ctx.list, listTitle: ctx.listTitle });
  });
  el.addEventListener('contextmenu', e => { e.preventDefault(); scoreMenu(el, s, ctx); });
  longPress(el, () => scoreMenu(el, s, ctx));
  el.addEventListener('dragstart', e => {
    const ids = sel.on && sel.ids.has(s.id) ? [...sel.ids] : [s.id];
    e.dataTransfer.setData('application/x-standlight', JSON.stringify({ scores: ids }));
    e.dataTransfer.effectAllowed = 'copyMove';
  });
}

export function openScore(id, ctx = {}) {
  import('./viewer.js').then(v => v.openScore(id, ctx));
}

export async function transposeDialog(s) {
  const X = await import('./musicxml.js');
  if (s.source?.kind !== 'musicxml') {
    const conv = X.convertedVersion(s, state.scores);
    if (conv) return transposeDialog(conv);
    return convertDialog(s);
  }
  const custom = h('input', { type: 'number', value: 0, min: -24, max: 24, style: { width: '80px' } });
  const run = async (semis, label) => {
    sh.close(); toast('Engraving…', 2500);
    try { const n = await X.transposeCopy(s, semis, label); toast(`Made “${n.title}” — linked as Related`, 3000); openScore(n.id); }
    catch (e) { console.error(e); notPossible('Can’t transpose this', e.message); }
  };
  const sh = sheet('Transpose for…', h('div', { class: 'dlg' },
    h('p', { class: 'small muted' }, 'Makes a new, correctly re-engraved copy (key signature and all). The original stays as it is, and the two are linked so you can switch between them while reading.'),
    h('div', { class: 'group' }, X.TRANSPOSITIONS.filter(t => t.semis).map(t => h('div', { class: 'gi click', onclick: () => run(t.semis, t.label) }, icon('music', 20), h('div', { class: 'grow' }, t.label), h('span', { class: 'small muted' }, (t.semis > 0 ? '+' : '') + t.semis)))),
    h('div', { class: 'row gap' }, h('span', { class: 'grow' }, 'Custom (semitones)'), custom, btn('Make', () => Math.abs(+custom.value) > 24 ? notPossible('Can’t transpose this', 'Pick a transposition within two octaves (−24 to +24 semitones).') : +custom.value && run(+custom.value, `${+custom.value > 0 ? '+' : ''}${+custom.value} semitones`), { class: 'sm primary' }))), { size: 'small' });
}

function notPossible(title, message) {
  const sh = sheet(title, h('div', { class: 'dlg' }, h('p', {}, message), h('div', { class: 'row end' }, btn('OK', () => sh.close(), { class: 'primary' }))), { size: 'small' });
}

// PDFs and scans are pictures of notes, so they can't be transposed directly. This walks you through
// converting one to MusicXML with a dedicated recognition app, then links the result and transposes it.
const CONVERTERS = [
  { name: 'PlayScore 2', note: 'Quickest on iPad: all on the iPad, no computer needed (MusicXML export is paid). Scan or open the PDF, then share as MusicXML.', url: 'https://www.playscore.co/' },
  { name: 'MuseScore Studio', note: 'Free, Mac/PC. File › Import PDF (needs a free musescore.com account), check the notes, then File › Export › MusicXML.', url: 'https://musescore.org/download' },
  { name: 'Audiveris', note: 'Free and open source, Mac/PC. Opens PDFs and scans; export as MusicXML.', url: 'https://github.com/Audiveris/audiveris/releases' },
];
export async function convertDialog(s) {
  const X = await import('./musicxml.js');
  const step = (n, title, ...body) => h('div', { class: 'gi', style: { alignItems: 'flex-start' } }, h('div', { style: { fontWeight: 700, color: 'var(--accent)', width: '22px' } }, n), h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, title), ...body));
  const doImport = async () => {
    const [f] = await pickFiles({ accept: '.musicxml,.mxl,.xml', multiple: false });
    if (!f) return;
    sh.close(); toast('Reading the converted music…', 2500);
    try {
      const n = await X.attachConversion(s, f);
      toast(`Converted version added and linked to “${s.title}”`, 3000);
      transposeDialog(n);
    } catch (e) { console.error(e); notPossible('Can’t use that file', e.message); }
  };
  const sh = sheet('Transpose: convert first', h('div', { class: 'dlg' },
    h('p', { class: 'small muted' }, 'This score is a PDF or scan: a picture of the notes. To transpose it, the notes first need to be read into editable music (MusicXML) by a music-recognition app. You only do this once per piece; afterwards you can transpose it to any key in one tap.'),
    h('div', { class: 'group' },
      step('1', 'Save this score as a PDF', h('div', { class: 'small muted' }, 'Clean pages without your markings recognize best.'), h('div', { style: { marginTop: '6px' } }, btn('Save PDF…', () => import('./export.js').then(m => m.sharePdf(s, { annotations: false })), { class: 'sm' }))),
      step('2', 'Convert it in a music-recognition app', ...CONVERTERS.map(c => h('div', { class: 'small', style: { marginTop: '6px' } }, h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, c.name), h('span', { class: 'muted' }, ' — ' + c.note)))),
      step('3', 'Import the MusicXML file it makes', h('div', { class: 'small muted' }, 'It’s linked to this score (switch with Related while reading), and the transpose options open straight away.'), h('div', { style: { marginTop: '6px' } }, btn('Import Converted File…', doImport, { class: 'sm primary' })))),
    h('p', { class: 'small muted' }, 'Recognition isn’t perfect: accidentals, ties and rhythms in particular can come out differently from the original.')), { size: 'small' });
}

export function scoreMenu(anchor, s, ctx = {}) {
  menu(anchor, [
    { label: 'Open', icon: 'book', fn: () => openScore(s.id, { list: ctx.list }) },
    { label: 'Edit Info', icon: 'info', fn: () => editScore(s) },
    { label: s.favorite ? 'Unfavorite' : 'Favorite', icon: 'star', fn: async () => { s.favorite = !s.favorite; await saveScore(s); } },
    { label: 'Move to Folder…', icon: 'folder', fn: () => moveScores([s.id]) },
    { label: 'Also Show In Folder…', icon: 'link', hint: 'alias', fn: () => aliasScores([s.id]) },
    { label: 'Add to Setlist…', icon: 'setlist', fn: () => addScoresToSetlist([s.id]) },
    { label: 'Pin as Hub', icon: 'pin', fn: () => pin({ type: 'score', ref: s.id, title: s.title }) },
    '-',
    { label: 'Transpose for…', icon: 'music', hint: s.source?.kind === 'musicxml' ? 'new copy' : 'convert first', fn: () => transposeDialog(s) },
    { label: 'Clone', icon: 'copy', fn: () => cloneScore(s) },
    { label: 'Share / Export…', icon: 'share', fn: () => import('./export.js').then(m => m.exportScoreSheet(s)) },
    ctx.setlist ? { label: 'Remove from Setlist', icon: 'close', fn: () => ctx.removeFromSetlist(s) } : null,
    ctx.folder != null && (s.aliases || []).includes(ctx.folder) ? { label: 'Remove Alias Here', icon: 'close', fn: async () => { s.aliases = s.aliases.filter(a => a !== ctx.folder); await saveScore(s); } } : null,
    s.hub ? { label: 'From hub: ' + (state.hubs.get(s.hub.hubId)?.name || 'shared'), icon: 'hub', disabled: true } : null,
    { label: 'Delete', icon: 'trash', danger: true, fn: () => deleteScores([s.id]) },
  ], { title: s.title });
}

// ---------- Collections (grid/list + sort + selection) ----------
const SORTS = [['title', 'Title'], ['composer', 'Composer'], ['added', 'Recently Added'], ['opened', 'Recently Played'], ['fresh', 'Least Recently Played'], ['rating', 'Rating'], ['difficulty', 'Difficulty'], ['plays', 'Most Played']];

function collectionControls(onChange, { sortable = true } = {}) {
  const view = state.settings.libraryView;
  return h('div', { class: 'row gap' },
    sortable ? btn(SORTS.find(s => s[0] === state.settings.librarySort)?.[1] || 'Sort', e => menu(e.currentTarget, SORTS.map(([k, l]) => ({ label: l, checked: state.settings.librarySort === k, fn: () => setSetting('librarySort', k) }))), { icon: 'list', class: 'sm' }) : null,
    h('div', { class: 'seg' },
      h('button', { class: view === 'grid' ? 'on' : '', onclick: () => setSetting('libraryView', 'grid'), title: 'Grid' }, icon('grid', 18)),
      h('button', { class: view === 'list' ? 'on' : '', onclick: () => setSetting('libraryView', 'list'), title: 'List' }, icon('list', 18))),
    btn('Select', () => { sel.on = !sel.on; sel.ids.clear(); refreshSelection(); }, { class: 'sm', icon: 'check' }));
}

export function collection(scores, ctx = {}) {
  const sorted = ctx.noSort ? scores : M.sortScores(scores, state.settings.librarySort);
  ctx.list = ctx.list || sorted.map(s => s.id);
  if (!sorted.length) return null;
  sorted.forEach(s => shownIds.add(s.id));
  const list = state.settings.libraryView === 'list';
  const make = list ? scoreRow : scoreCard;
  const wrap = h('div', { class: list ? 'list' : 'grid' });
  const CHUNK = 150;
  let n = 0;
  const more = (k = CHUNK) => { wrap.append(sorted.slice(n, n + k).map(s => make(s, ctx))); n += k; };
  more(Math.max(CHUNK, renderAtLeast));
  if (n < sorted.length) {
    // big libraries: render progressively as the user scrolls
    const sentinel = h('div', { style: { height: '1px', gridColumn: '1 / -1' } });
    wrap.append(sentinel);
    const io = new IntersectionObserver(es => {
      if (!es.some(e => e.isIntersecting)) return;
      sentinel.remove(); more();
      if (n < sorted.length) wrap.append(sentinel); else io.disconnect();
    }, { rootMargin: '1200px' });
    io.observe(sentinel);
  }
  return wrap;
}

function refreshSelection() {
  $$('.card, .lrow[data-id]').forEach(el => {
    const on = sel.ids.has(el.dataset.id);
    el.classList.toggle('selected', on);
    el.querySelector('.sel')?.classList.toggle('hidden', !sel.on);
  });
  $('.selbar')?.remove();
  if (!sel.on) return;
  const ids = () => [...sel.ids];
  const n = sel.ids.size;
  const bar = h('div', { class: 'selbar' },
    h('span', { class: 'small', style: { padding: '0 8px', fontWeight: 700 } }, n + ' selected'),
    btn('All', () => { shownIds.forEach(id => sel.ids.add(id)); $$('.card, .lrow[data-id]').forEach(el => sel.ids.add(el.dataset.id)); refreshSelection(); }, { class: 'sm' }),
    btn('Move', () => moveScores(ids()), { icon: 'folder', class: 'sm', disabled: !n }),
    btn('Alias', () => aliasScores(ids()), { icon: 'link', class: 'sm', disabled: !n }),
    btn('Setlist', () => addScoresToSetlist(ids()), { icon: 'setlist', class: 'sm', disabled: !n }),
    btn('Edit', () => batchEdit(ids()), { icon: 'tag', class: 'sm', disabled: !n }),
    btn('Merge', () => import('./pages.js').then(m => m.mergeScores(ids())), { icon: 'pages', class: 'sm', disabled: n < 2 }),
    btn('Export', () => import('./export.js').then(m => m.exportScoresZip(ids())), { icon: 'share', class: 'sm', disabled: !n }),
    btn('Delete', () => deleteScores(ids()), { icon: 'trash', class: 'sm danger', disabled: !n }),
    btn('Done', () => { clearSelection(); refreshSelection(); }, { class: 'sm primary' }));
  document.body.append(bar);
}

// Drop target: accepts internal drags (scores → folder/setlist) and external files (import into folder)
export function makeDropTarget(el, target) {
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', async e => {
    el.classList.remove('drop');
    const internal = e.dataTransfer.getData('application/x-standlight');
    if (internal) {
      e.preventDefault(); e.stopPropagation();
      const { scores } = JSON.parse(internal);
      if (target.folder != null) { for (const id of scores) { const s = state.scores.get(id); s.path = cleanPath(target.folder); await saveScore(s); } toast(`Moved to ${target.folder || 'Files'}`); }
      if (target.setlist) { await M.addToSetlist(target.setlist, scores.map(id => ({ type: 'score', id }))); toast('Added to ' + target.setlist.title); }
      return;
    }
    if (target.folder != null && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault(); e.stopPropagation();
      const items = await itemsFromDataTransfer(e.dataTransfer);
      await importItems(items, target.folder);
    }
  });
}

// ---------- Pages ----------
function renderHome(content, top) {
  topbar(top, { title: 'Home' });
  const recent = (state.settings.recent || []).map(r => r.type === 'score' ? state.scores.get(r.id) : null).filter(s => s && !s.deletedAt).slice(0, 14);
  const pins = state.settings.pins || [];
  const all = M.liveScores();
  const banner = [];
  if (!all.length) {
    content.replaceChildren(
      h('div', { class: 'empty' }, h('div', { class: 'logo' }, 'Stand', h('b', {}, 'light')),
        h('h3', {}, 'No music yet'),
        h('p', {}, 'Import PDFs, a zipped folder or a forScore backup.'),
        h('div', { class: 'row gap', style: { justifyContent: 'center', flexWrap: 'wrap', marginTop: '16px' } },
          btn('Import Files', () => importSheet(''), { icon: 'import', class: 'primary' }),
          btn('Import from forScore', () => go({ name: 'import', tab: 'forscore' }), { icon: 'import' }),
          btn('Find Music', () => go({ name: 'imslp' }), { icon: 'globe' }),
          btn('Add Sample Music', () => import('./demo.js').then(m => m.makeDemo()), { icon: 'music' }),
          btn('Demo Tour', () => import('./tour.js').then(m => m.startTour()), { icon: 'play' }))),
      quickTools());
    return;
  }
  import('./app.js').then(a => { if (a.backupDue()) $('#home-banner')?.replaceChildren(h('div', { class: 'banner' }, icon('cloud'), h('div', { class: 'grow' }, h('b', {}, 'Time for a backup. '), `Last backup: ${fmtAgo(state.settings.lastBackup)}. Save your whole library to iCloud, a USB drive or Google Drive.`), btn('Back Up Now', () => go({ name: 'backup' }), { class: 'primary sm' }))); });
  content.replaceChildren(
    h('div', { id: 'home-banner' }),
    recent.length ? [h('div', { class: 'section-h' }, 'Recently Opened'), h('div', { class: 'hero' }, recent.map(s => scoreCard(s, { list: recent.map(x => x.id) })))] : null,
    (() => { const sls = [...state.setlists.values()].sort((a, b) => (b.playedAt || b.updatedAt || 0) - (a.playedAt || a.updatedAt || 0)).slice(0, 5);
      return sls.length ? [h('div', { class: 'section-h' }, 'Setlists', h('span', { class: 'grow' }), btn('See All', () => go({ name: 'setlists' }), { class: 'sm ghost' })),
        h('div', { class: 'list' }, sls.map(sl => h('div', { class: 'lrow', onclick: () => go({ name: 'setlist', id: sl.id }) },
          icon(sl.smart ? 'smart' : 'setlist', 20, 'accent'),
          h('div', { class: 'grow' }, h('div', { class: 'ttl ellipsis' }, sl.title), h('div', { class: 'sub' }, sl.smart ? 'Smart setlist' : count(sl.items.length, 'item'))),
          btn('Play', e => { e.stopPropagation(); playSetlist(sl); }, { icon: 'play', iconOnly: true, class: 'ghost sm' }))))] : null; })(),
    pins.length ? [h('div', { class: 'section-h' }, 'Pinned', h('span', { class: 'grow' }), btn('Pin…', () => pinPicker(), { class: 'sm ghost' })), h('div', { class: 'list' }, pins.map((p, i) => hubTile(p, i)))] : null,
    h('div', { class: 'section-h' }, 'Tools'), quickTools(),
    h('div', { class: 'section-h' }, 'Recently Added'),
    collection(M.sortScores(all, 'added').slice(0, 12), { noSort: true }));
}
function quickTools() {
  const t = (label, ic, fn) => h('button', { onclick: fn }, icon(ic, 20), label);
  return h('div', { class: 'quick' },
    t('Metronome', 'metronome', () => import('./tools.js').then(m => m.openTool('metronome'))),
    t('Tuner', 'tuner', () => import('./tools.js').then(m => m.openTool('tuner'))),
    t('Drone', 'drone', () => import('./tools.js').then(m => m.openTool('drone'))),
    t('Piano', 'piano', () => import('./tools.js').then(m => m.openTool('piano'))),
    t('Recorder', 'mic', () => import('./tools.js').then(m => m.openTool('recorder'))),
    t('Import', 'import', () => importSheet(currentFolder())),
    t('Scan Pages', 'camera', () => import('./pages.js').then(m => m.scanFlow(''))),
    t('Blank Manuscript', 'pages', () => import('./pages.js').then(m => m.templateFlow(''))),
    t('Random Spot', 'zap', () => import('./spots.js').then(m => m.randomSpot())),
    t('Sample Music', 'music', () => import('./demo.js').then(m => m.makeDemo())),
    t('Demo Tour', 'play', () => import('./tour.js').then(m => m.startTour())));
}

export function pinRoute(p) {
  return ({
    folder: { name: 'folder', path: p.ref }, setlist: { name: 'setlist', id: p.ref }, smart: { name: 'setlist', id: p.ref },
    hub: { name: 'hub', id: p.ref }, category: { name: 'cat', field: p.field, value: p.ref }, search: { name: 'search', q: p.ref },
    score: { name: 'openscore', id: p.ref }, bookmark: { name: 'openbookmark', id: p.ref },
  })[p.type] || { name: 'home' };
}
function hubTile(p, i) {
  const what = p.type === 'folder' ? count(M.scoresIn(p.ref, true).length, 'score') : p.type === 'setlist' ? count((state.setlists.get(p.ref)?.items || []).length, 'item') : p.type === 'hub' ? 'Shared hub' : p.type;
  return h('div', { class: 'lrow hub-row', onclick: () => openPin(p) },
    icon({ folder: 'folder', setlist: 'setlist', hub: 'hub', score: 'music', bookmark: 'bookmark', category: 'tag', search: 'search' }[p.type] || 'pin', 20, 'accent'),
    h('div', { class: 'grow' }, h('div', { class: 'ttl ellipsis' }, p.title), h('div', { class: 'sub' }, what)),
    btn('Options', e => { e.stopPropagation(); menu(e.currentTarget, [
      { label: 'Rename', icon: 'text', fn: async () => { const t = await promptDlg('Name', { value: p.title }); if (t) { p.title = t; await setSetting('pins', [...state.settings.pins]); } } },
      { label: 'Move Up', icon: 'up', disabled: i === 0, fn: async () => { const a = [...state.settings.pins];[a[i - 1], a[i]] = [a[i], a[i - 1]]; await setSetting('pins', a); } },
      { label: 'Unpin', icon: 'close', danger: true, fn: () => unpin(i) }]); }, { icon: 'more', iconOnly: true, class: 'ghost sm' }));
}
function openPin(p) {
  if (p.type === 'score') return openScore(p.ref);
  if (p.type === 'bookmark') { const b = state.bookmarks.get(p.ref); return b && openScore(b.scoreId, { bookmark: b.id }); }
  go(pinRoute(p));
}
export async function pin(p) {
  const pins = state.settings.pins || [];
  if (pins.some(x => x.type === p.type && x.ref === p.ref)) return toast('Already pinned');
  await setSetting('pins', [...pins, p]);
  toast('Pinned to Home: ' + p.title);
}
export async function unpin(i) { const a = [...state.settings.pins]; a.splice(i, 1); await setSetting('pins', a); }
function pinPicker() {
  const items = [
    ...Array.from(M.allFolderPaths()).sort().map(f => ({ label: f, icon: 'folder', fn: () => pin({ type: 'folder', ref: f, title: baseName(f) }) })),
    '-',
    ...Array.from(state.setlists.values()).map(s => ({ label: s.title, icon: s.smart ? 'smart' : 'setlist', fn: () => pin({ type: 'setlist', ref: s.id, title: s.title }) })),
    '-',
    ...Array.from(state.hubs.values()).map(hb => ({ label: hb.name, icon: 'hub', fn: () => pin({ type: 'hub', ref: hb.id, title: hb.name }) })),
  ];
  menu(null, items.length > 2 ? items : [{ label: 'No folders or setlists yet', disabled: true }], { title: 'Pin a hub' });
}

function renderAll(content, top) {
  const scores = M.liveScores();
  topbar(top, { title: 'All Scores', actions: [btn('Find Duplicates', () => import('./dupes.js').then(m => m.duplicatesSheet()), { icon: 'copy', class: 'sm' }), btn('Import', () => importSheet(''), { icon: 'import', class: 'sm' })] });
  content.replaceChildren(h('div', { class: 'toolbar2' }, h('span', { class: 'muted small grow' }, count(scores.length, 'score')), collectionControls()),
    collection(scores, { showPath: true }) || empty('library', 'No scores yet', 'Import some music to get started.', btn('Import', () => importSheet(''), { class: 'primary' })));
}

function renderFolder(content, top, r) {
  const path = cleanPath(r.path);
  const subs = M.childFolders(path);
  const here = M.scoresIn(path, false);
  const bms = M.bookmarksIn(path);
  const deep = r.deep ?? (!here.length && !!path);
  const sls = [...state.setlists.values()].filter(sl => cleanPath(sl.folder || '') === path).sort((a, b) => a.title.localeCompare(b.title));
  topbar(top, {
    crumbs: crumbsFor(path), actions: [
      btn('New Folder', async () => { const n = await promptDlg('New folder in ' + (path || 'Files'), { placeholder: 'Name (use / for nested, e.g. Solos/Bach)' }); if (n) await M.createFolder(joinPath(path, n)); }, { icon: 'plus', class: 'sm' }),
      btn('Import Here', () => importSheet(path), { icon: 'import', class: 'sm' }),
      path ? btn('Folder options', e => folderMenu(e.currentTarget, path), { icon: 'more', iconOnly: true, class: 'ghost' }) : (here.length ? btn('Organize…', () => organizeFolder(''), { icon: 'folder', class: 'sm' }) : null),
    ],
  });
  const total = M.scoresIn(path, true);
  const shown = deep ? total : here;
  content.replaceChildren(
    subs.length ? [h('div', { class: 'section-h' }, 'Folders'), h('div', { class: 'folders' }, subs.map(f => folderTile(f)))] : null,
    sls.length ? [h('div', { class: 'section-h' }, 'Setlists'), h('div', { class: 'list' }, sls.map(setlistRow))] : null,
    h('div', { class: 'section-h' }, deep ? `All scores in ${path || 'Files'} (incl. subfolders)` : 'Scores', h('span', { class: 'grow' }),
      total.length > here.length || deep ? btn(deep ? 'Only this folder' : `Include subfolders (${total.length})`, () => go({ ...r, deep: !deep }, { replace: true }), { class: 'sm' }) : null,
      shown.length ? btn('Play All', () => openScore(M.sortScores(shown, state.settings.librarySort)[0].id, { list: M.sortScores(shown, state.settings.librarySort).map(s => s.id), listTitle: baseName(path) || 'Files' }), { icon: 'play', class: 'sm primary' }) : null),
    shown.length ? h('div', { class: 'toolbar2' }, h('span', { class: 'grow' }), collectionControls()) : null,
    collection(shown, { folder: path, listTitle: baseName(path), showPath: deep }) || (!subs.length ? empty('folder', 'Empty folder', 'Import files here, or drag scores onto this folder in the sidebar.', btn('Import Here', () => importSheet(path), { class: 'primary' })) : null),
    bms.length ? [h('div', { class: 'section-h' }, 'Bookmarks in this folder'), bookmarkList(bms)] : null);
}
function folderTile(f) {
  const st = M.folderStats(f);
  const color = state.folders.get(f)?.color; // plain, like Files, unless the user gave the folder a color
  const el = h('div', { class: 'folder-tile', onclick: () => go({ name: 'folder', path: f }) },
    h('div', { class: 'fi' + (color ? '' : ' plain'), style: color ? { background: color } : {} }, icon('folder', 20)),
    h('div', { class: 'grow' }, h('div', { class: 'ellipsis', style: { fontWeight: 600 } }, baseName(f)), h('div', { class: 'small muted' }, count(st.count, 'score') + (st.sub ? ' · ' + count(st.sub, 'folder') : ''))));
  el.addEventListener('contextmenu', e => { e.preventDefault(); folderMenu(el, f); });
  longPress(el, () => folderMenu(el, f));
  makeDropTarget(el, { folder: f });
  return el;
}
// Auto-organize: move the scores directly in a folder into subfolders by composer / genre / key / status / letter.
// A safety snapshot is taken first so it can be undone from Backup & Restore.
export function organizeFolder(f) {
  const scores = M.scoresIn(f, false);
  if (!scores.length) return toast('No scores directly in this folder');
  const clean = c => c.replace(/\(.*?\)|\b1[0-9]{3}\s*[-–]\s*(1[0-9]{3}|20[0-9]{2})?\b/g, ' ').replace(/\s+/g, ' ').trim();
  const surname = c => { c = clean(c); const p = c.split(/\s+/); return p.length > 1 ? `${p[p.length - 1]}, ${p.slice(0, -1).join(' ')}` : c; };
  const ways = {
    composer: { label: 'Composer (Surname, First)', key: s => s.composers?.[0] ? surname(s.composers[0]) : 'Unknown Composer' },
    composerLast: { label: 'Composer surname only', key: s => s.composers?.[0] ? clean(s.composers[0]).split(/\s+/).pop() : 'Unknown Composer' },
    genre: { label: 'Genre', key: s => s.genres?.[0] || 'Other' },
    key: { label: 'Key', key: s => s.key || 'No key' },
    status: { label: 'Status', key: s => s.status || 'No status' },
    letter: { label: 'First letter of title (A–Z)', key: s => (norm(s.title).match(/[a-z0-9]/)?.[0] || '#').toUpperCase() },
  };
  let way = 'composer';
  const preview = h('div', { class: 'small muted', style: { maxHeight: '220px', overflow: 'auto' } });
  const draw = () => {
    const groups = new Map();
    for (const s of scores) { const k = ways[way].key(s).replace(/\//g, '-'); groups.set(k, (groups.get(k) || 0) + 1); }
    preview.replaceChildren(...[...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => h('div', {}, `${f}/${k} — ${n} score${n > 1 ? 's' : ''}`)));
  };
  const sel = h('select', { onchange: e => { way = e.target.value; draw(); } }, Object.entries(ways).map(([k, w]) => h('option', { value: k }, w.label)));
  draw();
  const sh = sheet('Organize “' + baseName(f) + '”', h('div', { class: 'dlg' },
    h('p', { class: 'small' }, `Sort the ${count(scores.length, 'score')} sitting directly in this folder into subfolders. Setlists, bookmarks and annotations are unaffected; aliases are kept.`),
    h('label', { class: 'field' }, 'Group by', sel), preview,
    h('div', { class: 'row gap end' }, btn('Cancel', () => sh.close()), btn('Organize', async () => {
      sh.close();
      const B = await import('./backup.js'); await B.autoSnapshot(true, 'Before organizing ' + f);
      for (const s of scores) { s.path = joinPath(f, ways[way].key(s).replace(/\//g, '-')); await saveScore(s); await M.createFolder(s.path); }
      toast(`Organized ${count(scores.length, 'score')} — undo from Backup › Safety snapshots`, 5000);
    }, { class: 'primary' }))), { size: 'small' });
}

export function folderMenu(anchor, f) {
  menu(anchor, [
    { label: 'Open', icon: 'folder', fn: () => go({ name: 'folder', path: f }) },
    { label: 'Play All as Setlist', icon: 'play', fn: () => { const l = M.sortScores(M.scoresIn(f, true), 'title'); l.length && openScore(l[0].id, { list: l.map(s => s.id), listTitle: baseName(f) }); } },
    { label: 'Pin as Hub', icon: 'pin', fn: () => pin({ type: 'folder', ref: f, title: baseName(f) }) },
    { label: 'Add Folder to Setlist…', icon: 'setlist', hint: 'stays in sync', fn: () => pickSetlist(async sl => { await M.addToSetlist(sl, [{ type: 'folder', id: f, recursive: true }]); toast('Folder linked into ' + sl.title); }) },
    { label: 'Rename / Move…', icon: 'text', fn: async () => { const n = await promptDlg('Folder path', { value: f }); if (n && cleanPath(n) !== f) { await M.renameFolder(f, n); go({ name: 'folder', path: cleanPath(n) }, { replace: true }); } } },
    { label: 'Color', icon: 'sun', fn: () => menu(anchor, Object.entries(LABEL_COLORS).map(([n, c]) => ({ label: n, fn: async () => saveFolder({ ...(state.folders.get(f) || { path: f }), color: c }) }))) },
    { label: 'Organize Into Subfolders…', icon: 'folder', hint: 'by composer, genre…', fn: () => organizeFolder(f) },
    { label: 'Import Into Folder', icon: 'import', fn: () => importSheet(f) },
    { label: 'Export Folder (zip)', icon: 'share', fn: () => import('./export.js').then(m => m.exportScoresZip(M.scoresIn(f, true).map(s => s.id), baseName(f), f)) },
    { label: 'Share as Hub…', icon: 'hub', fn: () => import('./hubs.js').then(m => m.publishHubFlow(f)) },
    '-',
    { label: 'Delete Folder (keep scores)', icon: 'trash', danger: true, fn: async () => { if (await confirmDlg(`Delete “${f}”? Its scores move up to “${parentPath(f) || 'Files'}”.`, { ok: 'Delete Folder', danger: true })) { await M.deleteFolder(f, false); if (isUnder(currentFolder(), f)) go({ name: 'folder', path: parentPath(f) }, { replace: true }); } } },
    { label: 'Delete Folder and Scores', icon: 'trash', danger: true, fn: async () => { const n = M.scoresIn(f, true).length; if (await confirmDlg(`Move “${f}” and ${count(n, 'score')} to Recently Deleted?`, { ok: 'Delete', danger: true })) { await M.deleteFolder(f, true); go({ name: 'folder', path: parentPath(f) }, { replace: true }); } } },
  ], { title: f });
}

function renderRecent(content, top) {
  topbar(top, { title: 'Recent' });
  const items = (state.settings.recent || []).map(r => r.type === 'score' ? state.scores.get(r.id) : null).filter(s => s && !s.deletedAt);
  content.replaceChildren(collection(items, { noSort: true, showPath: true }) || empty('clock', 'Nothing played yet', 'Scores you open appear here.'));
}
function renderFavorites(content, top) {
  topbar(top, { title: 'Favorites', actions: [btn('Pin', () => pin({ type: 'search', ref: 'is:favorite', title: 'Favorites' }), { icon: 'pin', class: 'sm' })] });
  const items = M.liveScores().filter(s => s.favorite);
  content.replaceChildren(h('div', { class: 'toolbar2' }, h('span', { class: 'grow' }), collectionControls()), collection(items, { showPath: true }) || empty('star', 'No favorites', 'Long-press a score and choose Favorite.'));
}

// ---------- Search ----------
function renderSearch(content, top, r) {
  topbar(top, { title: 'Search', search: false });
  const input = h('input', { type: 'search', placeholder: 'Titles, composers, tags, folders, setlists, bookmarks, text inside PDFs…', value: r.q || '', style: { fontSize: '18px', padding: '14px 16px' } });
  const deepBox = h('input', { type: 'checkbox', checked: true });
  const out = h('div');
  const run = async () => {
    const q = input.value.trim();
    r.q = q; try { sessionStorage.setItem('fs.route', JSON.stringify(r)); } catch { } rememberPlace({ route: r });
    if (q === 'is:favorite') { out.replaceChildren(collection(M.liveScores().filter(s => s.favorite), { showPath: true })); return; }
    if (!q) {
      const rec = (state.settings.recent || []).slice(0, 12).map(x => state.scores.get(x.id)).filter(Boolean);
      out.replaceChildren(h('div', { class: 'section-h' }, 'Recent'), rec.length ? h('div', { class: 'list' }, rec.map(s => scoreRow(s, { showPath: true }))) : h('p', { class: 'muted' }, 'Type to search your whole library.'));
      return;
    }
    const res = M.search(q, { deep: deepBox.checked });
    const parts = [];
    if (res.folders.length) parts.push(h('div', { class: 'section-h' }, 'Folders'), h('div', { class: 'folders' }, res.folders.slice(0, 12).map(folderTile)));
    if (res.setlists.length) parts.push(h('div', { class: 'section-h' }, 'Setlists'), h('div', { class: 'list' }, res.setlists.map(setlistRow)));
    if (res.scores.length) parts.push(h('div', { class: 'section-h' }, `Scores (${res.scores.length})`, h('span', { class: 'grow' }), btn('Save as Smart Setlist', () => saveSearchAsSmart(q), { class: 'sm', icon: 'smart' })), h('div', { class: 'list' }, res.scores.slice(0, 200).map(s => scoreRow(s, { showPath: true, list: res.scores.map(x => x.id) }))));
    if (res.bookmarks.length) parts.push(h('div', { class: 'section-h' }, 'Bookmarks'), bookmarkList(res.bookmarks));
    const jr = await import('./journal.js'), jhits = jr.searchJournal(q);
    if (input.value.trim() !== q) return; // a newer search has started
    if (jhits.length) parts.push(h('div', { class: 'section-h' }, 'Journal'), h('div', { class: 'list' }, jhits.slice(0, 30).map(j => h('div', { class: 'lrow click', role: 'button', tabindex: 0, onclick: () => go({ name: 'journal', id: j.id }) },
      icon('book', 20), h('div', { class: 'grow', style: { minWidth: 0 } }, h('div', { class: 'ellipsis' }, jr.preview(j)), h('div', { class: 'small muted' }, new Date(j.createdAt).toLocaleDateString()))))));
    if (res.text.length) parts.push(h('div', { class: 'section-h' }, 'Text found inside PDFs'), h('div', { class: 'list' }, res.text.slice(0, 60).map(s => scoreRow(s, { showPath: true }))));
    if (!parts.length) parts.push(empty('search', 'No results', `Nothing matches “${q}”.`, btn('Find music for it', () => go({ name: 'imslp', q }), { icon: 'globe' })));
    out.replaceChildren(...parts);
  };
  input.addEventListener('input', debounce(run, 120));
  deepBox.addEventListener('change', run);
  content.replaceChildren(h('div', { class: 'col gap', style: { marginBottom: '12px' } }, input, h('label', { class: 'row gap small muted' }, deepBox, 'Also search text inside PDFs')), out);
  run();
  setTimeout(() => input.focus(), 50);
}
async function saveSearchAsSmart(q) {
  const title = await promptDlg('Smart setlist name', { value: q });
  if (!title) return;
  const sl = await M.newSetlist(title);
  sl.smart = { match: 'all', rules: q.split(/\s+/).map(w => ({ field: 'title', op: 'has', value: w })), sort: 'title' };
  // search semantic: words can match anywhere → use a special "any field" rule
  sl.smart.rules = [{ field: 'text', op: 'has', value: q }];
  await saveSetlist(sl);
  go({ name: 'setlist', id: sl.id });
}

// ---------- Setlists ----------
function setlistRow(sl) {
  const n = sl.smart ? M.smartResults(sl.smart).length : (sl.items || []).length;
  const el = h('div', { class: 'lrow', onclick: () => go({ name: 'setlist', id: sl.id }) },
    icon(sl.smart ? 'smart' : 'setlist', 22),
    h('div', { class: 'grow' }, h('div', { class: 'ttl ellipsis' }, sl.title), h('div', { class: 'sub' }, count(n, 'item') + (sl.folder ? ' · ' + sl.folder : '') + (sl.date ? ' · ' + sl.date : '') + (sl.smart ? ' · smart' : ''))),
    btn('Play', e => { e.stopPropagation(); playSetlist(sl); }, { icon: 'play', iconOnly: true, class: 'ghost' }));
  el.addEventListener('contextmenu', e => { e.preventDefault(); setlistMenu(el, sl); });
  longPress(el, () => setlistMenu(el, sl));
  makeDropTarget(el, { setlist: sl });
  return el;
}
function renderSetlists(content, top) {
  topbar(top, { title: 'Setlists', actions: [btn('New Setlist', () => createSetlistFlow(), { icon: 'plus', class: 'sm primary' }), btn('New Smart Setlist', () => editSmart(), { icon: 'smart', class: 'sm' })] });
  const all = Array.from(state.setlists.values());
  const sortBy = localStorage.getItem('fs.slsort') || 'title';
  const sorted = all.sort(sortBy === 'recent' ? (a, b) => (b.playedAt || b.updatedAt || 0) - (a.playedAt || a.updatedAt || 0) : sortBy === 'fresh' ? (a, b) => (a.playedAt || 0) - (b.playedAt || 0) : (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  const groups = new Map();
  for (const s of sorted) { const k = s.folder || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  content.replaceChildren(
    h('div', { class: 'toolbar2' }, h('span', { class: 'grow muted small' }, 'Setlists can hold scores, bookmarks, placeholders and live folders. Smart setlists fill themselves from rules.'),
      h('div', { class: 'seg' }, ...[['title', 'A–Z'], ['recent', 'Recent'], ['fresh', 'Fresh']].map(([k, l]) => h('button', { class: sortBy === k ? 'on' : '', onclick: () => { localStorage.setItem('fs.slsort', k); rerender(); } }, l)))),
    all.length ? [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([folder, list]) => [folder ? h('div', { class: 'section-h' }, icon('folder', 16), folder) : null, h('div', { class: 'list' }, list.map(setlistRow))])
      : empty('setlist', 'No setlists yet', 'Group scores for a concert, lesson or audition.', btn('New Setlist', () => createSetlistFlow(), { class: 'primary' })));
}
export async function createSetlistFlow(itemsToAdd = []) {
  const t = await promptDlg('New setlist', { placeholder: 'e.g. Spring Recital, or Gigs/2026/May (folders with /)' });
  if (!t) return null;
  const parts = t.split('/').map(s => s.trim()).filter(Boolean);
  const sl = await M.newSetlist(parts.pop(), parts.join('/'));
  if (itemsToAdd.length) await M.addToSetlist(sl, itemsToAdd);
  if (!itemsToAdd.length) go({ name: 'setlist', id: sl.id });
  return sl;
}
function setlistMenu(anchor, sl) {
  menu(anchor, [
    { label: 'Play', icon: 'play', fn: () => playSetlist(sl) },
    { label: 'Rename', icon: 'text', fn: async () => { const t = await promptDlg('Rename setlist', { value: sl.title }); if (t) { sl.title = t; await saveSetlist(sl); } } },
    { label: 'Move to Setlist Folder…', icon: 'folder', fn: async () => { const t = await promptDlg('Setlist folder', { value: sl.folder || '', placeholder: 'e.g. Gigs/2026' }); if (t != null) { sl.folder = cleanPath(t); await saveSetlist(sl); } } },
    { label: 'Info & Notes', icon: 'info', fn: () => setlistInfo(sl) },
    { label: 'Set Date / Venue…', icon: 'clock', fn: async () => { const t = await promptDlg('Date, venue or note', { value: sl.date || '' }); if (t != null) { sl.date = t; await saveSetlist(sl); } } },
    { label: 'Duplicate', icon: 'copy', fn: async () => { const c = { ...structuredClone(sl), id: uid('l_'), title: sl.title + ' copy' }; await saveSetlist(c); } },
    { label: sl.pinnedSidebar ? 'Remove from Sidebar' : 'Show in Sidebar', icon: 'menu', fn: async () => { sl.pinnedSidebar = !sl.pinnedSidebar; await saveSetlist(sl); } },
    { label: 'Pin as Hub', icon: 'pin', fn: () => pin({ type: 'setlist', ref: sl.id, title: sl.title }) },
    sl.smart ? { label: 'Edit Rules', icon: 'smart', fn: () => editSmart(sl) } : { label: 'Convert Smart → Fixed', icon: 'smart', disabled: true },
    { label: 'Export / Share…', icon: 'share', fn: () => import('./export.js').then(m => m.exportSetlistSheet(sl)) },
    { label: 'Delete Setlist', icon: 'trash', danger: true, fn: async () => { if (await confirmDlg(`Delete setlist “${sl.title}”? Scores are not deleted.`, { ok: 'Delete', danger: true })) { state.setlists.delete(sl.id); await db.del('setlists', sl.id); notify('setlists'); if (app.route.id === sl.id) go({ name: 'setlists' }, { replace: true }); } } },
  ], { title: sl.title });
}
export function playSetlist(sl, startIndex = 0, opts = {}) {
  const entries = M.expandSetlist(sl).filter(e => e.kind !== 'placeholder' || true);
  const playable = entries.map((e, i) => ({ ...e, i }));
  const first = playable.slice(startIndex).find(e => e.kind !== 'placeholder');
  if (!first) return toast('Nothing to play');
  sl.playedAt = Date.now(); saveSetlist(sl);
  import('./viewer.js').then(v => v.openScore(first.score.id, { setlist: sl.id, index: playable.indexOf(first), bookmark: first.bookmark?.id, perform: !!opts.perform }));
}

function renderSetlist(content, top, r) {
  const sl = state.setlists.get(r.id);
  if (!sl) return go({ name: 'setlists' }, { replace: true });
  topbar(top, {
    title: sl.title, actions: [
      btn('Play', () => playSetlist(sl), { icon: 'play', class: 'sm primary' }),
      btn('Perform', () => playSetlist(sl, 0, { perform: true }), { icon: 'lock', class: 'sm', title: 'Play in performance mode: Stage Lock, screen awake, no messages, next piece shown on the last page' }),
      !sl.smart ? btn('Add', e => menu(e.currentTarget, [
        { label: 'Scores…', icon: 'music', fn: () => pickScores(ids => M.addToSetlist(sl, ids.map(id => ({ type: 'score', id })))) },
        { label: 'Bookmarks…', icon: 'bookmark', fn: () => pickBookmarks(ids => M.addToSetlist(sl, ids.map(id => ({ type: 'bookmark', id })))) },
        { label: 'Live Folder…', icon: 'folder', hint: 'auto-updates', fn: () => pickFolder('Link folder', async f => M.addToSetlist(sl, [{ type: 'folder', id: f, recursive: true }])) },
        { label: 'Placeholder…', icon: 'text', hint: 'e.g. Intermission', fn: async () => { const t = await promptDlg('Placeholder title', { placeholder: 'Intermission, Speech, Encore…' }); if (t) M.addToSetlist(sl, [{ type: 'placeholder', title: t }]); } },
      ]), { icon: 'plus', class: 'sm' }) : btn('Edit Rules', () => editSmart(sl), { icon: 'smart', class: 'sm' }),
      btn('More', e => setlistMenu(e.currentTarget, sl), { icon: 'more', iconOnly: true, class: 'ghost' }),
    ],
  });
  const entries = M.expandSetlist(sl);
  const totalDur = entries.reduce((a, e) => a + (e.score?.duration || 0), 0);
  const info = h('div', { class: 'toolbar2' }, h('span', { class: 'muted small grow' }, count(entries.length, 'item') + (totalDur ? ` · total ${fmtDur(totalDur)}` : '') + (sl.date ? ` · ${sl.date}` : '') + (sl.smart ? ' · Smart setlist (updates automatically)' : ' · Drag ≡ to reorder')),
    btn((sl.noteLog || []).length ? `Notes (${sl.noteLog.length})` : 'Notes', () => setlistInfo(sl), { class: 'sm ghost', icon: 'info', title: 'Date, venue and notes for this setlist' }));
  if (!entries.length) { content.replaceChildren(info, empty('setlist', 'Empty setlist', sl.smart ? 'No scores match these rules yet.' : 'Add scores, bookmarks, a live folder or placeholders.')); return; }
  const list = h('div', { class: 'list' });
  if (sl.smart) {
    entries.forEach((e, i) => list.append(scoreRow(e.score, { list: entries.map(x => x.score.id) })));
  } else {
    (sl.items || []).forEach((it, idx) => {
      let label, sub, onopen, thumb = null;
      if (it.type === 'score') { const s = state.scores.get(it.id); if (!s || s.deletedAt) { label = '(missing score)'; } else { label = s.title; sub = subline(s); thumb = s.thumb; onopen = () => playSetlist(sl, entryIndexFor(sl, idx)); } }
      else if (it.type === 'bookmark') { const b = state.bookmarks.get(it.id); const s = b && state.scores.get(b.scoreId); label = b ? b.title : '(missing bookmark)'; sub = s ? `Bookmark in ${s.title} · pp. ${b.start}–${b.end}` : ''; thumb = s?.thumb; onopen = () => playSetlist(sl, entryIndexFor(sl, idx)); }
      else if (it.type === 'folder') { const n = M.scoresIn(it.id, it.recursive).length; label = baseName(it.id); sub = `Live folder · ${count(n, 'score')} · ${it.id}`; onopen = () => go({ name: 'folder', path: it.id }); }
      else { label = it.title; sub = 'Placeholder'; }
      const row = h('div', { class: 'lrow', 'data-idx': idx },
        h('span', { class: 'handle' }, icon('menu', 20)),
        h('span', { class: 'muted small', style: { width: '22px' } }, String(idx + 1)),
        thumb ? h('img', { class: 'mini', src: thumb }) : h('div', { class: 'mini', style: { display: 'grid', placeItems: 'center' } }, icon(it.type === 'placeholder' ? 'text' : it.type === 'folder' ? 'folder' : 'music', 16)),
        h('div', { class: 'grow', onclick: () => onopen && onopen() }, h('div', { class: 'ttl ellipsis' }, label), h('div', { class: 'sub ellipsis' }, sub || '')),
        btn('Remove', async e => { e.stopPropagation(); sl.items.splice(idx, 1); await saveSetlist(sl); }, { icon: 'close', iconOnly: true, class: 'ghost' }));
      list.append(row);
    });
    makeSortable(list, async (from, to) => { const [m] = sl.items.splice(from, 1); sl.items.splice(to, 0, m); await saveSetlist(sl); });
  }
  content.replaceChildren(info, list);
}
function entryIndexFor(sl, itemIdx) {
  // map raw item index → expanded entry index
  let n = 0;
  for (let i = 0; i < itemIdx; i++) { const it = sl.items[i]; n += it.type === 'folder' ? M.scoresIn(it.id, it.recursive).length : 1; }
  return n;
}

// Touch-friendly drag reordering by handle
export function makeSortable(list, onMove) {
  list.addEventListener('pointerdown', e => {
    const handle = e.target.closest('.handle'); if (!handle) return;
    const row = handle.closest('.lrow'); const rows = Array.from(list.children);
    const from = rows.indexOf(row); let to = from;
    row.classList.add('dragging'); e.preventDefault();
    const move = ev => {
      const y = ev.clientY;
      to = rows.findIndex(r => { const b = r.getBoundingClientRect(); return y < b.top + b.height / 2; });
      if (to < 0) to = rows.length - 1;
      rows.forEach((r, i) => r.style.borderTop = i === to && to !== from ? '3px solid var(--accent)' : '');
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      rows.forEach(r => r.style.borderTop = ''); row.classList.remove('dragging');
      if (to !== from) onMove(from, to > from ? to - 1 + (to === rows.length - 1 ? 1 : 0) : to);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
}

// Smart setlist editor
export function editSmart(sl) {
  const smart = structuredClone(sl?.smart || { match: 'all', rules: [{ field: 'path', op: 'is', value: '' }], sort: 'title' });
  const title = h('input', { type: 'text', value: sl?.title || '', placeholder: 'Smart setlist name' });
  const rulesBox = h('div', { class: 'col gap' });
  const preview = h('div', { class: 'small muted' });
  const draw = () => {
    rulesBox.replaceChildren(...smart.rules.map((r, i) => {
      const f = h('select', { onchange: e => { r.field = e.target.value; upd(); } }, M.RULE_FIELDS.concat([['text', 'Any text']]).map(([k, l]) => h('option', { value: k, selected: r.field === k }, l)));
      const op = h('select', { style: { maxWidth: '110px' }, onchange: e => { r.op = e.target.value; upd(); } }, [['is', 'is / has'], ['not', 'is not'], ['lt', 'less than']].map(([k, l]) => h('option', { value: k, selected: r.op === k }, l)));
      const listId = 'dl' + i;
      const sugg = r.field === 'path' ? [...M.allFolderPaths()] : r.field === 'composer' ? M.categoryValues('composers').map(x => x[0]) : r.field === 'genre' ? M.categoryValues('genres').map(x => x[0]) : r.field === 'tag' ? M.categoryValues('tags').map(x => x[0]) : r.field === 'label' ? M.categoryValues('labels').map(x => x[0]) : r.field === 'setlist' ? [...state.setlists.values()].map(s => s.title) : [];
      const v = h('input', { type: 'text', value: r.value ?? '', list: listId, oninput: e => { r.value = e.target.value; upd(); } });
      return h('div', { class: 'row gap' }, f, op, v, h('datalist', { id: listId }, sugg.map(x => h('option', { value: x }))), btn('Remove', () => { smart.rules.splice(i, 1); draw(); upd(); }, { icon: 'close', iconOnly: true, class: 'ghost' }));
    }));
  };
  const upd = () => { const n = M.smartResults(smart).length; preview.textContent = n === 1 ? '1 score matches right now' : `${n} scores match right now`; };
  draw(); upd();
  const s = sheet(sl ? 'Edit Smart Setlist' : 'New Smart Setlist', h('div', { class: 'dlg' }, title,
    h('div', { class: 'row gap' }, 'Match', h('select', { style: { width: 'auto' }, onchange: e => { smart.match = e.target.value; upd(); } }, h('option', { value: 'all', selected: smart.match === 'all' }, 'all rules'), h('option', { value: 'any', selected: smart.match === 'any' }, 'any rule'))),
    rulesBox, btn('Add Rule', () => { smart.rules.push({ field: 'tag', op: 'is', value: '' }); draw(); upd(); }, { icon: 'plus', class: 'sm' }),
    h('div', { class: 'row gap' }, 'Sort by', h('select', { style: { width: 'auto' }, onchange: e => smart.sort = e.target.value }, SORTS.map(([k, l]) => h('option', { value: k, selected: smart.sort === k }, l)))),
    preview,
    h('div', { class: 'row end gap' }, btn('Save', async () => {
      const t = title.value.trim() || 'Smart Setlist';
      const target = sl || await M.newSetlist(t);
      target.title = t; target.smart = smart; await saveSetlist(target); s.close(); opts.beforeLeave?.(); go({ name: 'setlist', id: target.id });
    }, { class: 'primary' }))), { size: '' });
}

// ---------- Bookmarks ----------
function bookmarkList(bms) {
  return h('div', { class: 'list' }, bms.map(b => {
    const s = state.scores.get(b.scoreId);
    const el = h('div', { class: 'lrow', onclick: () => openScore(b.scoreId, { bookmark: b.id }) },
      s?.thumb ? h('img', { class: 'mini', src: s.thumb }) : h('div', { class: 'mini' }),
      icon('bookmark', 18),
      h('div', { class: 'grow' }, h('div', { class: 'ttl ellipsis' }, b.title), h('div', { class: 'sub ellipsis' }, `${s?.title || '?'} · ${b.start === b.end ? 'p. ' + b.start : `pp. ${b.start}–${b.end}`}` + (b.path ? ' · ' + b.path : ''))),
      b.color ? h('span', { class: 'dot', style: { background: b.color } }) : null);
    const bm = () => menu(el, [
      { label: 'Open', icon: 'book', fn: () => openScore(b.scoreId, { bookmark: b.id }) },
      { label: 'Rename', icon: 'text', fn: async () => { const t = await promptDlg('Bookmark name', { value: b.title }); if (t) { b.title = t; await saveBookmark(b); } } },
      { label: 'Edit Pages / Info', icon: 'info', fn: () => import('./viewer.js').then(v => v.editBookmark(b)) },
      { label: 'Add to Setlist…', icon: 'setlist', fn: () => pickSetlist(sl => M.addToSetlist(sl, [{ type: 'bookmark', id: b.id }])) },
      { label: 'Show in Folder…', icon: 'folder', fn: () => pickFolder('Show bookmark in folder', async f => { b.path = f; await saveBookmark(b); }) },
      { label: 'Pin as Hub', icon: 'pin', fn: () => pin({ type: 'bookmark', ref: b.id, title: b.title }) },
      { label: 'Delete', icon: 'trash', danger: true, fn: async () => { state.bookmarks.delete(b.id); await db.del('bookmarks', b.id); notify('bookmarks'); } },
    ], { title: b.title });
    el.addEventListener('contextmenu', e => { e.preventDefault(); bm(); });
    longPress(el, bm);
    return el;
  }));
}
function renderBookmarks(content, top) {
  topbar(top, { title: 'Bookmarks' });
  const all = M.liveBookmarks().sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
  const byScore = h('div');
  content.replaceChildren(h('p', { class: 'muted small' }, 'Bookmarks mark a page or a range of pages (a movement, an étude, an excerpt). They behave like their own scores: add them to setlists, show them in folders, pin them. Make one in any score with the bookmark button or by pressing B.'),
    all.length ? bookmarkList(all) : empty('bookmark', 'No bookmarks yet', 'The bookmark button in the reader adds one.'), byScore);
}

// ---------- Flags ----------
function renderFlags(content, top) {
  topbar(top, { title: 'Flagged Pages' });
  const rows = [];
  for (const s of M.liveScores()) for (const f of s.flags || []) {
    const idx = (s.pages || []).findIndex(p => p.uid === (f.uid || f));
    if (idx >= 0) rows.push({ s, idx, note: f.note || '' });
  }
  content.replaceChildren(rows.length ? h('div', { class: 'list' }, rows.map(({ s, idx, note }) => h('div', { class: 'lrow', onclick: () => openScore(s.id, { page: idx }) },
    h('span', { style: { color: '#e5484d' } }, icon('flag', 20)),
    h('div', { class: 'grow' }, h('div', { class: 'ttl' }, `${s.title} — page ${idx + 1 + (s.pageOffset || 0)}`), h('div', { class: 'sub' }, note || 'Come back to this page'))))) :
    empty('flag', 'No flagged pages', 'Flag a tricky page from the viewer (F key or flag button) to practice it later.'));
}

// ---------- Categories ----------
function renderCategory(content, top, r) {
  const title = M.CATEGORY_FIELDS[r.field] || r.field;
  topbar(top, { title });
  const vals = M.categoryValues(r.field);
  content.replaceChildren(vals.length ? h('div', { class: 'list' }, vals.map(([v, n]) => {
    const el = h('div', { class: 'lrow', onclick: () => go({ name: 'cat', field: r.field, value: v }) },
      r.field === 'labels' ? h('span', { class: 'dot', style: { background: LABEL_COLORS[v] || hashColor(v) } }) : icon(r.field === 'composers' ? 'music' : 'tag', 20),
      h('div', { class: 'grow ttl' }, v), h('span', { class: 'muted' }, n));
    const m = () => menu(el, [
      { label: 'Pin as Hub', icon: 'pin', fn: () => pin({ type: 'category', field: r.field, ref: v, title: v }) },
      { label: 'Rename Everywhere', icon: 'text', fn: async () => { const t = await promptDlg('Rename', { value: v }); if (t && t !== v) for (const s of M.scoresWith(r.field, v)) { if (Array.isArray(s[r.field])) s[r.field] = s[r.field].map(x => x === v ? t : x); else s[r.field] = t; await saveScore(s); } } },
      { label: 'Make Folder From This', icon: 'folder', hint: 'aliases', fn: async () => { const base = await promptDlg('Create folder of aliases', { value: `By ${title.replace(/s$/, '')}/${v}` }); if (base) { for (const s of M.scoresWith(r.field, v)) { s.aliases = [...new Set([...(s.aliases || []), cleanPath(base)])]; await saveScore(s); } toast('Folder created — scores stay in their original folders too'); } } },
    ]);
    el.addEventListener('contextmenu', e => { e.preventDefault(); m(); }); longPress(el, m);
    return el;
  })) : empty('tag', `No ${title.toLowerCase()} yet`, 'Add them in each score’s info panel.'));
}
function renderCatScores(content, top, r) {
  topbar(top, { title: r.value, actions: [btn('Pin', () => pin({ type: 'category', field: r.field, ref: r.value, title: r.value }), { icon: 'pin', class: 'sm' })] });
  const list = M.scoresWith(r.field, r.value);
  content.replaceChildren(h('div', { class: 'toolbar2' }, h('span', { class: 'muted small grow' }, `${M.CATEGORY_FIELDS[r.field] || r.field}: ${count(list.length, 'score')}`), collectionControls()), collection(list, { showPath: true }));
}

// ---------- Trash ----------
function renderTrash(content, top) {
  const items = M.trashedScores();
  topbar(top, { title: 'Recently Deleted', actions: [items.length ? btn('Empty', async () => { if (await confirmDlg(`Permanently delete ${count(items.length, 'score')}? This cannot be undone.`, { ok: 'Delete Forever', danger: true })) { for (const s of items) await purgeScore(s); } }, { class: 'sm danger' }) : null] });
  content.replaceChildren(h('p', { class: 'muted small' }, 'Deleted scores stay here for 30 days.'),
    items.length ? h('div', { class: 'list' }, items.map(s => h('div', { class: 'lrow' },
      s.thumb ? h('img', { class: 'mini', src: s.thumb }) : h('div', { class: 'mini' }),
      h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, `Deleted ${fmtAgo(s.deletedAt)} · from ${s.path || 'Files'}`)),
      btn('Restore', async () => { s.deletedAt = 0; await saveScore(s); toast('Restored'); }, { class: 'sm' }),
      btn('Delete', async () => { if (await confirmDlg(`Permanently delete “${s.title}”?`, { ok: 'Delete Forever', danger: true })) await purgeScore(s); }, { class: 'sm danger' })))) : empty('trash', 'Nothing here', ''));
  // auto-purge after 30 days
  for (const s of items) if (Date.now() - s.deletedAt > 30 * 864e5) purgeScore(s);
}
export async function purgeScore(s) {
  state.scores.delete(s.id);
  await db.del('scores', s.id);
  const stillUsed = [...state.scores.values()].some(o => o.fileId === s.fileId);
  if (!stillUsed && s.fileId) await db.del('files', s.fileId);
  for (const a of s.audio || []) if (a.fileId) await db.del('files', a.fileId);
  for (const sp of s.spots || []) for (const t of sp.takes || []) if (t.fileId) await db.del('files', t.fileId);
  if (s.source?.fileId) await db.del('files', s.source.fileId);
  const anns = await db.byIndex('annotations', 'scoreId', s.id); await db.delMany('annotations', anns.map(a => a.key));
  for (const b of [...state.bookmarks.values()]) if (b.scoreId === s.id) { state.bookmarks.delete(b.id); await db.del('bookmarks', b.id); }
  notify('scores');
}
export async function deleteScores(ids) {
  if (!ids.length) return;
  const hubOwned = ids.filter(id => state.scores.get(id)?.hub);
  if (!(await confirmDlg(`Move ${ids.length} score${ids.length > 1 ? 's' : ''} to Recently Deleted?` + (hubOwned.length ? ` (${hubOwned.length} come from a shared hub and will come back on next sync unless you leave the hub.)` : ''), { ok: 'Delete', danger: true }))) return;
  for (const id of ids) { const s = state.scores.get(id); if (s) { s.deletedAt = Date.now(); await saveScore(s); } }
  clearSelection();
  toast(`${ids.length} moved to Recently Deleted`, 4000, { label: 'Undo', fn: async () => { for (const id of ids) { const s = state.scores.get(id); s.deletedAt = 0; await saveScore(s); } } });
}

// ---------- Operations ----------
export async function cloneScore(s) {
  const c = structuredClone(s);
  c.id = uid('s_'); c.title = s.title + ' (copy)'; c.addedAt = Date.now(); c.hub = null; c.playCount = 0;
  await saveScore(c);
  const anns = await db.byIndex('annotations', 'scoreId', s.id);
  await db.putMany('annotations', anns.map(a => ({ ...a, key: `${c.id}:${a.uid}`, scoreId: c.id })));
  toast('Cloned (shares the same PDF, no extra storage)');
}
export function moveScores(ids) {
  pickFolder(`Move ${ids.length} score${ids.length > 1 ? 's' : ''} to…`, async f => {
    for (const id of ids) { const s = state.scores.get(id); s.path = f; await saveScore(s); }
    clearSelection(); toast(`Moved to ${f || 'Files'}`);
  });
}
export function aliasScores(ids) {
  pickFolder('Also show in folder…', async f => {
    for (const id of ids) { const s = state.scores.get(id); if (cleanPath(s.path) !== f) { s.aliases = [...new Set([...(s.aliases || []), f])]; await saveScore(s); } }
    clearSelection(); toast(`Now also in ${f || 'Files'} (one file, many places)`);
  }, { note: 'An alias shows the same score in another folder without copying it — e.g. keep Kreutzer No. 2 in “Violin/Etudes” and also “Violin/By Composer/Kreutzer”. Annotations are shared.' });
}
export function addScoresToSetlist(ids) {
  pickSetlist(async sl => { await M.addToSetlist(sl, ids.map(id => ({ type: 'score', id }))); clearSelection(); toast(`Added to ${sl.title}`); }, ids.map(id => ({ type: 'score', id })));
}

export function pickFolder(title, onPick, { note = '', start = '' } = {}) {
  let cur = cleanPath(start || currentFolder());
  const body = h('div', { class: 'dlg' });
  const s = sheet(title, body, { size: 'small' });
  const draw = () => {
    const subs = M.childFolders(cur);
    body.replaceChildren(
      note ? h('p', { class: 'small muted' }, note) : null,
      h('div', { class: 'row gap' }, cur ? btn('Up', () => { cur = parentPath(cur); draw(); }, { icon: 'back', class: 'sm' }) : null, h('b', { class: 'grow ellipsis' }, cur || 'Files')),
      h('div', { class: 'list' }, subs.length ? subs.map(f => h('div', { class: 'lrow', onclick: () => { cur = f; draw(); } }, icon('folder', 20), h('div', { class: 'grow' }, baseName(f)), icon('fwd', 16))) : h('div', { class: 'lrow muted' }, 'No subfolders')),
      h('div', { class: 'row gap' },
        btn('New Folder', async () => { const n = await promptDlg('New folder in ' + (cur || 'Files')); if (n) { cur = joinPath(cur, n); await M.createFolder(cur); draw(); } }, { icon: 'plus' }),
        h('span', { class: 'grow' }),
        btn(`Choose “${baseName(cur) || 'Files'}”`, async () => { s.close(); await onPick(cur); }, { class: 'primary' })));
  };
  draw();
}
export function pickSetlist(onPick, newItems = []) {
  const lists = Array.from(state.setlists.values()).filter(x => !x.smart).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const s = sheet('Add to Setlist', h('div', { class: 'dlg' },
    btn('New Setlist…', async () => { s.close(); const sl = await createSetlistFlow(newItems); if (sl) toast('Created ' + sl.title); }, { icon: 'plus' }),
    lists.length ? h('div', { class: 'list' }, lists.map(sl => h('div', { class: 'lrow', onclick: async () => { s.close(); await onPick(sl); } }, icon('setlist', 20), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, sl.title), h('div', { class: 'sub' }, (sl.items || []).length + ' items' + (sl.folder ? ' · ' + sl.folder : '')))))) : null), { size: 'small' });
}
function pickScores(onPick) {
  const chosen = new Set();
  const list = h('div', { class: 'list' });
  const q = h('input', { type: 'search', placeholder: 'Filter…' });
  const draw = () => list.replaceChildren(...M.sortScores(M.liveScores().filter(s => M.scoreMatches(s, q.value)), 'title').slice(0, 300).map(s => {
    const r = h('div', { class: 'lrow' + (chosen.has(s.id) ? ' selected' : ''), onclick: () => { chosen.has(s.id) ? chosen.delete(s.id) : chosen.add(s.id); r.classList.toggle('selected'); } },
      s.thumb ? h('img', { class: 'mini', src: s.thumb }) : h('div', { class: 'mini' }), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, s.path || '')));
    return r;
  }));
  q.addEventListener('input', debounce(draw, 100)); draw();
  const s = sheet('Choose Scores', h('div', { class: 'dlg' }, q, list), { right: btn('Add', async () => { s.close(); await onPick([...chosen]); }, { class: 'primary-text' }) });
}
function pickBookmarks(onPick) {
  const s = sheet('Choose Bookmark', h('div', { class: 'list' }, M.liveBookmarks().map(b => h('div', { class: 'lrow', onclick: async () => { s.close(); await onPick([b.id]); } }, icon('bookmark', 18), h('div', { class: 'grow' }, b.title, h('div', { class: 'sub' }, state.scores.get(b.scoreId)?.title))))), { size: 'small' });
}

// ---------- Metadata editor ----------
const KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'C♯', 'F', 'B♭', 'E♭', 'A♭', 'D♭', 'G♭', 'C♭'].flatMap(k => [k + ' major']).concat(['A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'D', 'G', 'C', 'F', 'B♭', 'E♭'].map(k => k + ' minor'));
export const STATUSES = ['', 'Wishlist', 'Learning', 'Polishing', 'Performance-ready', 'Performed', 'Retired'];

function tagInput(values, suggestions, placeholder) {
  const wrap = h('div', { class: 'col gap' });
  const chips = h('div', { class: 'chips' });
  const input = h('input', { type: 'text', placeholder, autocapitalize: 'words' });
  const sugg = h('div', { class: 'chips' });
  const draw = () => {
    chips.replaceChildren(...values.map((v, i) => h('span', { class: 'chip on' }, v, h('span', { class: 'x', onclick: () => { values.splice(i, 1); draw(); } }, '✕'))));
    const q = norm(input.value);
    sugg.replaceChildren(...suggestions.filter(s => !values.includes(s) && (!q || norm(s).includes(q))).slice(0, 10).map(s => h('button', { class: 'chip', type: 'button', onclick: () => { values.push(s); input.value = ''; draw(); } }, '+ ' + s)));
  };
  const commit = () => { const v = input.value.replace(/,$/, '').trim(); if (v && !values.includes(v)) values.push(v); input.value = ''; draw(); };
  input.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); } });
  input.addEventListener('blur', () => { if (input.value.trim()) commit(); });
  input.addEventListener('input', draw);
  draw();
  wrap.append(chips, input, sugg);
  return wrap;
}

// Look the piece up on IMSLP's own site (IMSLP doesn't let web apps read its catalog directly).
function imslpLookup(d) {
  safeOpen('https://imslp.org/index.php?title=Special:Search&search=' + encodeURIComponent([d.title, (d.composers || [])[0]].filter(Boolean).join(' ')));
}

// keep "related" links symmetric: if A lists B, B lists A (and removals propagate)
async function syncRelated(s, before) {
  const now = new Set(s.related || []);
  for (const id of new Set([...before, ...now])) {
    const o = state.scores.get(id); if (!o) continue;
    const has = (o.related || []).includes(s.id);
    if (now.has(id) && !has) { o.related = [...(o.related || []), s.id]; await saveScore(o); }
    if (!now.has(id) && has) { o.related = o.related.filter(x => x !== s.id); await saveScore(o); }
  }
}
// simple searchable score picker
export function pickScore(title, onPick) {
  const q = h('input', { type: 'search', placeholder: 'Search scores…' });
  const list = h('div', { class: 'list', style: { marginTop: '10px', maxHeight: '55vh', overflow: 'auto' } });
  const draw = () => {
    const res = (q.value.trim() ? M.search(q.value).scores : M.sortScores(M.liveScores(), 'title')).slice(0, 60);
    list.replaceChildren(...res.map(s => h('div', { class: 'lrow', onclick: () => { sh.close(); onPick(s.id); } }, s.thumb ? h('img', { class: 'mini', src: s.thumb }) : icon('music', 18), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, [s.composers.join(', '), s.path].filter(Boolean).join(' · '))))));
  };
  q.addEventListener('input', debounce(draw, 120)); draw();
  const sh = sheet(title, h('div', {}, q, list), { size: 'small' });
  setTimeout(() => q.focus(), 50);
}

// Notes save straight away (they don't wait for Save), and the draft shares them so Save can't undo a note.
function notesFor(s, d) {
  const box = h('div');
  import('./notes.js').then(N => { s.noteLog = s.noteLog || []; d.noteLog = s.noteLog;
    const live = { get noteLog() { return s.noteLog; }, set noteLog(v) { s.noteLog = d.noteLog = v; }, get notes() { return s.notes || ''; }, set notes(v) { s.notes = d.notes = v; } };
    box.append(N.notesBox(live, () => saveScore(s), { placeholder: 'e.g. Breathe after bar 12; the conductor takes the coda slower' })); });
  return box;
}
export function setlistInfo(sl) {
  const date = h('input', { type: 'text', value: sl.date || '', placeholder: 'e.g. Sat 14 Dec, St John\'s Hall' });
  date.addEventListener('change', async () => { sl.date = date.value.trim(); await saveSetlist(sl); });
  const box = h('div');
  import('./notes.js').then(N => box.append(N.notesBox(sl, () => saveSetlist(sl), { placeholder: 'e.g. Tune before the Bach; encore only if time allows' })));
  sheet(sl.title, h('div', { class: 'form' }, h('label', { class: 'field full' }, 'Date, venue or other details', date), h('label', { class: 'field full' }, 'Notes', box)), { size: 'medium' });
}
export function editScore(s, draft = null) {
  const d = draft || structuredClone(s);
  const practiceLine = h('div', { style: { fontWeight: 600, color: 'var(--text)' } });
  db.all('sessions').then(all => { const mine = all.filter(x => x.scoreId === s.id); if (!mine.length) return; const tot = mine.reduce((a, x) => a + x.seconds, 0); practiceLine.textContent = `Practiced ${fmtDur(tot)} over ${new Set(mine.map(x => x.day)).size} days · last ${fmtAgo(Math.max(...mine.map(x => x.start)))}` + ((s.spots || []).length ? ` · ${s.spots.filter(x => !x.mastered).length} open practice spots` : ''); });
  const f = (label, el, full) => h('label', { class: 'field' + (full ? ' full' : '') }, label, el);
  const inp = (k, type = 'text', extra = {}) => { const e = h('input', { type, value: d[k] ?? '', ...extra }); e.addEventListener('input', () => d[k] = type === 'number' ? +e.value : e.value); return e; };
  const starSel = (k, max, sym) => { const w = h('div', { class: 'row gap' }); const draw = () => w.replaceChildren(...Array.from({ length: max }, (_, i) => h('button', { type: 'button', class: 'btn sm ' + (i < d[k] ? 'on' : ''), onclick: () => { d[k] = d[k] === i + 1 ? 0 : i + 1; draw(); } }, sym))); draw(); return w; };
  const durIn = h('input', { type: 'text', value: d.duration ? fmtDur(d.duration) : '', placeholder: 'm:ss' });
  durIn.addEventListener('input', () => { const p = durIn.value.split(':').map(Number); d.duration = p.length === 2 ? p[0] * 60 + p[1] : p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : (+p[0] || 0) * 60; });
  const pathBtn = btn(d.path || 'Files', () => pickFolder('Folder', f => { d.path = f; pathBtn.lastChild.textContent = f || 'Files'; }), { class: 'sm' });
  const aliasBox = h('div', { class: 'chips' });
  const drawAliases = () => aliasBox.replaceChildren(...(d.aliases || []).map((a, i) => h('span', { class: 'chip' }, a, h('span', { class: 'x', onclick: () => { d.aliases.splice(i, 1); drawAliases(); } }, '✕'))),
    h('button', { class: 'chip', type: 'button', onclick: () => pickFolder('Also show in…', f => { d.aliases = [...new Set([...(d.aliases || []), f])]; drawAliases(); }) }, '+ Also show in folder'));
  drawAliases();
  d.related = [...(d.related || [])];
  const relatedBox = h('div', { class: 'chips' });
  const drawRelated = () => relatedBox.replaceChildren(
    ...d.related.map((id, i) => { const r = state.scores.get(id); return r ? h('span', { class: 'chip' }, '⇄ ' + r.title, h('span', { class: 'x', onclick: () => { d.related.splice(i, 1); drawRelated(); } }, '✕')) : null; }),
    h('button', { class: 'chip', type: 'button', onclick: () => pickScore('Link a related score', id => { if (id !== s.id && !d.related.includes(id)) { d.related.push(id); drawRelated(); } }) }, '+ Link score'));
  drawRelated();
  const keySel = h('input', { type: 'text', value: d.key, list: 'keylist', placeholder: 'e.g. D minor' });
  keySel.addEventListener('input', () => d.key = keySel.value);
  const statusSel = h('select', { onchange: e => d.status = e.target.value }, STATUSES.map(x => h('option', { value: x, selected: d.status === x }, x || '—')));
  const labelBox = h('div', { class: 'chips' });
  const drawLabels = () => labelBox.replaceChildren(...Object.entries(LABEL_COLORS).map(([n, c]) => h('button', { type: 'button', class: 'chip' + (d.labels.includes(n) ? ' on' : ''), style: d.labels.includes(n) ? { background: c, borderColor: c } : {}, onclick: () => { d.labels = d.labels.includes(n) ? d.labels.filter(x => x !== n) : [...d.labels, n]; drawLabels(); } }, h('span', { class: 'dot', style: { background: c } }), n)));
  drawLabels();
  const body = h('div', { class: 'live-edit' },
    h('div', { class: 'row gap', style: { marginBottom: '14px', alignItems: 'flex-start' } },
      s.thumb ? h('img', { src: s.thumb, style: { width: '84px', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,.3)' } }) : null,
      h('div', { class: 'grow small muted' }, practiceLine, `${s.pageCount} pages · ${fmtBytes(s.size)} · added ${fmtAgo(s.addedAt)}` + (s.openedAt ? ` · played ${fmtAgo(s.openedAt)} (${s.playCount || 0}×)` : '') + sourceNote(s) + (s.hub ? ' · synced from a shared hub' : ''),
        h('div', { class: 'row gap wrap', style: { marginTop: '8px' } },
          btn('Open', () => { sh.close(); openScore(s.id); }, { class: 'sm', icon: 'book' }),
          btn('Pages', () => { sh.close(); import('./pages.js').then(m => m.pageManager(s)); }, { class: 'sm', icon: 'pages' }),
          btn('Audio', () => { sh.close(); import('./tools.js').then(m => m.openTool('audio', { score: s })); }, { class: 'sm', icon: 'music' }),
          (n => btn(n ? `Journal (${n})` : 'Journal', () => { sh.close(); go({ name: 'journal', scoreId: s.id }); }, { class: 'sm', icon: 'book' }))([...state.journal.values()].filter(j => (j.scores || []).includes(s.id)).length),
          btn('Look up on IMSLP', () => imslpLookup(d), { class: 'sm', icon: 'globe' })))),
    h('div', { class: 'form' },
      f('Title', inp('title'), true),
      f('Composers', tagInput(d.composers, M.categoryValues('composers').map(x => x[0]), 'Add composer…'), true),
      f('Folder', h('div', { class: 'col gap' }, pathBtn, aliasBox), true),
      f('Genres', tagInput(d.genres, M.categoryValues('genres').map(x => x[0]), 'Add genre…')),
      f('Tags', tagInput(d.tags, M.categoryValues('tags').map(x => x[0]), 'Add tag…')),
      f('Labels', labelBox, true),
      f('Rating', starSel('rating', 5, '★')),
      f('Difficulty', starSel('difficulty', 3, '◆')),
      f('Key', keySel), f('Status', statusSel),
      f('Tempo (BPM)', inp('bpm', 'number', { min: 0, max: 400 })), f('Time signature', inp('timeSig')),
      f('Duration', durIn), f('Reference / catalog #', inp('reference')),
      f('Printed page number of first page', h('input', { type: 'number', value: (d.pageOffset || 0) + 1, oninput: e => d.pageOffset = (+e.target.value || 1) - 1 })),
      f('Related scores (parts, full score, reduction…)', relatedBox, true),
      f('Notes', notesFor(s, d), true)),
    h('datalist', { id: 'keylist' }, KEYS.map(k => h('option', { value: k }))));
  const sh = sheet('Score Info', body, {
    left: btn('Cancel', () => { sh.close(); }, { class: 'ghost' }),
    right: btn('Save', async () => { const before = new Set(s.related || []); Object.assign(s, d); s.path = cleanPath(s.path); if (s.path) await M.createFolder(s.path); await saveScore(s); await syncRelated(s, before); sh.close(); toast('Saved'); }, { class: 'primary-text' }),
  });
}

function batchEdit(ids) {
  const add = { composers: [], genres: [], tags: [], labels: [] };
  const set = {};
  const sh = sheet(`Edit ${ids.length} Scores`, h('div', { class: 'dlg live-edit' },
    h('p', { class: 'small muted' }, 'Values here are ADDED to each selected score. Set a field to replace it everywhere.'),
    h('label', { class: 'field' }, 'Add composers', tagInput(add.composers, M.categoryValues('composers').map(x => x[0]), 'Composer…')),
    h('label', { class: 'field' }, 'Add genres', tagInput(add.genres, M.categoryValues('genres').map(x => x[0]), 'Genre…')),
    h('label', { class: 'field' }, 'Add tags', tagInput(add.tags, M.categoryValues('tags').map(x => x[0]), 'Tag…')),
    h('label', { class: 'field' }, 'Add labels', tagInput(add.labels, Object.keys(LABEL_COLORS), 'Label…')),
    h('label', { class: 'field' }, 'Set status', h('select', { onchange: e => set.status = e.target.value }, h('option', { value: '' }, '(unchanged)'), STATUSES.filter(Boolean).map(x => h('option', { value: x }, x)))),
    h('label', { class: 'field' }, 'Set key', h('input', { type: 'text', list: 'keylist', oninput: e => set.key = e.target.value })),
    h('datalist', { id: 'keylist' }, KEYS.map(k => h('option', { value: k })))),
    { right: btn('Apply', async () => {
      for (const id of ids) {
        const s = state.scores.get(id);
        for (const k of Object.keys(add)) s[k] = [...new Set([...(s[k] || []), ...add[k]])];
        for (const [k, v] of Object.entries(set)) if (v) s[k] = v;
        await saveScore(s);
      }
      sh.close(); clearSelection(); toast('Updated ' + ids.length + ' scores');
    }, { class: 'primary-text' }) });
}

// ---------- Import ----------
// opts.onImported(scores): called with what was added (the reader uses it to open the new score).
// opts.beforeLeave(): called before an option that moves to another screen (the reader closes itself).
export function importSheet(dest = '', opts = {}) {
  dest = cleanPath(dest);
  const done = sc => { if (opts.onImported && sc && sc.length) opts.onImported(sc); };
  const destBtn = btn(dest || 'Files', () => pickFolder('Import into', f => { dest = f; destBtn.lastChild.textContent = f || 'Files'; }), { class: 'sm' });
  const combine = h('input', { type: 'checkbox' });
  const enhance = h('input', { type: 'checkbox' });
  const go_ = async (files) => { if (!files.length) return; s.close(); done((await importItems(itemsFromFileList(files), dest, { combineImages: combine.checked, enhance: enhance.checked }))?.scores); };
  const opt = (ic, title, sub, fn) => h('div', { class: 'gi click', onclick: fn }, icon(ic, 24), h('div', { class: 'grow' }, h('b', {}, title), h('div', { class: 'small muted' }, sub)), icon('fwd', 16));
  const s = sheet('Import Music', h('div', {},
    h('div', { class: 'row gap', style: { marginBottom: '12px' } }, h('span', { class: 'muted' }, 'Import into'), destBtn),
    h('div', { class: 'group' },
      opt('pages', 'Files', 'PDFs, images, text/ChordPro, zip, forScore (.4sb .4sc .4ss), backups — from iCloud, Google Drive, Dropbox, USB via the Files picker', async () => go_(await pickFiles({ accept: ACCEPT_ALL }))),
      opt('folder', 'A Whole Folder', 'Keeps every subfolder as a folder path in your library', async () => go_(await pickFiles({ directory: true }))),
      opt('zip', 'Compressed Folder (.zip)', 'iPad tip: in Files, long-press a folder › Compress, then pick the .zip here. Folder structure is preserved.', async () => go_(await pickFiles({ accept: '.zip,application/zip' }))),
      opt('camera', 'Scan With Camera', 'Photograph pages; they become one PDF', () => { s.close(); import('./pages.js').then(m => m.scanFlow(dest)); }),
      opt('drive', 'Google Drive', 'Browse your Drive and import files or entire folder trees', () => { s.close(); opts.beforeLeave?.(); go({ name: 'drive' }); }),
      opt('globe', 'Find Music', 'Search OpenScore, Mutopia, IMSLP and CPDL', () => { s.close(); opts.beforeLeave?.(); go({ name: 'imslp' }); }),
      opt('link', 'From a Link', 'Paste a direct PDF link', async () => { const u = await promptDlg('PDF link', { placeholder: 'https://…/score.pdf' }); if (u) { s.close(); try { const r = await (await import('./importer.js')).importFromUrl(u, dest); toast('Imported ' + r.score.title); done([r.score]); } catch (e) { toast(e.message, 6000); } } }),
      opt('zap', 'Switch from forScore', 'Bring your library, metadata and setlists over', () => { s.close(); opts.beforeLeave?.(); go({ name: 'import', tab: 'forscore' }); }),
      opt('pages', 'Blank Manuscript', 'Staff paper, piano staves, guitar tab, lined, grid', () => { s.close(); import('./pages.js').then(m => m.templateFlow(dest)); })),
    h('div', { class: 'group-title' }, 'Options'),
    h('div', { class: 'group' },
      h('label', { class: 'gi' }, combine, h('div', { class: 'grow' }, 'Combine images in each folder into one score')),
      h('label', { class: 'gi' }, enhance, h('div', { class: 'grow' }, 'Clean up photos (whiten paper, sharpen ink)'))),
    h('p', { class: 'small muted' }, 'You can also drag files or folders from the Files app (Split View) straight onto Standlight, onto a folder in the sidebar, or onto a folder tile.')));
}

function renderImport(content, top, r) {
  topbar(top, { title: 'Import' });
  const fs = h('div', { class: 'group' },
    h('div', { class: 'gi' }, h('div', {}, h('b', {}, 'Moving from forScore takes about two minutes.'),
      h('ol', { class: 'small', style: { paddingLeft: '18px', margin: '8px 0' } },
        h('li', {}, 'In forScore open Tools (☰) › Backup, then tap “Archive” (creates a .4sb that contains every PDF plus your metadata). Save it to Files / iCloud / USB.'),
        h('li', {}, 'Optionally, in the same Backup panel tap the scrolled-page icon › Export CSV to get all your titles, composers, genres, tags, ratings.'),
        h('li', {}, 'Optionally share each setlist as a .4ss file.'),
        h('li', {}, 'Come back here and import those files (pick several at once). Standlight unpacks the PDFs, applies metadata, rebuilds setlists, and puts everything under a “forScore” folder you can reorganize.')),
      h('p', { class: 'small muted' }, 'Annotations drawn in forScore are stored in forScore’s private format. To keep them, in forScore select scores › Share › “Flatten annotations” (PDF), then import those PDFs. Standlight also reads the title/composer embedded in PDFs.'))),
    h('div', { class: 'gi' }, btn('Choose forScore files…', async () => { const files = await pickFiles({ accept: '.4sb,.4sc,.4ss,.csv,.tsv,.pdf,.zip' }); if (files.length) importItems(itemsFromFileList(files), 'forScore'); }, { class: 'primary', icon: 'zap' })));
  content.replaceChildren(
    h('div', { class: 'section-h' }, 'Switch from forScore'), fs,
    h('div', { class: 'section-h' }, 'Everything else'),
    h('div', { class: 'row gap wrap' }, btn('Open Import Options', () => importSheet(''), { icon: 'import', class: 'primary' }), btn('Google Drive', () => go({ name: 'drive' }), { icon: 'drive' }), btn('Restore a Standlight Backup', () => go({ name: 'backup' }), { icon: 'cloud' })),
    h('div', { class: 'section-h' }, 'Folder structure'),
    h('p', { class: 'small muted' }, 'Standlight keeps real folder paths like Violin › Etudes › Kreutzer. When you import a folder or a .zip, every subfolder becomes a folder in your library. A score can live in one folder and also appear in others (aliases), so “Violin/Etudes/Kreutzer No. 2” can also show under “Violin/By Composer/Kreutzer” or “Violin/By Edition/Galamian” without a copy. Any folder can be played straight through like a setlist, linked live into a setlist, pinned as a hub, or shared as a hub with your group.'));
}

function empty(ic, title, text, action) {
  return h('div', { class: 'empty' }, icon(ic, 56), h('h3', {}, title), h('p', {}, text), action || null);
}
