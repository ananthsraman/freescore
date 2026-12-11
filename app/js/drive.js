// Google Drive: browse and import files or whole folder trees (keeping paths), back up directly,
// publish/sync hubs. Uses Google Identity Services (OAuth token) + Drive REST v3.
// Needs a free OAuth Client ID (and API key for public hubs) — see Settings › Google Drive.
import { state, setSetting, scoreFileIds } from './db.js';
import { h, icon, btn, toast, sheet, promptDlg, joinPath, cleanPath } from './util.js';
import { addPdf, importItems, progressUI } from './importer.js';

const API = 'https://www.googleapis.com/drive/v3';
const SCOPES = 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file';
let token = null, tokenExp = 0, gisLoaded = null;

function loadGis() {
  if (gisLoaded) return gisLoaded;
  gisLoaded = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = () => { gisLoaded = null; rej(new Error('Could not reach Google (offline?)')); }; document.head.append(s); });
  return gisLoaded;
}
export async function signIn(prompt = '') {
  if (token && Date.now() < tokenExp - 60000) return token;
  if (!state.settings.driveClientId) throw new Error('Google Drive isn’t set up yet (Settings › Google Drive)');
  await loadGis();
  return new Promise((res, rej) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: state.settings.driveClientId, scope: SCOPES, prompt,
      callback: r => { if (r.error) return rej(new Error(r.error_description || r.error)); token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000; res(token); },
      error_callback: e => rej(new Error(e.message || e.type || 'Sign-in canceled')),
    });
    client.requestAccessToken();
  });
}
async function api(path, opts = {}, auth = true) {
  const url = new URL(path.startsWith('http') ? path : API + path);
  const headers = { ...(opts.headers || {}) };
  if (auth && token) headers.Authorization = 'Bearer ' + token;
  else if (state.settings.driveApiKey) url.searchParams.set('key', state.settings.driveApiKey);
  const r = await fetch(url, { ...opts, headers });
  if (r.status === 401 && auth) { token = null; await signIn(); return api(path, opts, auth); }
  if (!r.ok) { let m = 'HTTP ' + r.status; try { m = (await r.json()).error.message; } catch { } throw new Error(m); }
  return opts.raw ? r : r.json();
}
async function listChildren(folderId, auth = true) {
  const out = []; let pageToken = '';
  do {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const r = await api(`/files?q=${q}&pageSize=1000&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,md5Checksum,shortcutDetails)&supportsAllDrives=true&includeItemsFromAllDrives=true&orderBy=folder,name${pageToken ? '&pageToken=' + pageToken : ''}`, {}, auth);
    out.push(...r.files); pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}
const isFolder = f => f.mimeType === 'application/vnd.google-apps.folder';
const importable = f => /\.(pdf|png|jpe?g|heic|txt|zip|4sb|4sc|4ss|standlight|freescore|csv|musicxml|mxl|xml|cho|chordpro)$/i.test(f.name) || f.mimeType === 'application/pdf';

async function walk(folderId, base, auth, out, onStep) {
  for (const f of await listChildren(folderId, auth)) {
    if (isFolder(f)) await walk(f.id, joinPath(base, f.name), auth, out, onStep);
    else if (importable(f)) { out.push({ ...f, path: base }); onStep && onStep(out.length); }
  }
  return out;
}
async function download(id, auth = true) { const r = await api(`/files/${id}?alt=media&supportsAllDrives=true`, { raw: true }, auth); return r.arrayBuffer(); }

// Public (link-shared) folder, used by Drive hubs. Uses the token if signed in, else the API key.
export async function listPublicTree(folderId) {
  const auth = !!token;
  if (!auth && !state.settings.driveApiKey) { await signIn(); }
  const meta = await api(`/files/${folderId}?fields=name&supportsAllDrives=true`, {}, !!token);
  const files = await walk(folderId, '', !!token, []);
  return { name: meta.name, files };
}
export const downloadPublic = id => download(id, !!token);

// ---------- Browser page ----------
export async function renderDrive(content, top) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Google Drive' });
  if (!state.settings.driveClientId) {
    content.replaceChildren(h('div', { class: 'banner' }, icon('drive', 28), h('div', {}, h('b', {}, 'Two ways to use Google Drive')),),
      h('div', { class: 'group' },
        h('div', { class: 'gi' }, h('div', {}, h('b', {}, '1. No setup: the Files picker'), h('p', { class: 'small muted' }, 'Install the Google Drive app on your iPad. Then Import › Files (or “A Whole Folder”) shows Google Drive as a location — pick files, or a folder to keep its structure. Works today.'),
          btn('Import from Files…', () => L.importSheet(''), { class: 'primary sm' }))),
        h('div', { class: 'gi' }, h('div', {}, h('b', {}, '2. Direct connection (browse, import whole folder trees, back up, hubs)'), h('p', { class: 'small muted' }, 'Needs a free Google Cloud OAuth Client ID (5 minutes, once). Instructions are in Settings › Google Drive and in the README.'),
          btn('Set up in Settings', () => import('./app.js').then(a => a.go({ name: 'settings' })), { class: 'sm' })))));
    return;
  }
  let stack = [{ id: 'root', name: 'My Drive' }];
  const sel = new Map();
  const list = h('div', { class: 'list' });
  const crumbs = h('div', { class: 'row gap wrap small' });
  const bar = h('div', { class: 'toolbar2' });
  const load = async () => {
    const cur = stack[stack.length - 1];
    crumbs.replaceChildren(...stack.map((s, i) => h('button', { class: 'btn sm ghost', onclick: () => { stack = stack.slice(0, i + 1); load(); } }, s.name)));
    list.replaceChildren(h('div', { class: 'lrow muted' }, 'Loading…'));
    try {
      await signIn();
      let files;
      if (cur.id === 'shared') files = (await api(`/files?q=${encodeURIComponent('sharedWithMe = true and trashed = false')}&pageSize=500&fields=files(id,name,mimeType,size,modifiedTime)`)).files;
      else if (cur.id === 'drives') files = (await api('/drives?pageSize=100')).drives.map(d => ({ ...d, mimeType: 'application/vnd.google-apps.folder' }));
      else files = await listChildren(cur.id);
      const rows = files.filter(f => isFolder(f) || importable(f)).map(f => {
        const chk = h('input', { type: 'checkbox', checked: sel.has(f.id), onclick: e => { e.stopPropagation(); e.target.checked ? sel.set(f.id, f) : sel.delete(f.id); drawBar(); } });
        return h('div', { class: 'lrow', onclick: () => { if (isFolder(f)) { stack.push({ id: f.id, name: f.name }); load(); } else { chk.checked = !chk.checked; chk.checked ? sel.set(f.id, f) : sel.delete(f.id); drawBar(); } } },
          chk, icon(isFolder(f) ? 'folder' : 'pages', 20), h('div', { class: 'grow' }, h('div', { class: 'ttl ellipsis' }, f.name), h('div', { class: 'sub' }, isFolder(f) ? 'Folder' : (f.size ? Math.round(f.size / 1024) + ' KB' : ''))), isFolder(f) ? icon('fwd', 16) : null);
      });
      if (stack.length === 1) rows.unshift(
        h('div', { class: 'lrow', onclick: () => { stack.push({ id: 'shared', name: 'Shared with me' }); load(); } }, h('span', { style: { width: '20px' } }), icon('hub', 20), h('div', { class: 'grow ttl' }, 'Shared with me'), icon('fwd', 16)),
        h('div', { class: 'lrow', onclick: () => { stack.push({ id: 'drives', name: 'Shared drives' }); load(); } }, h('span', { style: { width: '20px' } }), icon('drive', 20), h('div', { class: 'grow ttl' }, 'Shared drives'), icon('fwd', 16)));
      list.replaceChildren(...(rows.length ? rows : [h('div', { class: 'lrow muted' }, 'No music files here')]));
    } catch (e) { list.replaceChildren(h('div', { class: 'lrow' }, '⚠︎ ' + e.message, btn('Sign in', () => { token = null; signIn('consent').then(load); }, { class: 'sm' }))); }
    drawBar();
  };
  const drawBar = () => {
    const cur = stack[stack.length - 1];
    bar.replaceChildren(
      h('span', { class: 'small muted grow' }, sel.size ? `${sel.size} selected (folders import with all subfolders)` : 'Tick files or folders to import'),
      btn('Import Selected', () => importSelected([...sel.values()]).then(() => { sel.clear(); load(); }), { class: 'primary sm', disabled: !sel.size, icon: 'import' }),
      !['root', 'shared', 'drives'].includes(cur.id) ? btn('Import This Whole Folder', () => importSelected([{ id: cur.id, name: cur.name, mimeType: 'application/vnd.google-apps.folder' }]), { class: 'sm', icon: 'folder' }) : null,
      !['root', 'shared', 'drives'].includes(cur.id) ? btn('Subscribe as Hub', async () => { const hb = { id: (await import('./db.js')).uid('h_'), url: 'https://drive.google.com/drive/folders/' + cur.id, kind: 'drive', driveId: cur.id, name: cur.name, items: {}, auto: true }; const H = await import('./hubs.js'); await H.syncHub(hb, true, true); toast('Hub added — it stays in sync with this Drive folder'); }, { class: 'sm', icon: 'hub' }) : null);
  };
  async function importSelected(items) {
    const L2 = await import('./library.js');
    const dest = await new Promise(res => L2.pickFolder('Import into…', res));
    const ui = progressUI('Google Drive');
    const all = [];
    for (const it of items) {
      if (isFolder(it)) { ui.set(0, 1, 'Scanning ' + it.name + '…'); await walk(it.id, it.name, true, all, n => ui.set(0, 1, `Found ${n} files…`)); }
      else all.push({ ...it, path: '' });
    }
    let i = 0, added = 0;
    for (const f of all) {
      if (ui.cancelled) break;
      i++; ui.set(i, all.length, `${i}/${all.length} · ${f.name}`);
      try {
        const buf = await download(f.id);
        if (/\.pdf$/i.test(f.name) || f.mimeType === 'application/pdf') { const r = await addPdf(buf, { name: f.name, path: joinPath(dest, f.path), source: 'drive:' + f.id }); if (!r.duplicate) added++; }
        else { ui.close(); await importItems([{ file: new File([buf], f.name), rel: f.path }], dest, { silent: true }); added++; }
      } catch (e) { ui.log(`${f.name}: ${e.message}`, 'err'); }
    }
    ui.done(`Imported ${added} files with their folder structure`);
  }
  content.replaceChildren(crumbs, bar, list);
  load();
}

// ---------- Uploads (backup / publish) ----------
async function findFolder(name, parent) {
  const q = encodeURIComponent(`name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and '${parent}' in parents and trashed = false`);
  const r = await api(`/files?q=${q}&fields=files(id)`);
  return r.files[0]?.id;
}
// The app was called freeScore before; keep using a Drive folder made under that name, so sync and backups carry on.
export const legacyName = name => name.replace(/^Standlight\b/, 'freeScore');
async function ensureFolder(name, parent = 'root') {
  const id = await findFolder(name, parent) || (legacyName(name) !== name && await findFolder(legacyName(name), parent));
  if (id) return id;
  const c = await api('/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parent] }) });
  return c.id;
}
async function uploadFile(blob, name, parent, mime = 'application/octet-stream', existingId = null) {
  const init = await fetch(`https://www.googleapis.com/upload/drive/v3/files${existingId ? '/' + existingId : ''}?uploadType=resumable&supportsAllDrives=true`, {
    method: existingId ? 'PATCH' : 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime },
    body: JSON.stringify(existingId ? { name } : { name, parents: [parent] }),
  });
  if (!init.ok) throw new Error('Upload init failed: HTTP ' + init.status);
  const loc = init.headers.get('Location');
  const put = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': mime }, body: blob });
  if (!put.ok) throw new Error('Upload failed: HTTP ' + put.status);
  return put.json();
}
export async function uploadToDrive(blob, name) {
  await signIn();
  const folder = await ensureFolder('Standlight Backups');
  toast('Uploading to Google Drive…', 4000);
  await uploadFile(blob, name, folder, 'application/zip');
  toast('Backup uploaded to Drive › Standlight Backups ✓', 5000);
}
export async function publishFolderToDrive(name, files) {
  await signIn();
  const ui = progressUI('Publishing to Drive');
  const root = await ensureFolder('Standlight Hub - ' + name);
  const folderIds = new Map([['', root]]);
  const getFolder = async p => {
    p = cleanPath(p); if (folderIds.has(p)) return folderIds.get(p);
    const parts = p.split('/'); const parent = await getFolder(parts.slice(0, -1).join('/'));
    const id = await ensureFolder(parts[parts.length - 1], parent); folderIds.set(p, id); return id;
  };
  const entries = Object.entries(files).filter(([k]) => k.endsWith('.pdf'));
  let i = 0;
  for (const [path, [bytes]] of entries) {
    i++; ui.set(i, entries.length, path);
    const parts = path.split('/'); const fname = parts.pop();
    const parent = await getFolder(parts.join('/'));
    const q = encodeURIComponent(`name = '${fname.replace(/'/g, "\\'")}' and '${parent}' in parents and trashed = false`);
    const ex = (await api(`/files?q=${q}&fields=files(id)`)).files[0];
    await uploadFile(new Blob([bytes], { type: 'application/pdf' }), fname, parent, 'application/pdf', ex?.id);
  }
  try { await api(`/files/${root}/permissions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }) }); } catch (e) { ui.log('Could not make the folder public: ' + e.message + ' — share it manually in Drive.', 'err'); }
  const link = 'https://drive.google.com/drive/folders/' + root;
  ui.done('Published');
  sheet('Hub Published', h('div', { class: 'dlg' }, h('p', {}, 'Send this link to your members. They choose Shared Hubs › Subscribe and paste it:'), h('div', { class: 'code' }, link),
    btn('Copy Link', () => navigator.clipboard.writeText(link).then(() => toast('Copied')), { class: 'primary' }),
    navigator.share ? btn('Share…', () => navigator.share({ url: link, title: name }).catch(() => { })) : null), { size: 'small' });
}

// ---------- Two-way library sync through the user's own Google Drive ----------
// Drive › "Standlight Sync" holds library.json (all metadata + markings + deletion records) and files/<id>.
// Only files the other side lacks are transferred, so after the first sync it takes seconds.
export async function syncWithDrive() {
  await signIn();
  const S = await import('./sync.js');
  const { db, state } = await import('./db.js');
  const ui = progressUI('Syncing with Google Drive');
  try {
    const root = await ensureFolder('Standlight Sync');
    const filesDir = await ensureFolder('files', root);
    const remoteFiles = new Map((await listChildren(filesDir)).map(f => [f.name, f.id]));
    const libQ = encodeURIComponent(`name = 'library.json' and '${root}' in parents and trashed = false`);
    const lib = (await api(`/files?q=${libQ}&fields=files(id)`)).files[0];
    let stats = { added: 0, updated: 0, deleted: 0, files: 0 };
    if (lib) {
      ui.set(0, 1, 'Downloading library…');
      const remote = JSON.parse(new TextDecoder().decode(await download(lib.id)));
      const typeOf = id => (remote.scores || []).some(s => s.fileId === id) ? 'application/pdf' : '';
      stats = await S.mergeManifest(remote, async id => remoteFiles.has(id) ? new Blob([await download(remoteFiles.get(id))], { type: typeOf(id) }) : null,
        (i, n) => ui.set(i, n, `Downloading files ${i}/${n}`));
    }
    // upload files the cloud doesn't have yet
    const need = new Set();
    for (const s of state.scores.values()) for (const f of scoreFileIds(s)) need.add(f);
    const up = [...need].filter(id => !remoteFiles.has(id));
    let i = 0;
    for (const id of up) {
      i++; ui.set(i, up.length, `Uploading files ${i}/${up.length}`);
      const rec = await db.get('files', id); if (rec) await uploadFile(rec.blob, id, filesDir, rec.blob.type || 'application/octet-stream');
    }
    ui.set(1, 1, 'Uploading library…');
    const man = await S.localManifest();
    await uploadFile(new Blob([JSON.stringify(man)], { type: 'application/json' }), 'library.json', root, 'application/json', lib?.id || null);
    if (!lib) await (await import('./db.js')).setSetting('lastSync', Date.now());
    ui.done(S.describe(stats) + (up.length ? ` · ${up.length} files uploaded` : ''));
    return stats;
  } catch (e) { console.error(e); ui.log(e.message || String(e), 'err'); ui.done('Sync failed — nothing was lost; try again'); throw e; }
}
