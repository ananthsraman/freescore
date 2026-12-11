// UI helpers: element builder, icons, toasts, sheets, menus, prompts.

// The released version, shown in Settings › About. The release PR updates it; scripts/check_version.py keeps it
// equal to the newest version in CHANGELOG.md.
export const APP_VERSION = '1.13.2';

// Make append/prepend/replaceChildren behave like h(): skip null/false, flatten arrays.
for (const P of [Element.prototype, DocumentFragment.prototype]) for (const m of ['append', 'prepend', 'replaceChildren']) {
  const orig = P[m];
  P[m] = function (...kids) { return orig.apply(this, kids.flat(Infinity).filter(k => k != null && k !== false)); };
}

const NATIVE = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY', 'OPTION']);
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value' && tag === 'textarea') el.value = v; // a textarea ignores a value attribute
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  // Anything clickable that isn't a real control (tiles, rows, sidebar items) can be reached with Tab and is
  // announced as a button; Enter or Space activates it (see app.js setupKeys).
  if (attrs && typeof attrs.onclick === 'function' && !NATIVE.has(el.tagName)) {
    if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
    if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ---------- Icons (simple stroked 24px SVGs) ----------
const P = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-.8 3 15.6-3.5.8z',
  folder: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  list: 'M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  fwd: 'M9 5l7 7-7 7',
  up: 'M5 15l7-7 7 7',
  down: 'M5 9l7 7 7-7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  pen: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  eraser: 'M8 20h12M5 15l8-8 6 6-6 6H9z',
  whiteout: 'M3 7h13v10H3zM16 9l5-2v10l-5-2M6 12h7',
  text: 'M5 6h14M12 6v13M9 19h6',
  hl: 'M9 15l-4 5h6l1-2M9 15l7-11 4 3-7 11z',
  shapes: 'M4 20l6-10 6 10zM14 4h6v6h-6z',
  stamp: 'M9 4h6v5l3 3H6l3-3zM5 15h14v3H5zM7 21h10',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  select: 'M4 4h4M4 4v4M20 4h-4M20 4v4M4 20h4M4 20v-4M20 20h-4M20 20v-4',
  ruler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  metronome: 'M8 21h8l-3-17h-2zM12 15l5-8M6 21h12',
  tuner: 'M4 18a8 8 0 1 1 16 0M12 18l4-6',
  drone: 'M3 12c2-5 4-5 6 0s4 5 6 0 4-5 6 0',
  piano: 'M3 5h18v14H3zM8 5v9M13 5v9M18 5v9M8 14v5M13 14v5',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  stop: 'M6 6h12v12H6z',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  setlist: 'M4 6h11M4 12h11M4 18h7M17 14v6l4-3z',
  tag: 'M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  import: 'M12 3v12M7 10l5 5 5-5M4 17v3h16v-3',
  export: 'M12 15V3M7 8l5-5 5 5M4 17v3h16v-3',
  cloud: 'M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 9a4.5 4.5 0 0 1-1 9z',
  hub: 'M12 12m-3 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0M12 3v6M12 15v6M3.5 7.5l5.2 3M15.3 13.5l5.2 3M3.5 16.5l5.2-3M15.3 10.5l5.2-3',
  pin: 'M9 3h6l-1 6 4 4H6l4-4zM12 13v8',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  crop: 'M6 2v16h16M2 6h16v16',
  rotate: 'M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
  check: 'M5 12l5 5 9-10',
  share: 'M12 3v12M8 7l4-4 4 4M5 12v8h14v-8',
  pages: 'M7 3h9l4 4v14H7zM4 6v15h13',
  camera: 'M3 8h4l2-3h6l2 3h4v12H3zM12 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  display: 'M3 4h18v12H3zM8 20h8M12 16v4',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  sync: 'M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4',
  drive: 'M8 3h8l6 11-4 7H6l-4-7zM8 3l8 14M16 3L8 17M2 14h20',
  usb: 'M12 2v15M8 6l4-4 4 4M7 10v3l5 3M17 9v3l-5 3M12 17a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  scroll: 'M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4',
  book: 'M4 4h7a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-7a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h7z',
  half: 'M4 4h16v16H4zM4 12h16',
  twoup: 'M3 5h8v14H3zM13 5h8v14h-8z',
  zap: 'M13 2L4 14h7l-1 8 9-12h-7z',
  smart: 'M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  hand: 'M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.6-1.5L8 15',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 3',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z',
  keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10',
  zip: 'M6 3h9l4 4v14H6zM11 3v2M11 7v2M11 11v2M10 15h2v3h-2z',
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
};
export function icon(name, size = 22, extra = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('class', 'ic ' + extra);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', P[name] || P.circle);
  s.append(p);
  return s;
}

export function btn(label, onclick, opts = {}) {
  const b = h('button', { class: 'btn ' + (opts.class || ''), title: opts.title || (typeof label === 'string' ? label : ''), onclick, type: 'button' });
  if (opts.icon) b.append(icon(opts.icon, opts.size || 20));
  if (label && typeof label === 'string' && !opts.iconOnly) b.append(h('span', {}, label));
  if (opts.iconOnly) { b.classList.add('icon-only'); b.setAttribute('aria-label', label); }
  return b;
}

// ---------- Toast ----------
export function toast(msg, ms = 2400, action) {
  // Performance mode (locked reader): no pop-ups of any kind over the music. They come back once unlocked.
  if (document.querySelector('#viewer.perform.chrome-hidden')) return;
  let host = $('#toasts');
  if (!host) { host = h('div', { id: 'toasts' }); document.body.append(host); }
  const t = h('div', { class: 'toast' }, msg);
  if (action) t.append(h('button', { class: 'toast-act', onclick: () => { action.fn(); t.remove(); } }, action.label));
  host.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

// A new version is installed: say so once no score is open, so the message neither covers the music nor gets
// dropped in performance mode. It stays up longer than other messages; Reload is the only way it changes anything.
let updateWaiting = null;
export function announceUpdate(every = 3000) {
  if (updateWaiting) return;
  const show = () => { updateWaiting = null; toast('Standlight updated. Reload to use the new version.', 15000, { label: 'Reload', fn: () => location.reload() }); };
  if (!document.getElementById('viewer')) return show();
  updateWaiting = setInterval(() => { if (!document.getElementById('viewer')) { clearInterval(updateWaiting); show(); } }, every);
}

// ---------- Sheets / modals ----------
const stack = [];
let sheetSeq = 0;
export function sheet(title, content, opts = {}) {
  const opener = document.activeElement;
  const close = () => {
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 180);
    // Hand focus back to whatever opened the sheet, unless something else has already taken it (e.g. a next sheet)
    const a = document.activeElement;
    if (opener && opener !== document.body && opener.isConnected && (!a || a === document.body || panel.contains(a))) opener.focus({ preventScroll: true });
    const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
    opts.onClose && opts.onClose();
  };
  const head = h('div', { class: 'sheet-head' },
    opts.left || h('span'),
    h('h2', {}, title),
    opts.right || btn('Done', close, { class: 'primary-text' }));
  const body = h('div', { class: 'sheet-body' }, content);
  const tid = 'sheet-t' + (++sheetSeq);
  head.querySelector('h2').id = tid;
  const panel = h('div', { class: 'sheet ' + (opts.size || '') + (opts.class ? ' ' + opts.class : ''), role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': tid, tabindex: '-1' }, head, body);
  const wrap = h('div', { class: 'sheet-wrap' }, panel);
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap && !opts.modal) close(); });
  // Keyboard focus stays in the sheet: Tab past the last control goes back to the first, and the other way round
  panel.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || stack[stack.length - 1] !== api) return;
    const f = [...panel.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const a = document.activeElement, first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (a === first || a === panel)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  });
  document.body.append(wrap);
  // Move focus into the sheet, unless the caller already put it somewhere inside (e.g. a search box)
  requestAnimationFrame(() => { if (wrap.isConnected && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true }); });
  const api = { close, body, panel, head };
  stack.push(api);
  return api;
}
export function closeTopSheet() { const s = stack[stack.length - 1]; if (s) { s.close(); return true; } return false; }

export function confirmDlg(message, { ok = 'OK', danger = false, title = 'Confirm' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const s = sheet(title, h('div', { class: 'dlg' },
      h('p', {}, message),
      h('div', { class: 'row end gap' },
        btn('Cancel', () => { done = true; s.close(); resolve(false); }),
        btn(ok, () => { done = true; s.close(); resolve(true); }, { class: danger ? 'danger' : 'primary' }))),
      { size: 'small', right: h('span'), onClose: () => { if (!done) resolve(false); } });
  });
}

export function promptDlg(title, { value = '', placeholder = '', ok = 'Save', multiline = false, suggestions = [], pick = false } = {}) {
  return new Promise(resolve => {
    let done = false;
    const input = multiline ? h('textarea', { rows: 6, placeholder }) : h('input', { type: 'text', placeholder, autocapitalize: 'words' });
    input.value = value;
    const submit = () => { done = true; s.close(); resolve(input.value.trim()); };
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !multiline) submit(); });
    const sug = suggestions.length ? h('div', { class: 'chips' }, suggestions.map(v => h('button', { class: 'chip', onclick: () => { input.value = v; if (pick) submit(); else input.focus(); } }, v))) : null;
    const s = sheet(title, h('div', { class: 'dlg' }, input, sug,
      h('div', { class: 'row end gap' }, btn('Cancel', () => { done = true; s.close(); resolve(null); }), btn(ok, submit, { class: 'primary' }))),
      { size: 'small', right: h('span'), onClose: () => { if (!done) resolve(null); } });
    setTimeout(() => { input.focus(); input.select && input.select(); }, 60);
  });
}

// Popover menu anchored to an element (or centered). items: [{label, icon, fn, danger, checked, disabled}] or '-' separators
export function menu(anchor, items, opts = {}) {
  closeMenus();
  const m = h('div', { class: 'popmenu' + (opts.class ? ' ' + opts.class : ''), role: 'menu', 'aria-label': opts.title || 'Menu', tabindex: '-1' });
  if (opts.title) m.append(h('div', { class: 'popmenu-title' }, opts.title));
  for (const it of items) {
    if (!it) continue;
    if (it === '-') { m.append(h('div', { class: 'sep' })); continue; }
    const b = h('button', { class: 'popitem' + (it.danger ? ' danger' : '') + (it.checked ? ' checked' : ''), disabled: !!it.disabled, type: 'button', role: 'menuitem' },
      it.icon ? icon(it.icon, 18) : h('span', { class: 'ic-space' }), h('span', { class: 'grow' }, it.label),
      it.checked ? icon('check', 16) : null, it.hint ? h('span', { class: 'hint' }, it.hint) : null);
    b.addEventListener('click', e => { e.stopPropagation(); closeMenus(); it.fn && it.fn(); });
    m.append(b);
  }
  const shade = h('div', { class: 'menu-shade', onpointerdown: (e) => { e.preventDefault(); closeMenus(); } });
  document.body.append(shade, m);
  const r = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 120, bottom: innerHeight / 3, top: innerHeight / 3, right: innerWidth / 2 };
  const mw = m.offsetWidth, mh = m.offsetHeight;
  let x = Math.min(Math.max(8, r.left), innerWidth - mw - 8);
  let y = r.bottom + 6;
  if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 6);
  m.style.left = x + 'px'; m.style.top = y + 'px';
  // Keyboard: focus starts on the first item; arrows, Home and End move; Escape closes and returns to the button
  // that opened the menu; Tab closes. These keys stop here, so the reader doesn't turn a page underneath.
  const menuItems = () => [...m.querySelectorAll('.popitem:not([disabled])')];
  const opener = anchor && anchor.focus ? anchor : document.activeElement;
  if (anchor && anchor.setAttribute && anchor.tagName === 'BUTTON') { anchor.setAttribute('aria-expanded', 'true'); m._opener = anchor; }
  m.addEventListener('keydown', e => {
    const list = menuItems(), i = list.indexOf(document.activeElement);
    const to = j => { e.preventDefault(); e.stopPropagation(); list.length && list[(j + list.length) % list.length].focus(); };
    if (e.key === 'ArrowDown') to(i + 1);
    else if (e.key === 'ArrowUp') to(i < 0 ? -1 : i - 1);
    else if (e.key === 'Home') to(0);
    else if (e.key === 'End') to(-1);
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenus(); opener && opener.isConnected && opener.focus({ preventScroll: true }); }
    else if (e.key === 'Tab') { e.stopPropagation(); closeMenus(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'PageUp' || e.key === 'PageDown' || e.key === ' ') e.stopPropagation();
  });
  // From the keyboard, focus goes to the first item; after a tap or click the menu itself takes focus (no ring
  // shows on iPad), and ArrowDown starts on the first item
  if (lastInputKeyboard) menuItems()[0]?.focus({ preventScroll: true }); else m.focus({ preventScroll: true });
  return m;
}
// Whether the last interaction was a key press (vs. a tap or click): decides where focus goes when a menu opens
let lastInputKeyboard = false;
addEventListener('keydown', e => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key) || e.isTrusted === false) lastInputKeyboard = true; }, true);
addEventListener('pointerdown', () => { lastInputKeyboard = false; }, true);
// A Home Screen app on iPad mostly resumes from the background instead of loading, and the browser only looks for
// a new version on load. This returns a function that asks for one (reg.update()) when called, at most every minGap.
export function updateChecker(reg, minGap = 30 * 60 * 1000, now = () => Date.now()) {
  let last = now();
  return () => {
    if (document.visibilityState !== 'visible' || navigator.onLine === false || now() - last < minGap) return false;
    last = now(); Promise.resolve().then(() => reg.update()).catch(() => { });
    return true;
  };
}
// Settings › About › Check for update. New versions activate as soon as they download (the service worker skips
// waiting), so the result is read from reg.installing, not reg.waiting. A found update is announced by the
// 'updatefound' handler in app.js when it has installed.
export async function checkForUpdate(getReg = () => navigator.serviceWorker?.getRegistration()) {
  const r = await Promise.resolve(getReg()).catch(() => null);
  if (!r) { toast('Update checks run in the installed app and on the website; this copy has no update service.', 5000); return 'none'; }
  try { await r.update(); } catch { toast(navigator.onLine === false ? 'No update check: this device is offline.' : 'The update check didn’t complete.', 4000); return 'failed'; }
  if (r.installing || r.waiting) { toast('A new version is downloading. A message with a Reload button follows when it is ready.', 5000); return 'found'; }
  toast(`Standlight ${APP_VERSION} is the latest version.`, 3000); return 'latest';
}
// Reduce Motion (iPad: Settings › Accessibility › Motion). Movement is dropped; plain fades stay.
export const reduceMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const scrollBehavior = () => reduceMotion() ? 'auto' : 'smooth';
export function closeMenus() { $$('.popmenu').forEach(m => m._opener && m._opener.setAttribute('aria-expanded', 'false')); $$('.popmenu, .menu-shade').forEach(e => e.remove()); }

// ---------- Formatting ----------
export function fmtDur(sec) {
  sec = Math.round(sec || 0);
  const h_ = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return h_ ? `${h_}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + ' ' + u[i];
}
export function fmtAgo(t) {
  if (!t) return 'never';
  const d = (Date.now() - t) / 1000;
  if (d < 60) return 'just now';
  if (d < 3600) return Math.floor(d / 60) + 'm ago';
  if (d < 86400) return Math.floor(d / 3600) + 'h ago';
  if (d < 86400 * 30) return Math.floor(d / 86400) + 'd ago';
  return new Date(t).toLocaleDateString();
}
export function debounce(fn, ms = 200) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function norm(s) { return (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

// ---------- Paths ----------
export function cleanPath(p) {
  return (p || '').split('/').map(s => s.trim()).filter(Boolean).join('/');
}
export function parentPath(p) { const a = cleanPath(p).split('/'); a.pop(); return a.join('/'); }
export function baseName(p) { const a = cleanPath(p).split('/'); return a[a.length - 1] || ''; }
export function joinPath(...parts) { return cleanPath(parts.filter(Boolean).join('/')); }
export function isUnder(path, folder) { path = cleanPath(path); folder = cleanPath(folder); return !folder || path === folder || path.startsWith(folder + '/'); }

export function titleFromFilename(name) {
  return name.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Guess "Title - Composer" or "Composer - Title" from a filename
export function guessFromFilename(name) {
  const t = titleFromFilename(name);
  const parts = t.split(/\s+[-–—]\s+/);
  if (parts.length === 2) {
    const [a, b] = parts;
    const looksName = s => /^[A-Z][a-zà-ÿ]+(\s[A-Z][a-zà-ÿ]+)?$/.test(s) && s.split(' ').length <= 3;
    if (looksName(a) && !looksName(b)) return { title: b, composer: a };
    if (looksName(b)) return { title: a, composer: b };
  }
  return { title: t, composer: '' };
}

export function download(blob, filename) {
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}

// Save a file: on iPad use the share sheet ("Save to Files" → iCloud, USB drive, Google Drive...),
// otherwise fall back to a normal download.
export async function saveFile(blob, filename, title = 'Standlight') {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; }
    catch (e) {
      if (e.name === 'AbortError') return false;
      // Safari only allows the share sheet straight after a tap. If building the file took a while,
      // offer a button so the next tap opens it.
      if (e.name === 'NotAllowedError') return new Promise(res => {
        const sh = sheet('Your file is ready', h('div', { class: 'dlg' },
          h('p', {}, h('b', {}, filename), ` (${fmtBytes(file.size)})`),
          h('p', { class: 'small muted' }, 'Tap “Save to Files…” and choose iCloud Drive, Google Drive, Dropbox, or a USB drive.'),
          h('div', { class: 'row gap end' },
            btn('Download instead', () => { download(blob, filename); res(true); sh.close(); }),
            btn('Save to Files…', async () => { try { await navigator.share({ files: [file], title }); res(true); sh.close(); } catch (er) { if (er.name !== 'AbortError') { download(blob, filename); res(true); sh.close(); } } }, { class: 'primary', icon: 'share' }))),
          { size: 'small', onClose: () => res(false) });
      });
    }
  }
  download(blob, filename);
  return true;
}

export function pickFiles({ accept = '', multiple = true, directory = false, capture = null } = {}) {
  return new Promise(resolve => {
    // iPadOS grays out files whose extension it has no type for (.standlight, .4sb, .4ss, .cho…) when they are
    // listed in accept — so for custom formats let the picker show everything; importers sort it out.
    const KNOWN = /^(\.(pdf|zip|csv|tsv|txt|jpe?g|png|heic|heif|gif|webp|tiff?|bmp|mp3|m4a|wav|aac|aiff?|mp4|mov)|[a-z]+\/[\w.+*-]+)$/i;
    if (accept && isIOS() && accept.split(',').map(x => x.trim()).some(x => x && !KNOWN.test(x))) accept = '';
    const input = h('input', { type: 'file', accept, style: { position: 'fixed', left: '-1000px' } });
    if (multiple) input.multiple = true;
    if (directory) { input.webkitdirectory = true; input.setAttribute('webkitdirectory', ''); }
    if (capture) input.setAttribute('capture', capture);
    input.addEventListener('change', () => { resolve(Array.from(input.files || [])); input.remove(); });
    input.addEventListener('cancel', () => { resolve([]); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

export function isIOS() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
export function isStandalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }

export function escapeHtml(s) { return (s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// "1 score", "2 scores"
export const count = (n, word, many = word + 's') => `${n} ${n === 1 ? word : many}`;

export function hashColor(str) {
  let x = 0; for (const c of str || '') x = (x * 31 + c.charCodeAt(0)) | 0;
  return `hsl(${Math.abs(x) % 360} 55% 52%)`;
}

export const LABEL_COLORS = { Red: '#e5484d', Orange: '#f76b15', Yellow: '#f5d90a', Green: '#30a46c', Blue: '#0090ff', Purple: '#8e4ec6', Gray: '#8b8d98' };

// Open an outside web page safely: only web/mail/phone links (never javascript: or data:), and the new tab
// gets no handle back to Standlight (stops a page from redirecting this app behind your back).
export function safeOpen(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch { toast('That isn’t a valid web link'); return false; }
  if (!['https:', 'http:', 'mailto:', 'tel:'].includes(u.protocol)) { toast('Blocked a link that isn’t a normal web address'); return false; }
  window.open(u.href, '_blank', 'noopener,noreferrer'); return true;
}
