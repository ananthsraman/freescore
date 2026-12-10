// Finding music: web search shortcuts for music sites, direct PDF import from links, reference video player.
import { state, setSetting } from './db.js';
import { h, icon, btn, toast, sheet, promptDlg, debounce, pickFiles, cleanPath, joinPath, safeOpen } from './util.js';
import { importItems, importFromUrl, itemsFromFileList } from './importer.js';

// ---------- Web page: music search hub ----------
const SITES = [
  ['Find Music (in-app)', null, 'search'],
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
    h('p', { class: 'small muted' }, 'Sites open in an in-app Safari sheet; your music stays right where you left it. Downloaded PDFs land in Files › Downloads — import them with Import › Files. Many sites block direct downloads from other apps, which is why Standlight hands them to Safari.'),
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
