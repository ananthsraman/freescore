// Finding music: built-in IMSLP search & browser (works offline-friendly via the public MediaWiki API),
// web search shortcuts for music sites, direct PDF import from links, reference video player.
import { state, setSetting } from './db.js';
import { h, icon, btn, toast, sheet, promptDlg, debounce, pickFiles, cleanPath, joinPath, safeOpen } from './util.js';
import { importItems, importFromUrl, itemsFromFileList } from './importer.js';

const IMSLP = 'https://imslp.org/api.php';
let jsonpN = 0;
function jsonp(params) {
  return new Promise((resolve, reject) => {
    const cb = '__imslp' + (++jsonpN) + Date.now();
    const s = document.createElement('script');
    const t = setTimeout(() => { cleanup(); reject(new Error('IMSLP did not respond (offline?)')); }, 15000);
    const cleanup = () => { clearTimeout(t); delete window[cb]; s.remove(); };
    window[cb] = d => { cleanup(); resolve(d); };
    const q = new URLSearchParams({ ...params, format: 'json', callback: cb });
    s.src = IMSLP + '?' + q; s.onerror = () => { cleanup(); reject(new Error('Could not reach IMSLP')); };
    document.head.append(s);
  });
}
export async function imslpSearch(q, offset = 0) {
  const d = await jsonp({ action: 'query', list: 'search', srsearch: q, srwhat: 'title', srnamespace: '0', srlimit: '40', sroffset: String(offset) });
  return (d.query?.search || []).map(r => r.title).filter(t => !/^Category:/.test(t));
}
export async function imslpComposers(q) {
  const d = await jsonp({ action: 'query', list: 'search', srsearch: q, srwhat: 'title', srnamespace: '14', srlimit: '10' });
  return (d.query?.search || []).map(r => r.title.replace(/^Category:/, ''));
}
export async function imslpComposerWorks(cat, cont = '') {
  const p = { action: 'query', list: 'categorymembers', cmtitle: 'Category:' + cat, cmlimit: '200', cmnamespace: '0' };
  if (cont) p.cmcontinue = cont;
  const d = await jsonp(p);
  return { works: (d.query?.categorymembers || []).map(m => m.title), cont: d.continue?.cmcontinue || '' };
}
export function splitWorkTitle(t) {
  const m = t.match(/^(.*)\s+\(([^)]+)\)\s*$/);
  if (!m) return { title: t, composer: '' };
  const [last, first] = m[2].split(',').map(s => s.trim());
  return { title: m[1], composer: first ? `${first} ${last}` : last };
}
export async function imslpWork(title) {
  const d = await jsonp({ action: 'parse', page: title, prop: 'wikitext', redirects: '1' });
  if (!d.parse) throw new Error('Work not found');
  const text = d.parse.wikitext['*'];
  const files = [];
  let section = '';
  const lines = text.split('\n');
  let block = null;
  for (const line of lines) {
    const hm = line.match(/^=+\s*([^=]+?)\s*=+\s*$/);
    if (hm && !block) { section = hm[1].replace(/\*/g, '').trim(); continue; }
    if (/\{\{#fte:imslpfile/.test(line)) { block = { section, fields: {} }; continue; }
    if (block) {
      if (/^\}\}\s*$/.test(line)) { files.push(block); block = null; continue; }
      const fm = line.match(/^\|([^=]+)=(.*)$/);
      if (fm) block.fields[fm[1].trim()] = fm[2].trim();
    }
  }
  const out = [];
  for (const b of files) {
    const f = b.fields;
    const strip = v => (v || '').replace(/\{\{[^|}]*\|?([^}]*)\}\}/g, (a, x) => x.split('|').filter(Boolean).join(' ')).replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1').replace(/'''?/g, '').replace(/<br\s*\/?>/gi, '; ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    for (let i = 1; i <= 30; i++) {
      const name = f['File Name ' + i]; if (!name) continue;
      out.push({ name, desc: strip(f['File Description ' + i]) || name, section: b.section, editor: strip(f['Editor'] || f['Arranger'] || ''), publisher: strip(f['Publisher Information'] || ''), scanner: strip(f['Scanner'] || f['Scanner ' + i] || ''), pages: f['Page Count ' + i] || '' });
    }
  }
  const info = {};
  for (const k of ['Key', 'Year/Date of Composition', 'Instrumentation', 'Genre Categories', 'Movements/Sections', 'Opus/Catalogue Number', 'Piece Style', 'Year of First Publication']) {
    const m = text.match(new RegExp('\\|' + k.replace(/[/]/g, '\\/') + '\\s*=\\s*([^\\n]*?)(?=\\n|\\|[A-Z][^=|\\n]*=|$)'));
    if (m && m[1].trim()) info[k] = m[1].replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, '$1').replace(/\{\{[^}]*\}\}/g, '').replace(/<br\s*\/?>/g, '; ').trim();
  }
  return { title: d.parse.title, files: out, info };
}

// ---------- IMSLP page ----------
export async function renderImslp(content, top, r) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'IMSLP — Petrucci Music Library', search: false });
  const input = h('input', { type: 'search', placeholder: 'Search works or composers… e.g. “Kreutzer”, “Bach cello suite”, “Mozart Requiem”', value: r.q || '', style: { fontSize: '17px', padding: '13px 14px' } });
  const out = h('div');
  const run = async () => {
    const q = input.value.trim();
    r.q = q;
    if (!q) { out.replaceChildren(h('p', { class: 'muted small' }, 'Search IMSLP’s 230,000+ works. Choose a work, pick an edition or part, then download it in Safari and import — freeScore fills in the title and composer for you.')); return; }
    out.replaceChildren(h('div', { class: 'muted' }, 'Searching…'));
    try {
      const [works, comps] = await Promise.all([imslpSearch(q), imslpComposers(q).catch(() => [])]);
      out.replaceChildren(
        comps.length ? [h('div', { class: 'section-h' }, 'Composers'), h('div', { class: 'chips' }, comps.map(c => h('button', { class: 'chip', onclick: () => showComposer(c, out) }, '👤 ' + c)))] : null,
        h('div', { class: 'section-h' }, `Works (${works.length}${works.length === 40 ? '+' : ''})`),
        works.length ? h('div', { class: 'list' }, works.map(w => workRow(w))) : h('p', { class: 'muted' }, 'No works found. Try fewer words or the composer’s last name.'));
    } catch (e) { out.replaceChildren(h('p', { class: 'muted' }, '⚠︎ ' + e.message)); }
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
  input.addEventListener('input', debounce(run, 500));
  content.replaceChildren(h('div', { class: 'row gap', style: { marginBottom: '12px' } }, input, btn('Search', run, { class: 'primary' })), out);
  run();
}
function workRow(w) {
  const { title, composer } = splitWorkTitle(w);
  return h('div', { class: 'lrow', onclick: () => showWork(w) }, icon('music', 20), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, title), h('div', { class: 'sub' }, composer)), icon('fwd', 16));
}
async function showComposer(cat, out) {
  out.replaceChildren(h('div', { class: 'muted' }, 'Loading works by ' + cat + '…'));
  let all = [], cont = '';
  const draw = () => out.replaceChildren(h('div', { class: 'section-h' }, cat + ` (${all.length})`), h('div', { class: 'list' }, all.map(workRow)), cont ? btn('Load more', async () => { const r = await imslpComposerWorks(cat, cont); all.push(...r.works); cont = r.cont; draw(); }) : null);
  try { const r = await imslpComposerWorks(cat); all = r.works; cont = r.cont; draw(); } catch (e) { out.replaceChildren(h('p', {}, '⚠︎ ' + e.message)); }
}
async function showWork(w) {
  const { title, composer } = splitWorkTitle(w);
  const body = h('div', {}, h('div', { class: 'muted' }, 'Loading editions…'));
  const sh = sheet(title, body, { size: 'large' });
  try {
    const work = await imslpWork(w);
    const groups = new Map();
    for (const f of work.files) { const k = f.section || 'Files'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
    const meta = { title, composers: composer ? [composer] : [], key: (work.info['Key'] || '').replace(/\s+/g, ' ').slice(0, 30), source: 'IMSLP: ' + w, reference: work.info['Opus/Catalogue Number'] || '' };
    const folder = joinPath('IMSLP', composer || 'Unknown', title.replace(/\//g, '-'));
    body.replaceChildren(
      h('div', { class: 'small muted' }, composer, Object.entries(work.info).filter(([, v]) => v).map(([k, v]) => h('div', {}, h('b', {}, k + ': '), v.slice(0, 200)))),
      h('div', { class: 'banner', style: { marginTop: '12px' } }, icon('info'), h('div', { class: 'small' }, 'How it works: tap “Download” to open the file on IMSLP in Safari (accept IMSLP’s disclaimer, then share/save the PDF to Files). Then tap “Import downloaded file” — freeScore files it under IMSLP › ' + (composer || '…') + ' with the title and composer filled in.')),
      h('div', { class: 'row gap wrap', style: { margin: '10px 0' } },
        btn('Import downloaded file…', async () => { const files = await pickFiles({ accept: '.pdf,application/pdf', multiple: true }); if (!files.length) return; sh.close(); const res = await importItems(itemsFromFileList(files), folder, { silent: false }); for (const s of res.scores) { Object.assign(s, { ...meta, title: files.length > 1 ? s.title : meta.title }); await (await import('./db.js')).saveScore(s); } }, { class: 'primary', icon: 'import' }),
        btn('Open on IMSLP', () => safeOpen('https://imslp.org/wiki/' + encodeURIComponent(w.replace(/ /g, '_'))), { icon: 'globe' }),
        btn('Listen (YouTube)', () => safeOpen('https://www.youtube.com/results?search_query=' + encodeURIComponent(title + ' ' + composer)), { icon: 'play' })),
      work.files.length ? [...groups.entries()].map(([sec, files]) => [h('div', { class: 'section-h' }, sec), h('div', {}, files.map(f => h('div', { class: 'filebox' }, icon('pages', 22),
        h('div', { class: 'grow' }, h('div', { style: { fontWeight: 600 } }, f.desc), h('div', { class: 'small muted' }, [f.editor && 'Ed. ' + f.editor, f.publisher, f.pages && f.pages + ' pp'].filter(Boolean).join(' · ').slice(0, 220))),
        btn('Download', () => safeOpen('https://imslp.org/wiki/File:' + encodeURIComponent(f.name.replace(/ /g, '_'))), { class: 'sm', icon: 'export' }),
)))])
        : h('p', { class: 'muted' }, 'No downloadable files listed (it may be under copyright in some countries).'));
  } catch (e) { body.replaceChildren(h('p', {}, '⚠︎ ' + e.message)); }
}

// ---------- Web page: music search hub ----------
const SITES = [
  ['IMSLP (in-app)', null, 'globe'],
  ['IMSLP website', 'https://imslp.org/index.php?title=Special:Search&search=%s', 'globe'],
  ['MuseScore', 'https://musescore.com/sheetmusic?text=%s', 'music'],
  ['Mutopia Project', 'https://www.mutopiaproject.org/cgibin/make-table.cgi?searchingfor=%s', 'music'],
  ['CPDL (choral)', 'https://www.cpdl.org/wiki/index.php?search=%s', 'music'],
  ['Musopen', 'https://musopen.org/search/?q=%s', 'music'],
  ['Free-scores', 'https://www.free-scores.com/search.php?search=%s', 'music'],
  ['YouTube recordings', 'https://www.youtube.com/results?search_query=%s', 'play'],
  ['Spotify', 'https://open.spotify.com/search/%s', 'play'],
  ['Wikipedia (program notes)', 'https://en.wikipedia.org/w/index.php?search=%s', 'book'],
  ['Google', 'https://www.google.com/search?q=%s+sheet+music+pdf', 'search'],
];
export async function renderWeb(content, top) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Find Music on the Web', search: false });
  const q = h('input', { type: 'search', placeholder: 'What are you looking for?', style: { fontSize: '17px', padding: '13px 14px' } });
  const go = url => { if (!url) return import('./app.js').then(a => a.go({ name: 'imslp', q: q.value })); safeOpen(url.replace('%s', encodeURIComponent(q.value.trim()))); };
  const recent = JSON.parse(localStorage.getItem('fs.weblinks') || '[]');
  content.replaceChildren(
    q,
    h('div', { class: 'quick', style: { marginTop: '12px' } }, SITES.map(([name, url, ic]) => h('button', { onclick: () => go(url) }, icon(ic, 22), name))),
    h('div', { class: 'section-h' }, 'Import a PDF from a link'),
    h('div', { class: 'row gap' }, (() => { const u = h('input', { type: 'url', placeholder: 'https://…/music.pdf' }); return [u, btn('Import', async () => { if (!u.value) return; try { const r = await importFromUrl(u.value.trim()); toast('Imported ' + r.score.title); } catch (e) { toast(e.message, 6000); } }, { class: 'primary' })]; })()),
    h('p', { class: 'small muted' }, 'Sites open in an in-app Safari sheet; your music stays right where you left it. Downloaded PDFs land in Files › Downloads — import them with Import › Files. Many sites block direct downloads from other apps, which is why freeScore hands them to Safari.'),
    h('div', { class: 'section-h' }, 'Reference recordings'),
    h('p', { class: 'small muted' }, 'Open a score › tuning-fork menu › “Reference Video” to play a YouTube performance in a floating window over your music.'));
  setTimeout(() => q.focus(), 50);
}

// Floating YouTube reference player
export async function openVideo(score) {
  let url = score?.video || '';
  if (!url) { url = await promptDlg('YouTube link for a reference recording', { placeholder: 'https://youtu.be/…' }); if (!url) return; if (score) { score.video = url; (await import('./db.js')).saveScore(score); } }
  const id = (url.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/) || [])[1];
  if (!id) return toast('That does not look like a YouTube link');
  const frame = h('iframe', { src: `https://www.youtube-nocookie.com/embed/${id}?playsinline=1&rel=0`, allow: 'autoplay; encrypted-media; picture-in-picture', allowfullscreen: true, style: { width: '100%', aspectRatio: '16/9', border: 0, borderRadius: '10px' } });
  const T = await import('./tools.js');
  T.floatingPanel('video', 'Reference Recording', h('div', {}, frame, h('div', { class: 'row gap', style: { marginTop: '8px' } },
    btn('Change link', async () => { if (score) { score.video = ''; await (await import('./db.js')).saveScore(score); } T.closePanel('video'); openVideo(score); }, { class: 'sm' }))), { width: 420 });
}
