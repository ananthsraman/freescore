// Settings page: grouped, searchable, every option explained in plain words.
import { state, setSetting, DEFAULT_SETTINGS, storageEstimate, requestPersistence, db } from './db.js';
import { h, icon, btn, toast, fmtBytes, fmtAgo, isIOS, isStandalone, confirmDlg, sheet } from './util.js';

const toggle = (key, label, sub) => {
  const inp = h('input', { type: 'checkbox', class: 'switch', checked: !!state.settings[key], onchange: e => setSetting(key, e.target.checked) });
  return h('label', { class: 'gi' }, h('div', { class: 'grow' }, h('div', {}, label), sub ? h('div', { class: 'small muted' }, sub) : null), inp);
};
const choice = (key, label, opts, sub, num = false) => h('label', { class: 'gi' }, h('div', { class: 'grow' }, h('div', {}, label), sub ? h('div', { class: 'small muted' }, sub) : null),
  h('select', { style: { width: 'auto' }, onchange: e => setSetting(key, num ? +e.target.value : e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: state.settings[key] === v }, l))));
const text = (key, label, sub, ph = '') => h('label', { class: 'gi', style: { flexWrap: 'wrap' } }, h('div', { class: 'grow' }, h('div', {}, label), sub ? h('div', { class: 'small muted' }, sub) : null),
  h('input', { value: state.settings[key] || '', placeholder: ph, style: { maxWidth: '360px' }, autocapitalize: 'off', autocorrect: 'off', spellcheck: false, onchange: e => setSetting(key, e.target.value.trim()) }));

export async function renderSettings(content, top) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Settings' });
  const s = state.settings;
  const est = await storageEstimate();
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  const find = h('input', { type: 'search', placeholder: 'Find a setting…', style: { maxWidth: '360px', marginBottom: '8px' } });
  const body = h('div', {},
    group('Appearance', [
      choice('theme', 'App theme', [['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match system']]),
      choice('pageTheme', 'Page color', [['normal', 'White paper'], ['sepia', 'Sepia (easy on eyes)'], ['dim', 'Dimmed'], ['night', 'Night (inverted)'], ['contrast', 'High contrast']], 'Night mode inverts the music so dark stages stay dark'),
      choice('libraryView', 'Library layout', [['grid', 'Covers'], ['list', 'List']]),
      toggle('showBookmarksInLibrary', 'Show bookmarks alongside scores', 'Bookmarked pieces inside a book appear in folders and search like real scores'),
    ]),
    group('Page Turning', [
      choice('tapZones', 'Tap zones', [['sides', 'Left half back, right half forward'], ['thirds', 'Left third back, the rest forward'], ['off', 'Off (swipe & pedals only)']]),
      choice('turnAnimation', 'Turn animation', [['fade', 'Fade (the page stays still)'], ['slide', 'Slide'], ['none', 'None (fastest)']], 'With Reduce Motion on in the device’s settings, pages turn without animation.'),
      choice('landscape', 'Turned sideways (landscape)', [['spread', 'Two pages side by side'], ['width', 'One page, fit width (turns in halves)']], 'Upright always shows one whole page; the layout switches by itself when you rotate'),
      choice('twoUp', 'Two pages side by side', [['auto', 'In landscape'], ['always', 'Always'], ['never', 'Never']]),
      toggle('halfPage', 'Half-page turns', 'The top half turns first, so the next system is already showing while you read the bottom half'),
      toggle('scrollMode', 'Continuous vertical scrolling', 'Pages flow like a web page instead of turning'),
      toggle('nextPreview', 'Next-page preview', 'When showing one page at a time, the first line of the next page sits in a strip under the current one, so you can read ahead before turning'),
      choice('pedalDebounce', 'Double-turn guard (pedals & keys)', [[0, 'Off'], [250, 'Short (¼ s)'], [350, 'Normal (⅓ s)'], [600, 'Long (½ s+)']], 'Stops a bouncy or held pedal from skipping two pages', true),
      toggle('keepAwake', 'Keep screen awake while reading'),
      toggle('performanceMode', 'Performance mode for setlists', 'Off by default. When on, playing a setlist turns on Stage Lock, keeps the screen awake, hides messages and practice overlays, and shows the next piece on the last page. You can also use Perform on any setlist.'),
      toggle('stageLock', 'Stage lock', 'For performances: page turns still work, but menus, markings, zoom and closing are locked. Press and hold the page to unlock.'),
      choice('faceTurns', 'Face gestures', [['off', 'Off'], ['wink', 'Wink: right eye forward, left eye back'], ['head', 'Head turn: right forward, left back']], 'Turns pages hands-free with the front camera. The face is read on this device by a built-in model; camera frames are not shown, stored or sent. The camera is on only while a score is open (with a label in the reader) or Try face gestures is showing. The model (about 3 MB) downloads the first time this is used.'),
      h('div', { class: 'gi click', onclick: () => import('./faceturn.js').then(F => F.tryFaceGestures()) }, icon('camera', 22), h('div', { class: 'grow' }, h('div', {}, 'Try face gestures'), h('div', { class: 'small muted' }, 'Shows each wink or head turn as it is seen, without turning pages.')), icon('fwd', 16)),
      midiRow(),
      h('div', { class: 'gi click', onclick: pedalSetup }, icon('keyboard', 22), h('div', { class: 'grow' }, h('div', {}, 'Bluetooth pedals & keyboard'), h('div', { class: 'small muted' }, `Next: ${fmtKeys(s.pedalKeys.next)} · Back: ${fmtKeys(s.pedalKeys.prev)}`)), icon('fwd', 16)),
    ]),
    group('Annotation', [
      toggle('pencilAnnotates', 'Apple Pencil starts annotating', 'Writing on the page with a Pencil opens the pen tools and draws the stroke. Off: only the pen button opens them. Not while Stage Lock is on.'),
      toggle('pencilOnly', 'Apple Pencil draws, fingers turn pages', 'Fingers draw until a Pencil is used; after that, fingers turn pages and pan. Off: fingers always draw while annotating.'),
      h('div', { class: 'gi click', onclick: async () => { await setSetting('presets', null); toast('Pen presets reset'); } }, icon('pen', 22), h('div', { class: 'grow' }, 'Reset pen presets to defaults')),
      h('div', { class: 'gi click', onclick: async () => { if (await confirmDlg('Delete all custom stamps?', { danger: true, ok: 'Delete' })) { await setSetting('customStamps', []); toast('Custom stamps removed'); } } }, icon('stamp', 22), h('div', { class: 'grow' }, `Custom stamps (${s.customStamps.length})`, h('div', { class: 'small muted' }, 'Make one by selecting any drawing and tapping “Make Stamp”')), h('span', { class: 'small muted' }, 'Clear')),
    ]),
    group('Practice & Tools', [
      toggle('trackPractice', 'Track practice time', 'Counts time while a score is on screen; powers the Dashboard and goals. Stays on this device.'),
      h('label', { class: 'gi' }, h('div', { class: 'grow' }, 'Reference pitch (A4)'), h('input', { type: 'number', min: 400, max: 480, step: 0.5, value: s.a4, style: { width: '90px' }, onchange: e => setSetting('a4', +e.target.value || 440) }), h('span', { class: 'small muted' }, 'Hz')),
      choice('transpose', 'Transposing instrument', [[0, 'Concert pitch (C)'], [-2, 'B♭ (clarinet, trumpet, tenor sax)'], [-9, 'E♭ (alto sax)'], [-7, 'F (horn)'], [3, 'E♭ (bari sax, +8va)'], [-14, 'B♭ (tenor sax, 8vb)']], 'The tuner and drone show notes as written for your instrument', true),
    ]),
    group('Import', [
      toggle('autoCropOnImport', 'Trim white margins on import', 'Music appears larger on screen. Non-destructive — undo per page in Crop.'),
      text('corsProxy', 'Web download helper (optional)', 'Some websites block apps from downloading their files. A CORS proxy prefix such as https://corsproxy.io/? lets “Import from link” reach them. Leave blank if unsure.', 'https://…'),
    ]),
    group('Google Drive', [
      h('div', { class: 'gi', style: { display: 'block' } }, h('div', { class: 'small' },
        'You never need this to use Drive: in any import or backup sheet choose ', h('b', {}, 'Files › Google Drive'), ' (install the Google Drive app once). ',
        'Setting up the direct connection below lets Standlight browse your whole Drive, import entire folder trees with their paths, back up straight to Drive and publish Shared Hubs.'),
        btn('How do I get these? (5 minutes, free)', driveHelp, { class: 'sm', icon: 'info' })),
      text('driveClientId', 'OAuth Client ID', 'Ends in .apps.googleusercontent.com', 'xxxxxxxx.apps.googleusercontent.com'),
      text('driveApiKey', 'API key (optional)', 'Lets you subscribe to public shared Drive folders without signing in', 'AIza…'),
    ]),
    group('Dropbox & OneDrive (Shared Hubs)', [
      h('div', { class: 'gi', style: { display: 'block' } }, h('div', { class: 'small' },
        'Subscribe to a teacher’s or ensemble’s shared Dropbox or OneDrive folder as a Shared Hub: new parts arrive and corrections update automatically, and your markings stay. Each needs a free one-time key (about 5 minutes). Your sign-in is kept only while the app is open, never saved.'),
        h('div', { class: 'row gap wrap', style: { marginTop: '8px' } }, btn('Dropbox: how do I get this?', dropboxHelp, { class: 'sm', icon: 'info' }), btn('OneDrive: how do I get this?', onedriveHelp, { class: 'sm', icon: 'info' }))),
      text('dropboxAppKey', 'Dropbox app key', 'From dropbox.com/developers › your app › Settings', 'e.g. a1b2c3d4e5f6g7h'),
      text('onedriveClientId', 'OneDrive (Microsoft) client ID', 'Application (client) ID from your app registration', 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'),
    ]),
    group('Storage', [
      h('div', { class: 'gi' }, icon('usb', 22), h('div', { class: 'grow' }, `Using ${est ? fmtBytes(est.usage) : '?'}${est?.quota ? ' of ' + fmtBytes(est.quota) + ' available' : ''}`, h('div', { class: 'small muted' }, persisted ? 'Persistent: the browser won’t clear your library to free up space.' : 'Not persistent: the browser may clear the library to free up space. Apps added to the Home Screen can be protected.')),
        persisted ? null : btn('Protect', async () => { const ok = await requestPersistence(); toast(ok ? 'Storage protected' : 'The browser didn’t grant protected storage. Apps added to the Home Screen usually get it.', 5000); L.rerender(); }, { class: 'sm' })),
      h('div', { class: 'gi click', onclick: () => import('./app.js').then(a => a.go({ name: 'backup' })) }, icon('cloud', 22), h('div', { class: 'grow' }, 'Backup & Restore'), icon('fwd', 16)),
      h('div', { class: 'gi click', onclick: () => import('./dupes.js').then(m => m.duplicatesSheet()) }, icon('copy', 22), h('div', { class: 'grow' }, 'Find duplicate scores', h('div', { class: 'small muted' }, 'Merge identical copies into one score that still appears in every folder'))),
      h('div', { class: 'gi click', onclick: clearCaches }, icon('sync', 22), h('div', { class: 'grow' }, 'Rebuild thumbnails', h('div', { class: 'small muted' }, 'If covers look wrong after editing pages'))),
      h('div', { class: 'gi click danger', onclick: eraseAll }, icon('trash', 22), h('div', { class: 'grow' }, 'Erase everything', h('div', { class: 'small muted' }, 'Deletes the whole library from this device.'))),
    ]),
    group('About & Install', [
      h('div', { class: 'gi', style: { display: 'block' } },
        h('div', {}, h('b', {}, 'Standlight'), ' · ', h('i', {}, 'Your music, in its best light.')),
        h('div', { class: 'small muted', style: { marginTop: '4px' } }, 'A free, open sheet-music reader for musicians.'),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, isStandalone() ? '✓ Installed as an app. It works fully offline.' :
          isIOS() ? 'To install: tap the Share button in Safari, then “Add to Home Screen”. Standlight then opens full-screen, works offline and keeps its storage.' :
            'To install on iPad: open this page in Safari › Share › Add to Home Screen.'),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, 'Your music never leaves this device unless you back it up, share it, or publish a hub.'),
        h('div', { class: 'row gap', style: { marginTop: '10px', flexWrap: 'wrap' } },
          btn('Take the tour', () => import('./tour.js').then(m => m.startTour()), { class: 'sm', icon: 'play' }),
          btn('Keyboard shortcuts', shortcuts, { class: 'sm', icon: 'keyboard' }),
          btn('Check for update', async () => { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); toast(r?.waiting ? 'Update ready — reopen Standlight' : 'You have the latest version'); }, { class: 'sm', icon: 'sync' }),
          btn('Reset all settings', async () => { if (await confirmDlg('Reset every setting to default? Your music, setlists and annotations are not touched.', { ok: 'Reset' })) { for (const k of Object.keys(DEFAULT_SETTINGS)) if (!['pins', 'recent', 'customStamps', 'lastBackup', 'driveClientId', 'driveApiKey', 'recordings'].includes(k)) await setSetting(k, structuredClone(DEFAULT_SETTINGS[k])); toast('Settings reset'); } }, { class: 'sm' })))
    ]));
  find.oninput = () => {
    const q = find.value.toLowerCase();
    for (const g of body.children) { let any = false; for (const r of g.querySelectorAll('.gi')) { const m = !q || r.textContent.toLowerCase().includes(q); r.style.display = m ? '' : 'none'; any ||= m; } g.style.display = any ? '' : 'none'; }
  };
  content.replaceChildren(find, body);
}
function group(title, rows) { return h('section', {}, h('div', { class: 'group-title' }, title), h('div', { class: 'group' }, rows)); }
const fmtKeys = a => a.map(k => k === ' ' ? 'Space' : k.replace('Arrow', '')).join(', ');

function midiRow() {
  const supported = typeof navigator.requestMIDIAccess === 'function', s = state.settings;
  const sub = !supported ? 'This browser doesn’t offer MIDI (Safari on iPad doesn’t). Works in Chrome or Edge on Mac, Windows and Android.'
    : s.midiTurns ? `On. Next: ${fmtMidi(s.midiMap.next)} · Back: ${fmtMidi(s.midiMap.prev)}. Tap to change.` : 'Off. Turn pages with a MIDI foot pedal or controller.';
  return h('div', { class: 'gi' + (supported ? ' click' : ''), onclick: supported ? midiSetup : null }, icon('piano', 22),
    h('div', { class: 'grow' }, h('div', {}, 'MIDI pedals & controllers'), h('div', { class: 'small muted' }, sub)), supported ? icon('fwd', 16) : null);
}
const fmtMidi = a => a.length ? a.map(n => midiLabel(n)).join(', ') : 'none';
const midiLabel = n => { const [k, v] = n.split(':'); return k === 'cc' ? ({ 64: 'Sustain pedal', 66: 'Sostenuto pedal', 67: 'Soft pedal' }[v] || 'Controller ' + v) : k === 'note' ? 'Note ' + v : 'Program ' + (Number(v) + 1); };
async function midiSetup() {
  const M = await import('./midi.js'), A = await import('./app.js');
  const map = structuredClone(state.settings.midiMap); let on = state.settings.midiTurns;
  const lists = {}, status = h('div', { class: 'small muted' }, 'Sustain pedal turns forward and soft pedal turns back. To use something else, tap “Learn” and press it.');
  const render = () => { for (const w of ['next', 'prev']) lists[w].replaceChildren(...map[w].map((n, i) => h('span', { class: 'chip' }, midiLabel(n), h('button', { class: 'x', 'aria-label': 'Remove ' + midiLabel(n), onclick: () => { map[w].splice(i, 1); render(); } }, '×')))); };
  const enable = async () => {
    try { await A.startMidi(); on = true; await setSetting('midiTurns', true); const names = M.inputNames(); status.textContent = names.length ? 'Connected: ' + names.join(', ') + '.' : 'MIDI is on. Plug in or switch on a pedal; it’s picked up automatically.'; return true; }
    catch { status.textContent = 'MIDI access was not allowed. You can allow it in the browser’s site settings.'; return false; }
  };
  const learn = async w => { if (!on && !(await enable())) return; status.textContent = `Press the pedal or key for “${w === 'next' ? 'Next page' : 'Previous page'}”…`;
    M.learn(n => { if (!map[w].includes(n)) map[w].push(n); status.textContent = `Added “${midiLabel(n)}”.`; render(); }); };
  lists.next = h('div', { class: 'chips' }); lists.prev = h('div', { class: 'chips' }); render();
  const sw = h('input', { type: 'checkbox', checked: on, 'aria-label': 'Turn pages with MIDI', onchange: async () => { if (sw.checked) sw.checked = await enable(); else { on = false; M.stop(); await setSetting('midiTurns', false); status.textContent = 'MIDI page turning is off.'; } } });
  sheet('MIDI Pedals & Controllers', h('div', { class: 'dlg' },
    h('label', { class: 'row gap' }, h('b', { class: 'grow' }, 'Turn pages with MIDI'), sw), status,
    h('div', { class: 'row gap' }, h('b', { style: { width: '110px' } }, 'Next page'), lists.next, btn('Learn', () => learn('next'), { class: 'sm' })),
    h('div', { class: 'row gap' }, h('b', { style: { width: '110px' } }, 'Previous page'), lists.prev, btn('Learn', () => learn('prev'), { class: 'sm' })),
    h('div', { class: 'row gap end' }, btn('Defaults', () => { Object.assign(map, structuredClone(DEFAULT_SETTINGS.midiMap)); render(); }), btn('Save', async () => { await setSetting('midiMap', map); toast('MIDI pedals saved'); import('./util.js').then(u => u.closeTopSheet()); }, { class: 'primary' }))),
    { size: 'small', onClose: () => M.cancelLearn() });
}

function pedalSetup() {
  const keys = structuredClone(state.settings.pedalKeys);
  let listening = null;
  const lists = {};
  const render = () => { for (const w of ['next', 'prev']) lists[w].replaceChildren(...keys[w].map((k, i) => h('span', { class: 'chip' }, k === ' ' ? 'Space' : k, h('button', { class: 'x', onclick: () => { keys[w].splice(i, 1); render(); } }, '×')))); };
  const listen = w => { listening = w; status.textContent = `Press the pedal (or key) for “${w === 'next' ? 'Next page' : 'Previous page'}”…`; };
  const status = h('div', { class: 'small muted' }, 'Most page-turn pedals (AirTurn, PageFlip, Donner, iRig BlueTurn) send arrow keys or Page Up/Down and work out of the box. If yours does something else, tap “Learn” and press it.');
  const onKey = e => { if (!listening) return; e.preventDefault(); e.stopPropagation(); if (!keys[listening].includes(e.key)) keys[listening].push(e.key); status.textContent = `Added “${e.key === ' ' ? 'Space' : e.key}”.`; listening = null; render(); };
  window.addEventListener('keydown', onKey, true);
  lists.next = h('div', { class: 'chips' }); lists.prev = h('div', { class: 'chips' });
  render();
  sheet('Pedals & Keyboard', h('div', { class: 'dlg' }, status,
    h('div', { class: 'row gap' }, h('b', { style: { width: '110px' } }, 'Next page'), lists.next, btn('Learn', () => listen('next'), { class: 'sm' })),
    h('div', { class: 'row gap' }, h('b', { style: { width: '110px' } }, 'Previous page'), lists.prev, btn('Learn', () => listen('prev'), { class: 'sm' })),
    h('div', { class: 'row gap end' }, btn('Defaults', () => { Object.assign(keys, structuredClone(DEFAULT_SETTINGS.pedalKeys)); render(); }), btn('Save', async () => { await setSetting('pedalKeys', keys); toast('Pedal keys saved'); import('./util.js').then(u => u.closeTopSheet()); }, { class: 'primary' }))),
    { size: 'small', onClose: () => window.removeEventListener('keydown', onKey, true) });
}

function driveHelp() {
  const origin = location.origin;
  sheet('Connect Google Drive', h('div', { class: 'dlg small' },
    h('p', {}, 'Google requires every app that talks to Drive to have its own free “Client ID”. Because Standlight has no server and no company behind it, you create your own — it means your files only ever go between this device and your Google account.'),
    h('ol', {},
      h('li', {}, 'On a computer, open ', h('b', {}, 'console.cloud.google.com'), ' and create a project (any name, e.g. “Standlight”).'),
      h('li', {}, 'APIs & Services › Library › enable ', h('b', {}, 'Google Drive API'), '.'),
      h('li', {}, 'OAuth consent screen › External › fill in the app name and your email › add yourself as a Test user.'),
      h('li', {}, 'Credentials › Create credentials › ', h('b', {}, 'OAuth client ID'), ' › Web application. Under “Authorized JavaScript origins” add:', h('div', { class: 'code' }, origin)),
      h('li', {}, 'Copy the Client ID into Settings › Google Drive.'),
      h('li', {}, 'Optional: Credentials › Create credentials › API key (restrict it to the Drive API) for subscribing to public hub folders.')),
    h('p', { class: 'muted' }, 'Share the same Client ID with your ensemble so everyone can subscribe to hubs — or have one person set it up and send it round.')), { size: 'medium' });
}

function redirectCode() { return h('div', { class: 'code' }, location.origin + location.pathname.replace(/[^/]*$/, '')); }
function dropboxHelp() {
  sheet('Connect Dropbox', h('div', { class: 'dlg small' },
    h('p', {}, 'Dropbox asks every app to have its own free “app key”. Standlight has no server, so you make your own; files go only between Dropbox and your device.'),
    h('ol', {},
      h('li', {}, 'On a computer, open ', h('b', {}, 'dropbox.com/developers/apps'), ' › ', h('b', {}, 'Create app'), '.'),
      h('li', {}, 'Choose ', h('b', {}, 'Scoped access'), ' › ', h('b', {}, 'Full Dropbox'), ' (needed to read folders other people share with you), and give it any name, such as “Standlight” plus your initials.'),
      h('li', {}, h('b', {}, 'Permissions'), ' tab: tick ', h('b', {}, 'files.metadata.read'), ', ', h('b', {}, 'files.content.read'), ' and ', h('b', {}, 'sharing.read'), ', then Submit.'),
      h('li', {}, h('b', {}, 'Settings'), ' tab: under OAuth 2 › Redirect URIs add this exact address:', redirectCode(), 'and set ', h('b', {}, 'Allow public clients (Implicit Grant & PKCE)'), ' to Allow.'),
      h('li', {}, 'Copy the ', h('b', {}, 'App key'), ' (not the secret) into Settings › Dropbox app key.')),
    h('p', { class: 'muted' }, 'Then in Shared Hubs › Subscribe, paste the folder’s normal Dropbox share link. The first sync asks you to sign in to Dropbox. Standlight only reads; it never changes anything in Dropbox.')), { size: 'medium' });
}
function onedriveHelp() {
  sheet('Connect OneDrive', h('div', { class: 'dlg small' },
    h('p', {}, 'Microsoft now requires a sign-in even for “anyone with the link” folders, so Standlight needs its own free app registration. It’s free with a personal Microsoft account.'),
    h('ol', {},
      h('li', {}, 'On a computer, open ', h('b', {}, 'portal.azure.com'), ' › ', h('b', {}, 'Microsoft Entra ID'), ' › ', h('b', {}, 'App registrations'), ' › ', h('b', {}, 'New registration'), '.'),
      h('li', {}, 'Any name. Supported account types: ', h('b', {}, 'Accounts in any organizational directory and personal Microsoft accounts'), '.'),
      h('li', {}, 'Redirect URI: platform ', h('b', {}, 'Single-page application (SPA)'), ', address:', redirectCode()),
      h('li', {}, 'Register, then ', h('b', {}, 'API permissions'), ' › Add › Microsoft Graph › Delegated › ', h('b', {}, 'Files.Read.All'), '.'),
      h('li', {}, 'Copy the ', h('b', {}, 'Application (client) ID'), ' into Settings › OneDrive client ID.')),
    h('p', { class: 'muted' }, 'Then in Shared Hubs › Subscribe, paste the folder’s OneDrive share link. The first sync asks you to sign in. Standlight only reads; it never changes anything in OneDrive.')), { size: 'medium' });
}

function shortcuts() {
  const rows = [['→ ↓ Space PageDown', 'Next page'], ['← ↑ PageUp', 'Previous page'], ['Home / End', 'First / last page'], ['G', 'Go to page'], ['O', 'Page overview (all pages)'], ['B', 'Bookmark this page'], ['F', 'Flag page / toggle favorite'], ['A', 'Annotate'], ['⌘Z / ⇧⌘Z', 'Undo / redo ink'], ['M', 'Metronome'], ['T', 'Tuner'], ['D', 'Drone'], ['N / P', 'Next / previous piece in setlist'], ['S', 'Quick switcher'], ['H', 'Hide/show bars'], ['⌘K', 'Search everything'], ['Esc', 'Close / back']];
  sheet('Keyboard Shortcuts', h('table', { class: 'kbd-table' }, rows.map(([k, v]) => h('tr', {}, h('td', {}, h('kbd', {}, k)), h('td', {}, v)))), { size: 'small' });
}

async function clearCaches() {
  const { makeThumb } = await import('./pdf.js');
  const { saveScore } = await import('./db.js');
  const list = [...state.scores.values()].filter(s => !s.deletedAt);
  toast(`Rebuilding ${list.length} thumbnails…`);
  for (const s of list) { try { s.thumb = await makeThumb(s, s.pages?.[0]); await saveScore(s); } catch (e) { console.warn(e); } }
  toast('Thumbnails rebuilt');
}
async function eraseAll() {
  if (!await confirmDlg('Erase the whole library, setlists, annotations and settings from this device? This cannot be undone.', { danger: true, ok: 'Erase Everything', title: 'Erase everything?' })) return;
  const last = state.settings.lastBackup;
  if (!await confirmDlg(`Last backup made on this device: ${last ? fmtAgo(last) : 'none'}. Erasing can’t be undone.`, { danger: true, ok: 'Yes, erase', title: 'Erase everything?' })) return;
  for (const st of ['files', 'scores', 'bookmarks', 'setlists', 'folders', 'annotations', 'hubs', 'sessions', 'goals', 'journal', 'settings', 'snapshots']) await db.clear(st);
  location.reload();
}
