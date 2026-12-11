// Dropbox and OneDrive shared folders as Shared Hub sources.
// Paste a normal shared-folder link; Standlight lists its PDFs (subfolders become folders) and keeps them in sync
// exactly like Google Drive hubs. Sign-in is browser-only OAuth with PKCE (no server, no secret). Access tokens
// are kept in memory only — never written to storage — so after the app restarts, the next manual Sync asks to
// sign in again. Only the provider's own API hosts are ever contacted.
import { state } from './db.js';
import { cleanPath } from './util.js';

const MAX_ITEMS = 2000, MAX_DEPTH = 8;
const tokens = { dropbox: null, onedrive: null }; // { value, exp } — memory only
const PENDING = 'fs.oauth'; // sessionStorage: PKCE verifier + state for the one redirect in flight (no tokens)

export const PROVIDERS = {
  dropbox: {
    name: 'Dropbox', setting: 'dropboxAppKey',
    authorize: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token',
    extra: { token_access_type: 'online' },
  },
  onedrive: {
    name: 'OneDrive', setting: 'onedriveClientId',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    extra: { scope: 'Files.Read.All' },
  },
};

// ---------- Link detection ----------
export function detectLink(url) {
  let u; try { u = new URL(String(url).trim()); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase();
  if ((host === 'www.dropbox.com' || host === 'dropbox.com') && /^\/(scl\/fo|sh)\//.test(u.pathname)) return 'dropbox';
  if (host === '1drv.ms' || host === 'onedrive.live.com' || host.endsWith('.sharepoint.com')) return 'onedrive';
  return null;
}

// ---------- Small helpers ----------
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function pkceChallenge(verifier) { return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))); }
const randomString = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const redirectUri = () => location.origin + location.pathname.replace(/[^/]*$/, '');
// Graph "shares" id: u! + unpadded base64url of the sharing URL
export const encodeShare = url => 'u!' + b64url(new TextEncoder().encode(url));
// Dropbox-API-Arg must be ASCII: escape everything else as \uXXXX
export const dropboxArg = obj => JSON.stringify(obj).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
// A file or folder name from someone else's share: no path tricks, no control characters, sane length
export function safeName(n) {
  const s = String(typeof n === 'string' ? n : '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]/g, '-').trim();
  return (s === '.' || s === '..' ? '' : s).slice(0, 150);
}
function allowedHost(url, hosts) {
  let u; try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && hosts.some(h => h.startsWith('.') ? u.hostname.endsWith(h) : u.hostname === h);
}

// ---------- Sign-in (redirect + PKCE) ----------
export const hasToken = p => !!(tokens[p] && Date.now() < tokens[p].exp - 60000);
export function _setTokenForTests(p, value, ttl = 3600) { tokens[p] = value ? { value, exp: Date.now() + ttl * 1000 } : null; }
export class NeedSignIn extends Error { constructor(p) { super(`Not signed in to ${PROVIDERS[p].name}. Sync opens the sign-in.`); this.name = 'NeedSignIn'; this.provider = p; } }

export async function startSignIn(p, resume) {
  const P = PROVIDERS[p], id = state.settings[P.setting];
  if (!id) throw new Error(`${P.name} isn’t set up yet (Settings › Dropbox & OneDrive; one time, free, about 5 minutes).`);
  const verifier = randomString(48), st = randomString(16);
  sessionStorage.setItem(PENDING, JSON.stringify({ p, verifier, state: st, resume, at: Date.now() }));
  const u = new URL(P.authorize);
  Object.entries({ client_id: id, response_type: 'code', redirect_uri: redirectUri(), code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256', state: st, ...P.extra }).forEach(([k, v]) => u.searchParams.set(k, v));
  location.assign(u.href);
  return new Promise(() => { }); // the page is leaving
}

// Called at startup. Finishes a sign-in that just redirected back here, then resumes what the user was doing.
export async function handleRedirect(search = location.search) {
  const q = new URLSearchParams(search);
  if (!q.has('code') && !q.has('error')) return null;
  const pending = JSON.parse(sessionStorage.getItem(PENDING) || 'null');
  sessionStorage.removeItem(PENDING);
  history.replaceState(null, '', location.pathname + location.hash); // never leave the code in the address bar
  if (!pending || q.get('state') !== pending.state || Date.now() - pending.at > 15 * 60e3) throw new Error('Sign-in was not started here or has expired. Please try again.');
  if (q.has('error')) throw new Error(q.get('error_description') || q.get('error'));
  const P = PROVIDERS[pending.p];
  const body = new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), client_id: state.settings[P.setting], redirect_uri: redirectUri(), code_verifier: pending.verifier, ...(P.extra.scope ? { scope: P.extra.scope } : {}) });
  const r = await fetch(P.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(j.error_description || j.error || 'Sign-in failed');
  tokens[pending.p] = { value: j.access_token, exp: Date.now() + (+j.expires_in || 3600) * 1000 };
  return pending;
}

async function token(p, interactive, resume) {
  if (hasToken(p)) return tokens[p].value;
  if (interactive) return startSignIn(p, resume);
  throw new NeedSignIn(p);
}

async function call(p, url, opts, hosts) {
  if (!allowedHost(url, hosts)) throw new Error('Refused an unexpected address from ' + PROVIDERS[p].name);
  const r = await fetch(url, opts);
  if (r.status === 401) { tokens[p] = null; throw new NeedSignIn(p); }
  if (!r.ok) {
    let m = 'HTTP ' + r.status; try { const j = await r.json(); m = j.error_summary || j.error?.message || j.error_description || m; } catch { }
    if (r.status === 409 || r.status === 404) m = 'The shared folder could not be found. Check the link is still shared. (' + m + ')';
    throw new Error(m);
  }
  return r;
}

// ---------- Dropbox ----------
const DBX_HOSTS = ['api.dropboxapi.com', 'content.dropboxapi.com'];
async function dropboxListing(hb, interactive) {
  const tok = await token('dropbox', interactive, { action: 'sync', hubId: hb.id, url: hb.url });
  const post = (path, body) => call('dropbox', 'https://api.dropboxapi.com/2/' + path, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, DBX_HOSTS).then(r => r.json());
  const meta = await post('sharing/get_shared_link_metadata', { url: hb.url });
  const items = [];
  async function walk(rel, depth) {
    if (depth > MAX_DEPTH) return;
    let res = await post('files/list_folder', { path: rel ? '/' + rel : '', shared_link: { url: hb.url } });
    for (; ;) {
      for (const e of res.entries || []) {
        const name = safeName(e.name); if (!name || items.length >= MAX_ITEMS) continue;
        if (e['.tag'] === 'folder') await walk(rel ? rel + '/' + name : name, depth + 1);
        else if (e['.tag'] === 'file' && /\.pdf$/i.test(name)) {
          const filePath = '/' + (rel ? rel + '/' : '') + name;
          items.push({ key: 'dbx:' + (typeof e.id === 'string' ? e.id : filePath), path: cleanPath(rel), title: name.replace(/\.pdf$/i, ''), file: name,
            version: String(e.content_hash || e.rev || e.server_modified || ''),
            fetch: () => call('dropbox', 'https://content.dropboxapi.com/2/sharing/get_shared_link_file', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Dropbox-API-Arg': dropboxArg({ url: hb.url, path: filePath }) } }, DBX_HOSTS).then(r => r.arrayBuffer()) });
        }
      }
      if (!res.has_more || !res.cursor) break;
      res = await post('files/list_folder/continue', { cursor: res.cursor });
    }
  }
  await walk('', 0);
  return { name: safeName(meta?.name) || 'Dropbox hub', items };
}

// ---------- OneDrive (Microsoft Graph) ----------
const GRAPH = 'https://graph.microsoft.com/v1.0';
const GRAPH_HOSTS = ['graph.microsoft.com'];
const DOWNLOAD_HOSTS = ['.sharepoint.com', '.1drv.com', '.livefilestore.com', '.onedrive.com', 'graph.microsoft.com'];
async function onedriveListing(hb, interactive) {
  const tok = await token('onedrive', interactive, { action: 'sync', hubId: hb.id, url: hb.url });
  const get = url => call('onedrive', url, { headers: { Authorization: 'Bearer ' + tok, Prefer: 'redeemSharingLink' } }, GRAPH_HOSTS).then(r => r.json());
  const root = await get(`${GRAPH}/shares/${encodeShare(hb.url)}/driveItem?$select=id,name,folder,parentReference`);
  if (!root.folder) throw new Error('That link is a single file, not a folder. Share the folder instead.');
  const driveId = root.parentReference?.driveId;
  const items = [];
  async function walk(itemId, rel, depth, first) {
    if (depth > MAX_DEPTH) return;
    const sel = '$select=id,name,folder,file,cTag,eTag,lastModifiedDateTime,@microsoft.graph.downloadUrl&$top=200';
    let url = first ? `${GRAPH}/shares/${encodeShare(hb.url)}/driveItem/children?${sel}` : `${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/children?${sel}`;
    while (url) {
      const res = await get(url);
      for (const e of res.value || []) {
        const name = safeName(e.name); if (!name || items.length >= MAX_ITEMS) continue;
        if (e.folder) { if (driveId) await walk(e.id, rel ? rel + '/' + name : name, depth + 1, false); }
        else if (e.file && /\.pdf$/i.test(name)) {
          const id = String(e.id);
          items.push({ key: 'od:' + id, path: cleanPath(rel), title: name.replace(/\.pdf$/i, ''), file: name, version: String(e.cTag || e.eTag || e.lastModifiedDateTime || ''),
            fetch: async () => {
              let dl = e['@microsoft.graph.downloadUrl'];
              if (!dl && driveId) dl = (await get(`${GRAPH}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(id)}?$select=id,@microsoft.graph.downloadUrl`))['@microsoft.graph.downloadUrl'];
              // pre-authorized, short-lived link on Microsoft's storage hosts: no token sent with it
              return call('onedrive', dl, {}, DOWNLOAD_HOSTS).then(r => r.arrayBuffer());
            } });
        }
      }
      url = res['@odata.nextLink'] || null;
      if (url && !allowedHost(url, GRAPH_HOSTS)) throw new Error('Refused an unexpected address from OneDrive');
    }
  }
  await walk(root.id, '', 0, true);
  return { name: safeName(root.name) || 'OneDrive hub', items };
}

export async function cloudListing(hb, interactive = false) {
  if (hb.kind === 'dropbox') return dropboxListing(hb, interactive);
  if (hb.kind === 'onedrive') return onedriveListing(hb, interactive);
  throw new Error('Unknown hub source');
}
