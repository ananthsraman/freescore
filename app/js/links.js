// Links (tap-to-jump for repeats, D.S., codas) and Buttons (tap actions placed on the page).
import { state, saveScore, uid } from './db.js';
import { renderEntry, pageSize, cropFor } from './pdf.js';
import { V, refreshViewer } from './viewer.js';
import { h, btn, sheet, toast, promptDlg, menu, $, clamp } from './util.js';

function pagePane(score, startIdx, label, onTap, markers) {
  let idx = startIdx;
  const cv = h('canvas', { style: { width: '100%', height: '100%', display: 'block' } });
  const stage = h('div', { style: { position: 'relative', background: '#fff', margin: '0 auto', touchAction: 'none' } }, cv);
  const lbl = h('span', { class: 'small grow center' });
  const load = async () => {
    const e = score.pages[idx];
    const sz = await pageSize(score, e);
    const maxW = Math.min((innerWidth - 90) / 2, 460), maxH = innerHeight - 300;
    const s = Math.min(maxW / sz.w, maxH / sz.h);
    stage.style.width = sz.w * s + 'px'; stage.style.height = sz.h * s + 'px';
    const r = await renderEntry(score, e, s);
    cv.width = r.width; cv.height = r.height; cv.getContext('2d').drawImage(r, 0, 0);
    lbl.textContent = `${label} · page ${idx + 1}`;
    drawMarkers();
  };
  const drawMarkers = () => {
    stage.querySelectorAll('.link-dot, .link-target').forEach(e => e.remove());
    const e = score.pages[idx], c = cropFor(score, e);
    for (const m of markers()) if (m.uid === e.uid) stage.append(h('div', { class: m.cls, style: { left: ((m.x - c.x) / c.w * 100) + '%', top: ((m.y - c.y) / c.h * 100) + '%', animation: 'none' } }, m.text || ''));
  };
  stage.addEventListener('click', ev => {
    const r = stage.getBoundingClientRect(); const e = score.pages[idx]; const c = cropFor(score, e);
    onTap({ uid: e.uid, x: c.x + (ev.clientX - r.left) / r.width * c.w, y: c.y + (ev.clientY - r.top) / r.height * c.h });
    drawMarkers();
  });
  const el = h('div', { class: 'col gap', style: { flex: 1 } },
    h('div', { class: 'row gap' }, btn('◀', () => { idx = clamp(idx - 1, 0, score.pages.length - 1); load(); }, { class: 'sm' }), lbl, btn('▶', () => { idx = clamp(idx + 1, 0, score.pages.length - 1); load(); }, { class: 'sm' })), stage);
  load();
  return { el, refresh: drawMarkers };
}

export function linksEditor() {
  const sc = V.score;
  sc.links = sc.links || [];
  let from = null, to = null;
  const markers = () => [
    ...sc.links.flatMap(L => [{ ...L.from, cls: 'link-dot', text: '↪' }, { ...L.to, cls: 'link-target' }]),
    ...(from ? [{ ...from, cls: 'link-dot', text: '•' }] : []), ...(to ? [{ ...to, cls: 'link-target' }] : []),
  ];
  const status = h('div', { class: 'small muted' });
  const upd = () => { status.textContent = !from ? '1. Tap the spot you jump FROM (e.g. the repeat sign) on the left page.' : !to ? '2. Now tap where you jump TO (e.g. the start of the repeat) on the right page.' : '3. Tap “Add Link”.'; };
  const left = pagePane(sc, V.page, 'Jump from', p => { from = p; upd(); right.refresh(); }, markers);
  const right = pagePane(sc, Math.max(0, V.page - 1), 'Land on', p => { to = p; upd(); left.refresh(); }, markers);
  const list = h('div', { class: 'list' });
  const drawList = () => list.replaceChildren(...(sc.links.length ? sc.links.map((L, i) => h('div', { class: 'lrow' },
    h('div', { class: 'grow' }, `${L.label ? L.label + ': ' : ''}page ${sc.pages.findIndex(p => p.uid === L.from.uid) + 1} → page ${sc.pages.findIndex(p => p.uid === L.to.uid) + 1}`),
    btn('Label', async () => { const t = await promptDlg('Link label (shown on the dot)', { value: L.label || '', suggestions: ['D.S.', 'D.C.', 'Coda', 'Rpt', '2nd', 'Cut'] }); if (t != null) { L.label = t.slice(0, 5); await saveScore(sc); drawList(); } }, { class: 'sm' }),
    btn('Delete', async () => { sc.links.splice(i, 1); await saveScore(sc); drawList(); left.refresh(); right.refresh(); }, { class: 'sm danger' }))) : [h('div', { class: 'lrow muted' }, 'No links yet')]));
  upd(); drawList();
  const sh = sheet('Links', h('div', { class: 'col gap' }, status,
    h('div', { class: 'row gap', style: { alignItems: 'flex-start' } }, left.el, right.el),
    h('div', { class: 'row gap' }, btn('Add Link', async () => {
      if (!from || !to) return toast('A link needs both points');
      sc.links.push({ id: uid('k'), from, to }); from = to = null; await saveScore(sc); upd(); drawList(); left.refresh(); right.refresh();
    }, { class: 'primary' }), btn('Clear picks', () => { from = to = null; upd(); left.refresh(); right.refresh(); }),
    (sc.marks || []).length ? btn('Land on a letter…', e => menu(e.currentTarget, sc.marks.map(m => ({ label: 'Letter ' + m.label, fn: () => { to = { uid: m.uid, x: m.x, y: m.y }; upd(); left.refresh(); right.refresh(); } })))) : null),
    list), { size: 'large', onClose: () => refreshViewer() });
}

// Rehearsal marks: tap each printed letter once; they're named A, B, C… in order (rename any). "Go to" then jumps to them.
export function nextMarkLabel(marks) {
  const used = new Set(marks.map(m => m.label.toUpperCase()));
  for (let i = 0; i < 26 * 27; i++) { const l = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + i % 26); if (!used.has(l)) return l; }
  return String(marks.length + 1);
}
export function marksEditor() {
  const sc = V.score; sc.marks = sc.marks || [];
  const markers = () => sc.marks.map(m => ({ ...m, cls: 'link-dot', text: m.label }));
  const pane = pagePane(sc, V.page, 'Tap the letters', async p => { sc.marks.push({ id: uid('rm'), label: nextMarkLabel(sc.marks), ...p }); sortMarks(); await saveScore(sc); drawList(); }, markers);
  const order = m => sc.pages.findIndex(p => p.uid === m.uid) * 10 + m.y;
  const sortMarks = () => sc.marks.sort((a, b) => order(a) - order(b));
  const list = h('div', { class: 'list' });
  const drawList = () => { list.replaceChildren(...(sc.marks.length ? sc.marks.map((m, i) => h('div', { class: 'lrow' },
    h('b', { style: { minWidth: '2.5em' } }, m.label), h('div', { class: 'grow small muted' }, 'page ' + (sc.pages.findIndex(p => p.uid === m.uid) + 1 + (sc.pageOffset || 0))),
    btn('Rename', async () => { const t = await promptDlg('Rehearsal mark', { value: m.label, suggestions: [nextMarkLabel(sc.marks)] }); if (t && t.trim()) { m.label = t.trim().slice(0, 6); await saveScore(sc); drawList(); } }, { class: 'sm' }),
    btn('Delete', async () => { sc.marks.splice(i, 1); await saveScore(sc); drawList(); }, { class: 'sm danger' }))) : [h('div', { class: 'lrow muted' }, 'No rehearsal marks yet')])); pane.refresh(); };
  drawList();
  sheet('Rehearsal Marks', h('div', { class: 'col gap' },
    h('div', { class: 'small muted' }, 'Tap each rehearsal letter printed on the page (use ◀ ▶ to move between pages). They are named A, B, C… in order, and you can rename any of them, e.g. to 12 or Coda. Then use Go to (G) and type a letter.'),
    pane.el, list), { size: 'large', onClose: () => refreshViewer() });
}

const ACTIONS = [
  ['page', 'Go to page…'], ['next', 'Next page / next in setlist'], ['score', 'Open a score…'], ['bookmark', 'Open a bookmark…'],
  ['metronome', 'Metronome start/stop (optionally set tempo)'], ['audio', 'Play audio track'], ['drone', 'Start drone'], ['tuner', 'Open tuner'], ['url', 'Open a web link…'],
];
export function buttonsEditor() {
  const sc = V.score; sc.buttons = sc.buttons || [];
  const markers = () => sc.buttons.map(b => ({ uid: b.uid, x: b.x, y: b.y, cls: 'link-dot btnact', text: b.label || '▶' }));
  const pane = pagePane(sc, V.page, 'Tap to place a button', async p => {
    const choice = await new Promise(res => menu(null, ACTIONS.map(([k, l]) => ({ label: l, fn: () => res(k) })), { title: 'Button action' }));
    const action = { type: choice };
    if (choice === 'page') action.page = +(await promptDlg('Go to page', { placeholder: '1' })) || 1;
    if (choice === 'metronome') { const v = await promptDlg('Set tempo (blank = keep)', { placeholder: 'e.g. 92' }); action.cmd = 'toggle'; if (+v) action.bpm = +v; }
    if (choice === 'url') { action.url = await promptDlg('Link', { placeholder: 'https://' }); if (action.url && !/^(https?:|mailto:|tel:)/i.test(action.url.trim())) action.url = 'https://' + action.url.trim().replace(/^[a-z]+:\/*/i, ''); }
    if (choice === 'score') { const t = await promptDlg('Score title (search)'); const s = [...state.scores.values()].find(x => x.title.toLowerCase().includes((t || '').toLowerCase())); if (!s) return toast('No match'); action.scoreId = s.id; }
    if (choice === 'bookmark') { const t = await promptDlg('Bookmark title (search)'); const b = [...state.bookmarks.values()].find(x => x.title.toLowerCase().includes((t || '').toLowerCase())); if (!b) return toast('No match'); action.bookmarkId = b.id; }
    const label = await promptDlg('Button label (short)', { value: { page: '→' + (action.page || ''), metronome: '♩', audio: '▶', drone: '~', tuner: '♮', next: '»', url: '↗' }[choice] || '•' });
    sc.buttons.push({ id: uid('u'), uid: p.uid, x: p.x, y: p.y, action, label: (label || '•').slice(0, 4) });
    await saveScore(sc); pane.refresh(); drawList();
  }, markers);
  const list = h('div', { class: 'list' });
  const drawList = () => list.replaceChildren(...(sc.buttons.length ? sc.buttons.map((b, i) => h('div', { class: 'lrow' }, h('div', { class: 'grow' }, `${b.label} · ${ACTIONS.find(a => a[0] === b.action.type)?.[1] || b.action.type} · page ${sc.pages.findIndex(p => p.uid === b.uid) + 1}`),
    btn('Delete', async () => { sc.buttons.splice(i, 1); await saveScore(sc); pane.refresh(); drawList(); }, { class: 'sm danger' }))) : [h('div', { class: 'lrow muted' }, 'No buttons yet')]));
  drawList();
  sheet('Buttons', h('div', { class: 'col gap' }, h('p', { class: 'small muted' }, 'Buttons are tappable dots that do something: start the metronome at a new tempo for the next movement, jump to another piece, play the accompaniment, open a link…'), pane.el, list), { size: 'large', onClose: () => refreshViewer() });
}
