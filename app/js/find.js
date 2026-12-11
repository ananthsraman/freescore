// Find music: one search across free libraries.
// Only libraries that let a web app read their catalog are searched in the app (OpenScore, Mutopia's
// GitHub catalog). IMSLP and CPDL block that, so they open their own site search. One-tap import only
// for clearly Public Domain / CC0 files we can download from the library's own host; everything else opens the site.
import { state, setSetting, saveScore } from './db.js';
import { h, icon, btn, toast, joinPath, safeOpen, pickFiles } from './util.js';

export const SOURCES = [
  ['all', 'All libraries'], ['imslp', 'IMSLP'], ['mutopia', 'Mutopia'], ['cpdl', 'CPDL'], ['openscore', 'OpenScore (MusicXML)'],
];
const RAW = 'https://raw.githubusercontent.com/';
const OPENSCORE = [
  { set: 'OpenScore Lieder', repo: 'OpenScore/Lieder', catalogue: RAW + 'OpenScore/Lieder/main/data/corpus_conversion.json' },
  { set: 'OpenScore String Quartets', repo: 'OpenScore/StringQuartets', catalogue: RAW + 'OpenScore/StringQuartets/main/data/scores.tsv' },
];
const MUTOPIA_TREE = 'https://api.github.com/repos/MutopiaProject/MutopiaProject/git/trees/master?recursive=1';
const MAX_DOWNLOAD = 20 * 1024 * 1024;

// Downloads only from the libraries' own hosts/repositories.
const ALLOWED = [
  u => u.host === 'raw.githubusercontent.com' && /^\/(OpenScore|MutopiaProject)\//.test(u.pathname),
  u => u.host === 'api.github.com' && u.pathname.startsWith('/repos/MutopiaProject/'),
];
export function allowedUrl(url) {
  let u; try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && !u.username && !u.password && ALLOWED.some(f => f(u));
}
export const net = { fetch: (...a) => fetch(...a) }; // tests swap this for mocked responses
async function get(url) {
  if (!allowedUrl(url)) throw new Error('Blocked a download from outside the music libraries');
  const r = await net.fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? 'The library is busy right now. Try again later or open its website.' : 'HTTP ' + r.status);
  return r;
}

// Imported metadata is untrusted text: plain, short, no control or direction-override characters.
export function clean(v, max = 120) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = q => fold(q).split(/[^a-z0-9]+/).filter(Boolean);
const matches = (ws, hay) => { const f = fold(hay); return ws.every(w => f.includes(w)); };
const safeSeg = s => typeof s === 'string' && s && s !== '.' && s !== '..' && !/[\\\u0000-\u001f]/.test(s);
const encPath = p => p.split('/').map(encodeURIComponent).join('/');
// "Schubert,_Franz" → "Franz Schubert"
export function personName(s) {
  const [last, first] = clean(s, 80).split(',').map(x => x.trim());
  return first ? `${first} ${last}` : last;
}

export const LICENCES = { pd: 'Public Domain', cc0: 'CC0' };
export const importable = r => !!r.importUrl && (r.licence === 'pd' || r.licence === 'cc0');

// ---------- OpenScore (CC0, MusicXML on GitHub) ----------
let osCache = null;
export function resetCaches() { osCache = null; mutCache = null; }
async function openScoreIndex() {
  if (osCache) return osCache;
  const out = [];
  const [lieder, quartets] = await Promise.all(OPENSCORE.map(c => get(c.catalogue).then(r => r.text())));
  let list = []; try { list = JSON.parse(lieder); } catch { }
  for (const e of Array.isArray(list) ? list : []) {
    const p = typeof e?.out === 'string' ? e.out.replace(/^\.\.\/scores\//, '') : '';
    const segs = p.split('/');
    if (!/\.mxl$/.test(p) || segs.length < 3 || !segs.every(safeSeg)) continue;
    const file = segs.pop(), title = segs[segs.length - 1], setName = segs.length > 2 ? segs[segs.length - 2] : '';
    out.push(osEntry(OPENSCORE[0], segs.join('/'), file, personName(segs[0]), clean(title), setName && setName !== '_' ? clean(setName) : ''));
  }
  const rows = quartets.split(/\r?\n/), head = (rows.shift() || '').split('\t');
  const ci = k => head.indexOf(k);
  for (const row of rows) {
    const c = row.split('\t'); const id = c[ci('id')], p = c[ci('path')];
    if (!/^\d{1,12}$/.test(id || '') || !p || !p.split('/').every(safeSeg)) continue;
    out.push(osEntry(OPENSCORE[1], p, `sq${id}.mxl`, personName(p.split('/')[0]), clean(c[ci('name')] || p.split('/').pop()), ''));
  }
  return (osCache = out);
}
function osEntry(src, dir, file, composer, title, set) {
  return {
    library: 'OpenScore', title, composer, file, licence: 'cc0',
    edition: [src.set, set, 'MusicXML transcription'].filter(Boolean).join(' · '),
    importUrl: `${RAW}${src.repo}/main/scores/${encPath(dir)}/${encodeURIComponent(file)}`,
    siteUrl: `https://github.com/${src.repo}/tree/main/scores/${encPath(dir)}`,
  };
}
export async function searchOpenScore(q, limit = 40) {
  const ws = words(q); if (!ws.length) return [];
  return (await openScoreIndex()).filter(r => matches(ws, `${r.composer} ${r.title} ${r.edition}`)).slice(0, limit);
}

// ---------- Mutopia (LilyPond engravings; PDFs live on mutopiaproject.org) ----------
let mutCache = null;
async function mutopiaIndex() {
  if (mutCache) return mutCache;
  const d = await (await get(MUTOPIA_TREE)).json();
  const dirs = new Map();
  for (const t of Array.isArray(d?.tree) ? d.tree : []) {
    const p = typeof t?.path === 'string' ? t.path : '';
    if (!/^ftp\/.+\.ly$/.test(p) || /-lys\//.test(p)) continue;
    const segs = p.split('/'); if (segs.length < 4 || !segs.every(safeSeg)) continue;
    const file = segs.pop(), dir = segs.join('/');
    if (!dirs.has(dir)) dirs.set(dir, []);
    dirs.get(dir).push(file);
  }
  const out = [];
  for (const [dir, files] of dirs) {
    const segs = dir.split('/'); const name = segs[segs.length - 1];
    const main = files.find(f => f === name + '.ly') || files.slice().sort()[0];
    out.push({ library: 'Mutopia', title: clean(segs.slice(2).join(' › ')), composer: mutopiaName(segs[1]), licence: '', edition: 'Mutopia · LilyPond engraving',
      lyUrl: `${RAW}MutopiaProject/MutopiaProject/master/${encPath(dir)}/${encodeURIComponent(main)}`,
      siteUrl: 'https://www.mutopiaproject.org/ftp/' + encPath(segs.slice(1).join('/')) + '/' });
  }
  return (mutCache = out);
}
// Read title, composer, license and source edition from the LilyPond \header fields (plain "quoted" values only).
// Mutopia files name the license in `license`, or in `copyright` in older files.
export function parseLyHeader(text) {
  const head = String(text).slice(0, 20000);
  const f = k => clean((head.match(new RegExp('^\\s*' + k + '\\s*=\\s*"([^"\\n]*)"', 'm')) || [])[1] || '', 200);
  const lic = f('license') || (/^(public domain|creative commons)/i.test(f('copyright')) ? f('copyright') : '');
  return { title: f('mutopiatitle') || f('title'), composer: f('composer'), instrument: f('mutopiainstrument'), source: f('source'), licenceText: lic,
    licence: /^public domain$/i.test(lic) ? 'pd' : /\bcc0\b|creative commons zero|public domain dedication/i.test(lic) ? 'cc0' : '' };
}
// Mutopia composer folders: "BachJS" → "J. S. Bach"
export function mutopiaName(code) {
  const c = clean(code, 60), m = c.match(/^(.*[a-z])([A-Z]{1,3})$/);
  return m ? `${m[2].split('').join('. ')}. ${m[1]}` : c;
}
export async function mutopiaDetails(r) {
  const t = await (await get(r.lyUrl)).text();
  const m = parseLyHeader(t.slice(0, 20000));
  Object.assign(r, { title: m.title || r.title, composer: m.composer || r.composer, licence: m.licence, licenceText: m.licenceText || 'Not stated',
    edition: ['Mutopia · LilyPond engraving', m.instrument, m.source].filter(Boolean).join(' · ').slice(0, 220) });
  return r;
}
export async function searchMutopia(q, limit = 30) {
  const ws = words(q); if (!ws.length) return [];
  return (await mutopiaIndex()).filter(r => matches(ws, `${r.composer} ${r.title} ${r.siteUrl}`)).slice(0, limit).map(r => ({ ...r }));
}

// ---------- IMSLP / CPDL: their own site search ----------
export function siteSearch(lib, q) {
  const e = encodeURIComponent(q.trim());
  return lib === 'imslp'
    ? { library: 'IMSLP', title: `Search IMSLP for “${clean(q, 80)}”`, licence: '', licenceText: 'Varies by file: check each edition on IMSLP', edition: 'Scans of printed editions, plus some new editions', siteUrl: 'https://imslp.org/index.php?title=Special:Search&search=' + e, link: true }
    : { library: 'CPDL', title: `Search CPDL for “${clean(q, 80)}”`, licence: '', licenceText: 'Mostly the CPDL license: check each edition on CPDL', edition: 'Choral editions (PDF, often MusicXML)', siteUrl: 'https://www.cpdl.org/wiki/index.php?search=' + e, link: true };
}

export async function findMusic(q, source = 'all') {
  const want = s => source === 'all' || source === s;
  const out = { results: [], errors: [] };
  const jobs = [];
  let os = [], mu = [];
  if (want('openscore')) jobs.push(searchOpenScore(q).then(r => { os = r; }, e => out.errors.push('OpenScore: ' + e.message)));
  if (want('mutopia')) jobs.push(searchMutopia(q).then(r => { mu = r; }, e => out.errors.push('Mutopia: ' + e.message)));
  await Promise.all(jobs);
  // PDF libraries first; OpenScore's MusicXML is the bonus at the end
  out.results.push(...mu);
  for (const lib of ['imslp', 'cpdl']) if (want(lib)) out.results.push(siteSearch(lib, q));
  out.results.push(...os);
  return out;
}

export async function importResult(r) {
  if (!importable(r)) throw new Error('Open this one on the library’s website');
  const res = await get(r.importUrl);
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_DOWNLOAD) throw new Error('That file is too large');
  const { importMusicXml } = await import('./musicxml.js');
  const { addNote } = await import('./notes.js');
  const out = await importMusicXml(new File([buf], r.file || 'score.mxl'), joinPath(r.library, r.composer || 'Unknown'));
  const sc = out.score;
  sc.title = r.title || sc.title;
  if (r.composer) sc.composers = [r.composer];
  addNote(sc, `From ${r.edition}. License: ${LICENCES[r.licence]}. ${r.siteUrl}`);
  await saveScore(sc);
  return sc;
}

// ---------- Screen (the existing Discover/IMSLP route) ----------
function resultRow(r) {
  const lic = h('span', { class: 'lic' }, r.licence ? LICENCES[r.licence] : (r.licenceText || 'Checking license…'));
  const sub = h('div', { class: 'sub' }, [r.composer, r.edition].filter(Boolean).join(' · '));
  const actions = h('div', { class: 'row gap' });
  const ttl = h('div', { class: 'ttl' }, r.title);
  const draw = () => {
    ttl.textContent = r.title; sub.textContent = [r.composer, r.edition].filter(Boolean).join(' · ');
    lic.textContent = 'License: ' + (r.licence ? LICENCES[r.licence] : (r.licenceText || 'Checking…'));
    actions.replaceChildren(
      importable(r) ? btn('Import', async b => {
        try { const sc = await importResult(r); toast(`Imported “${sc.title}”`); } catch (e) { toast(e.message); }
      }, { class: 'sm primary', icon: 'import' }) : null,
      btn(r.link ? 'Open' : 'Open site', () => safeOpen(r.siteUrl), { class: 'sm', icon: 'globe' }));
  };
  draw();
  if (r.lyUrl && !r.licenceText) mutopiaDetails(r).then(draw, () => { r.licenceText = 'Check on Mutopia'; draw(); });
  return h('div', { class: 'lrow find-row', 'data-library': r.library }, icon(r.link ? 'globe' : 'music', 20),
    h('div', { class: 'grow' }, ttl, h('div', { class: 'tiny muted' }, h('b', {}, r.library), ' · ', lic), sub), actions);
}

export async function renderFind(content, top, r) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Find Music', search: false });
  let source = SOURCES.some(([k]) => k === state.settings.findSource) ? state.settings.findSource : 'all';
  const input = h('input', { type: 'search', placeholder: 'Composer or title… e.g. “Schubert”, “Mozart quartet”', value: r.q || '', style: { fontSize: '17px', padding: '13px 14px' } });
  const picker = h('div', { class: 'chips find-sources' });
  const drawPicker = () => picker.replaceChildren(...SOURCES.map(([k, label]) => h('button', { class: 'chip' + (k === source ? ' on' : ''), 'data-source': k, 'aria-pressed': String(k === source), onclick: () => { source = k; setSetting('findSource', k); drawPicker(); run(); } }, label)));
  const out = h('div');
  let seq = 0;
  const run = async () => {
    const q = input.value.trim(); r.q = q; const my = ++seq;
    if (!q) { out.replaceChildren(h('p', { class: 'muted small' }, 'Search free sheet-music libraries. IMSLP, Mutopia and CPDL open on their own sites, where you check the license and download the PDF; then import it here. As a bonus, OpenScore’s CC0 MusicXML files import in one tap.')); return; }
    if (!navigator.onLine) return out.replaceChildren(h('p', { class: 'muted small find-offline' }, 'You’re offline. Searching the online libraries needs a connection; your own library works as usual.'));
    out.replaceChildren(h('div', { class: 'muted' }, 'Searching…'));
    const { results, errors } = await findMusic(q, source);
    if (my !== seq) return;
    const found = results.filter(x => !x.link);
    const pdf = results.filter(x => x.library !== 'OpenScore'), xml = results.filter(x => x.library === 'OpenScore');
    out.replaceChildren(
      ...errors.map(e => h('p', { class: 'small muted' }, '⚠︎ ' + e)),
      pdf.length ? [h('div', { class: 'section-h' }, 'Sheet music (PDF)'), h('div', { class: 'list' }, pdf.map(resultRow))] : null,
      xml.length ? [h('div', { class: 'section-h' }, `Bonus: MusicXML from OpenScore (${xml.length})`), h('p', { class: 'small muted' }, 'Free CC0 transcriptions that import in one tap and can be transposed.'), h('div', { class: 'list' }, xml.map(resultRow))] : null,
      !results.length ? h('p', { class: 'muted small' }, `Nothing found for “${q}”.`) : null);
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
  drawPicker();
  content.replaceChildren(
    h('div', { class: 'row gap', style: { marginBottom: '10px' } }, input, btn('Search', run, { class: 'primary' })),
    picker, out,
    h('div', { class: 'row gap', style: { marginTop: '16px' } }, btn('Import a downloaded file…', async () => {
      const files = await pickFiles({ multiple: true }); if (!files.length) return;
      const I = await import('./importer.js'); await I.importItems(I.itemsFromFileList(files), '');
    }, { icon: 'import' })));
  run();
}
