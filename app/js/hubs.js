// Shared Hubs: subscribe to a library someone else maintains (a teacher, section leader, band
// librarian). One person updates the hub; everyone's Standlight picks up new/changed/removed parts
// automatically. Your own annotations on hub scores are kept across updates.
//
// A hub is either:
//   • a URL to a hub.json manifest (GitHub, GitHub Pages, Netlify, any static host with CORS), or
//   • a public Google Drive folder link (subfolders become folders).
// hub.json: { "name", "notes", "items": [{ "path": "Etudes/Kreutzer", "title", "composers": [], "file": "Etudes/Kreutzer/No2.pdf", "version": "sha-or-date", "tags": [] }],
//             "setlists": [{ "title", "items": ["Etudes/Kreutzer/No2.pdf", …] }] }
import { state, saveHub, saveScore, saveSetlist, putFile, db, uid, notify } from './db.js';
import { h, icon, btn, sheet, toast, promptDlg, confirmDlg, fmtAgo, cleanPath, joinPath, saveFile, menu, baseName, count } from './util.js';
import { addPdf, progressUI } from './importer.js';
import { defaultPages, loadDocFromData, inspectPdf, makeThumb, forgetDoc } from './pdf.js';
import { scoresIn, sortScores } from './model.js';

const HUB_ROOT = 'Hubs';

export async function renderHubs(content, top) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Shared Hubs', actions: [btn('Subscribe', () => subscribeFlow(), { icon: 'plus', class: 'sm primary' })] });
  const hubs = Array.from(state.hubs.values());
  content.replaceChildren(
    h('div', { class: 'banner' }, icon('hub', 28), h('div', {}, h('b', {}, 'One library, kept in sync for everyone. '),
      'A teacher, section leader or band librarian keeps a hub up to date; everyone who subscribes gets new parts, corrections and setlists automatically — no more emailing PDFs. Your own markings stay on your copy.')),
    hubs.length ? h('div', { class: 'list' }, hubs.map(hb => h('div', { class: 'lrow', onclick: () => import('./app.js').then(a => a.go({ name: 'hub', id: hb.id })) },
      icon('hub', 22), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, hb.name), h('div', { class: 'sub' }, `${count(scoresIn(hubFolder(hb), true).length, 'score')} · synced ${fmtAgo(hb.lastSync)}` + (hb.error ? ' · ⚠︎ ' + hb.error : ''))),
      btn('Sync', e => { e.stopPropagation(); syncHub(hb, true); }, { class: 'sm', icon: 'sync' })))) : null,
    h('div', { class: 'section-h' }, 'Join a hub'),
    h('div', { class: 'row gap wrap' }, btn('Subscribe with a link', () => subscribeFlow(), { icon: 'link', class: 'primary' })),
    h('div', { class: 'section-h' }, 'Run your own hub'),
    h('p', { class: 'small muted' }, 'Easiest: put PDFs in a Google Drive, Dropbox or OneDrive folder (subfolders become folders), share it, and send members the folder link. Changes you make there reach everyone on their next sync. Or long-press any folder › “Share as Hub…” to package it with a hub.json for Google Drive, GitHub or any website. Dropbox and OneDrive need a one-time free key: Settings › Dropbox & OneDrive.'),
    btn('Create hub from a folder…', () => L.pickFolder('Folder to share as a hub', f => publishHubFlow(f)), { icon: 'export' }));
}

function hubFolder(hb) { return joinPath(HUB_ROOT, hb.folderName || hb.name); }

export async function renderHub(content, top, r) {
  const hb = state.hubs.get(r.id);
  const L = await import('./library.js');
  if (!hb) return import('./app.js').then(a => a.go({ name: 'hubs' }, { replace: true }));
  L.topbar(top, { title: hb.name, actions: [btn('Sync now', () => syncHub(hb, true), { icon: 'sync', class: 'sm primary' }), btn('More', e => menu(e.currentTarget, [
    { label: 'Pin as Hub', icon: 'pin', fn: () => L.pin({ type: 'hub', ref: hb.id, title: hb.name }) },
    { label: 'Open Folder', icon: 'folder', fn: () => import('./app.js').then(a => a.go({ name: 'folder', path: hubFolder(hb) })) },
    { label: hb.auto === false ? 'Turn On Auto-sync' : 'Turn Off Auto-sync', icon: 'clock', fn: async () => { hb.auto = hb.auto === false; await saveHub(hb); } },
    { label: 'Copy Link', icon: 'link', fn: () => navigator.clipboard.writeText(hb.url).then(() => toast('Link copied')) },
    { label: 'Leave Hub…', icon: 'trash', danger: true, fn: () => leaveHub(hb) },
  ]), { icon: 'more', iconOnly: true, class: 'ghost' })] });
  const scores = sortScores(scoresIn(hubFolder(hb), true), 'title');
  const setlists = Array.from(state.setlists.values()).filter(s => s.hubId === hb.id);
  content.replaceChildren(
    hb.notes ? h('div', { class: 'banner' }, icon('info'), h('div', { style: { whiteSpace: 'pre-wrap' } }, hb.notes)) : null,
    h('div', { class: 'small muted' }, `${({ drive: 'Google Drive folder', dropbox: 'Dropbox folder', onedrive: 'OneDrive folder' })[hb.kind] || 'Web hub'} · last synced ${fmtAgo(hb.lastSync)}` + (hb.lastChanges ? ` · ${hb.lastChanges}` : '') + (hb.error ? ` · ⚠︎ ${hb.error}` : '')),
    setlists.length ? [h('div', { class: 'section-h' }, 'Setlists from this hub'), h('div', { class: 'list' }, setlists.map(sl => h('div', { class: 'lrow', onclick: () => L.playSetlist(sl) }, icon('setlist', 20), h('div', { class: 'grow ttl' }, sl.title), icon('play', 16))))] : null,
    h('div', { class: 'section-h' }, 'Scores'),
    L.collection(scores, { showPath: true }) || h('p', { class: 'muted' }, 'Nothing synced yet. Tap “Sync now”.'));
}

export async function subscribeFlow() {
  const url = await promptDlg('Hub link', { placeholder: 'Google Drive, Dropbox or OneDrive folder link, or https://…/hub.json' });
  if (!url) return;
  return subscribeTo(url.trim());
}
export async function subscribeTo(url) {
  const drive = url.match(/drive\.google\.com\/(?:drive\/(?:u\/\d+\/)?folders\/|open\?id=)([\w-]+)/);
  const C = await import('./cloudhubs.js'); const cloud = C.detectLink(url);
  if (!drive && !cloud && !/^https:\/\//i.test(url)) return toast('That doesn’t look like a folder link. Paste a Google Drive, Dropbox or OneDrive shared-folder link, or a hub.json address.', 6000);
  const hb = { id: uid('h_'), url, kind: drive ? 'drive' : cloud || 'url', driveId: drive?.[1], name: 'New Hub', items: {}, lastSync: 0, auto: true, createdAt: Date.now() };
  if (cloud && !C.hasToken(cloud)) return C.startSignIn(cloud, { action: 'subscribe', url }).catch(e => toast(e.message, 6000));
  try {
    await syncHub(hb, true, true);
    toast('Subscribed to ' + hb.name);
    import('./app.js').then(a => a.go({ name: 'hub', id: hb.id }));
  } catch (e) { toast('Could not load hub: ' + e.message, 6000); }
}

// Fetch remote listing → [{key, path, title, version, fetch(): Promise<ArrayBuffer>, meta}]
async function remoteListing(hb, interactive = false) {
  if (hb.kind === 'dropbox' || hb.kind === 'onedrive') {
    const C = await import('./cloudhubs.js');
    const r = await C.cloudListing(hb, interactive);
    hb.name = hb.name === 'New Hub' ? r.name : hb.name;
    return { items: r.items };
  }
  if (hb.kind === 'drive') {
    const D = await import('./drive.js');
    const { name, files } = await D.listPublicTree(hb.driveId);
    hb.name = hb.name === 'New Hub' ? name : hb.name;
    return { items: files.filter(f => /pdf$/i.test(f.mimeType) || /\.pdf$/i.test(f.name)).map(f => ({ key: f.id, path: f.path, title: f.name.replace(/\.pdf$/i, ''), file: f.name, version: f.md5Checksum || f.modifiedTime, fetch: () => D.downloadPublic(f.id) })), setlists: [], notes: '' };
  }
  const res = await fetch(hb.url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const m = await res.json();
  hb.name = (typeof m.name === 'string' && m.name.trim().slice(0, 80)) || hb.name;
  const base = new URL(hb.url, location.href);
  return {
    notes: typeof m.notes === 'string' ? m.notes.slice(0, 2000) : '',
    setlists: Array.isArray(m.setlists) ? m.setlists.filter(x => x && typeof x === 'object') : [],
    items: (Array.isArray(m.items) ? m.items : []).filter(it => it && typeof it.file === 'string' && it.file.length < 500).map(it => ({ key: it.file, path: cleanPath(it.path ?? it.file.split('/').slice(0, -1).join('/')), title: it.title, file: it.file, version: it.version || it.sha || it.updated || '', meta: it, fetch: async () => { const r = await fetch(new URL(it.url || encodeURI(it.file), base), { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + it.file); return r.arrayBuffer(); } })),
  };
}

export async function syncHub(hb, verbose = false, isNew = false) {
  const ui = verbose ? progressUI('Syncing ' + hb.name) : null;
  try {
    const remote = await remoteListing(hb, verbose);
    hb.folderName = hb.folderName || hb.name.replace(/\//g, '-');
    hb.notes = remote.notes;
    hb.items = hb.items || {};
    const seen = new Set();
    let added = 0, updated = 0, removed = 0, i = 0;
    for (const it of remote.items) {
      i++; ui && ui.set(i, remote.items.length, it.title || it.file);
      seen.add(it.key);
      const local = hb.items[it.key];
      const score = local && state.scores.get(local.scoreId);
      const path = joinPath(hubFolder(hb), it.path);
      // hub.json comes from someone else: only accept plain text / numbers of sane length
      const S = v => typeof v === 'string' ? v.slice(0, 200) : '', A = v => Array.isArray(v) ? v.filter(x => typeof x === 'string').map(x => x.slice(0, 100)).slice(0, 30) : null, m = it.meta || {};
      const meta = { title: S(it.title) || baseName(it.file).replace(/\.pdf$/i, ''), ...(A(m.composers) ? { composers: A(m.composers) } : {}), ...(A(m.tags) ? { tags: A(m.tags) } : {}), ...(A(m.genres) ? { genres: A(m.genres) } : {}), ...(S(m.key) ? { key: S(m.key) } : {}), ...(Number.isFinite(+m.bpm) && +m.bpm > 0 && +m.bpm < 1000 ? { bpm: +m.bpm } : {}) };
      if (score && local.version === it.version && it.version) {
        if (score.path !== path) { score.path = path; await saveScore(score); }
        if (score.deletedAt) { /* user deleted it locally — respect that */ }
        continue;
      }
      const buf = await it.fetch();
      if (score) {
        // update file in place; keep score id so annotations/bookmarks/setlists survive
        const doc = await loadDocFromData(new Uint8Array(buf.slice(0)));
        const info = await inspectPdf(doc); doc.destroy();
        const oldFile = score.fileId;
        score.fileId = await putFile(new Blob([buf], { type: 'application/pdf' }), it.file);
        forgetDoc(oldFile); await db.del('files', oldFile);
        if (info.pageCount !== score.pageCount) { score.pageCount = info.pageCount; score.pages = defaultPages(info.pageCount); }
        Object.assign(score, meta, { path });
        score.thumb = await makeThumb(score, score.pages[0]);
        score.hub = { hubId: hb.id, remote: it.key, updatedAt: Date.now() };
        await saveScore(score); updated++;
        hb.items[it.key] = { scoreId: score.id, version: it.version };
      } else {
        const r = await addPdf(buf, { name: baseName(it.file) || 'score.pdf', path, meta, dedupe: false, source: hb.url });
        r.score.hub = { hubId: hb.id, remote: it.key, updatedAt: Date.now() };
        await saveScore(r.score); added++;
        hb.items[it.key] = { scoreId: r.score.id, version: it.version };
      }
    }
    for (const [key, local] of Object.entries(hb.items)) {
      if (seen.has(key)) continue;
      const s = state.scores.get(local.scoreId);
      if (s && !s.deletedAt) { s.deletedAt = Date.now(); await saveScore(s); removed++; }
      delete hb.items[key];
    }
    // setlists
    for (const rs of remote.setlists || []) {
      let sl = Array.from(state.setlists.values()).find(s => s.hubId === hb.id && s.hubTitle === rs.title);
      if (!sl) sl = { id: uid('l_'), title: rs.title, folder: joinPath(HUB_ROOT, hb.folderName), hubId: hb.id, hubTitle: rs.title, items: [], createdAt: Date.now() };
      sl.items = (rs.items || []).map(ref => { const loc = hb.items[ref]; return loc ? { type: 'score', id: loc.scoreId } : { type: 'placeholder', title: baseName(ref).replace(/\.pdf$/i, '') }; });
      await saveSetlist(sl);
    }
    hb.lastSync = Date.now(); hb.error = '';
    hb.lastChanges = (added || updated || removed) ? `${added} new, ${updated} updated, ${removed} removed` : 'up to date';
    await saveHub(hb);
    ui && ui.done(hb.lastChanges);
    if (!verbose && (added || updated || removed)) toast(`Hub “${hb.name}”: ${hb.lastChanges}`, 5000);
  } catch (e) {
    if (e.name !== 'NeedSignIn') console.error(e);
    hb.error = e.message || String(e);
    if (!isNew) await saveHub(hb);
    ui && (ui.log(hb.error, 'err'), ui.done('Sync failed'));
    if (isNew) throw e;
  }
}

export async function autoSyncHubs() {
  if (!navigator.onLine) return;
  for (const hb of state.hubs.values()) if (hb.auto !== false && Date.now() - (hb.lastSync || 0) > 3600e3) {
    try {
      await syncHub(hb, false);
      if (hb.lastChanges && !/^0 new, 0 updated, 0 removed/.test(hb.lastChanges)) toast(`${hb.name}: ${hb.lastChanges}`, 6000, { label: 'View', fn: () => import('./app.js').then(a => a.go({ name: 'hub', id: hb.id })) });
    } catch (e) { if (!/sign in/i.test(e.message)) console.warn('hub sync', e); }
  }
}

async function leaveHub(hb) {
  const n = scoresIn(hubFolder(hb), true).length;
  const choice = await new Promise(res => menu(null, [
    { label: `Leave and delete its ${count(n, 'score')}`, icon: 'trash', danger: true, fn: () => res('delete') },
    { label: 'Leave but keep the scores as my own', icon: 'folder', fn: () => res('keep') },
    { label: 'Cancel', fn: () => res(null) },
  ], { title: 'Leave ' + hb.name + '?' }));
  if (!choice) return;
  for (const s of state.scores.values()) if (s.hub?.hubId === hb.id) { if (choice === 'delete') s.deletedAt = Date.now(); s.hub = null; await saveScore(s); }
  for (const sl of Array.from(state.setlists.values())) if (sl.hubId === hb.id) { delete sl.hubId; await saveSetlist(sl); }
  state.hubs.delete(hb.id); await db.del('hubs', hb.id); notify('hubs');
  import('./app.js').then(a => a.go({ name: 'hubs' }, { replace: true }));
}

// ---------- Publishing ----------
export async function publishHubFlow(folder) {
  const scores = scoresIn(folder, true);
  if (!scores.length) return toast('That folder is empty');
  const name = await promptDlg('Hub name', { value: baseName(folder) });
  if (!name) return;
  const notes = await promptDlg('Message for members (optional)', { multiline: true, placeholder: 'e.g. Concert Dec 14 — bring the Brahms. New bowings in mvt 2.' });
  const ann = await confirmDlg('Include your annotations (flattened into the PDFs)? Members will see your markings, e.g. bowings or cuts.', { ok: 'Include markings', title: 'Markings' });
  const { buildPdf } = await import('./export.js');
  const ui = progressUI('Packaging hub');
  const files = {}; const items = [];
  const setlists = Array.from(state.setlists.values()).filter(sl => (sl.items || []).some(it => it.type === 'score' && scores.some(s => s.id === it.id)));
  let i = 0;
  const fileFor = new Map();
  for (const s of scores) {
    i++; ui.set(i, scores.length, s.title);
    const rel = cleanPath(s.path).slice(cleanPath(folder).length).replace(/^\//, '');
    let file = joinPath(rel, s.title.replace(/[\\/:*?"<>|]+/g, '-') + '.pdf');
    while (files[file]) file = file.replace(/\.pdf$/, '-2.pdf');
    const bytes = ann ? await buildPdf(s, { annotations: true }) : new Uint8Array(await (await (await import('./db.js')).getFileBlob(s.fileId)).arrayBuffer());
    files[file] = [bytes, { level: 0 }];
    const ver = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))).slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
    items.push({ path: rel, file, title: s.title, composers: s.composers, genres: s.genres, tags: s.tags, key: s.key, bpm: s.bpm || undefined, version: ver });
    fileFor.set(s.id, file);
  }
  const manifest = { name, notes: notes || '', updated: new Date().toISOString(), generator: 'Standlight', items, setlists: setlists.map(sl => ({ title: sl.title, items: sl.items.filter(it => it.type === 'score' && fileFor.has(it.id)).map(it => fileFor.get(it.id)) })) };
  files['hub.json'] = [window.fflate.strToU8(JSON.stringify(manifest, null, 2)), { level: 6 }];
  files['README.txt'] = [window.fflate.strToU8(`Standlight Hub: ${name}\n\nPublish the CONTENTS of this folder to any website that allows cross-origin requests, e.g.:\n • GitHub: create a public repo, upload everything, then share https://raw.githubusercontent.com/<you>/<repo>/main/hub.json\n • Netlify Drop (app.netlify.com/drop): drag the folder, share https://<site>.netlify.app/hub.json\n\nOr upload the PDFs (keeping subfolders) to a Google Drive folder shared as “Anyone with the link” and share that folder link.\n\nMembers: Standlight › Shared Hubs › Subscribe, paste the link.\nTo update: change the folder in Standlight, Share as Hub again, and re-upload. Everyone syncs automatically.\n`), { level: 6 }];
  const zip = window.fflate.zipSync(files);
  ui.done('Hub package ready');
  const opts = sheet('Publish “' + name + '”', h('div', { class: 'dlg' },
    h('p', {}, `${count(items.length, 'score')} packaged.`),
    h('div', { class: 'group' },
      h('div', { class: 'gi click', onclick: () => saveFile(new Blob([zip], { type: 'application/zip' }), name + ' (hub).zip') }, icon('zip'), h('div', { class: 'grow' }, h('b', {}, 'Save hub package (.zip)'), h('div', { class: 'small muted' }, 'Upload its contents to GitHub, Netlify or any web host; share the hub.json link.'))),
      state.settings.driveClientId ? h('div', { class: 'gi click', onclick: async () => { opts.close(); const D = await import('./drive.js'); await D.publishFolderToDrive(name, files); } }, icon('drive'), h('div', { class: 'grow' }, h('b', {}, 'Publish to Google Drive'), h('div', { class: 'small muted' }, 'Creates/updates a Drive folder and makes it viewable by link.'))) : null)), { size: 'small' });
}
