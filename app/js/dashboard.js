// Practice dashboard: time & streaks, calendar heatmap, daily chart, top pieces, repertoire status,
// goals with progress rings, reports (share/CSV).
import { state, db, saveGoal, uid, notify } from './db.js';
import { h, icon, btn, sheet, toast, promptDlg, fmtDur, saveFile } from './util.js';
import { liveScores } from './model.js';

const dayKey = t => new Date(t).toISOString().slice(0, 10);
const startOfWeek = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

export async function renderDashboard(content, top) {
  const L = await import('./library.js');
  L.topbar(top, { title: 'Practice Dashboard', actions: [btn('Report', () => report(), { icon: 'share', class: 'sm' }), btn('New Goal', () => editGoal(), { icon: 'target', class: 'sm primary' })] });
  const sessions = await db.all('sessions');
  const byDay = new Map();
  for (const s of sessions) byDay.set(s.day || dayKey(s.start), (byDay.get(s.day || dayKey(s.start)) || 0) + s.seconds);
  const now = Date.now();
  const sum = since => sessions.filter(s => s.start >= since).reduce((a, s) => a + s.seconds, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let streak = 0; { const d = new Date(today); if (!byDay.get(dayKey(d))) d.setDate(d.getDate() - 1); while (byDay.get(dayKey(d)) >= 60) { streak++; d.setDate(d.getDate() - 1); } }
  // heatmap: last 26 weeks
  const heat = h('div', { class: 'heat' });
  const start = new Date(today); start.setDate(start.getDate() - 7 * 25 - ((today.getDay() + 6) % 7)); // Monday, 26 weeks ago
  const max = Math.max(1800, ...byDay.values());
  for (let d = new Date(start); d <= today; d.setDate(d.getDate() + 1)) {
    const v = byDay.get(dayKey(d)) || 0;
    heat.append(h('i', { title: `${d.toLocaleDateString()}: ${fmtDur(v)}`, style: { background: v ? `color-mix(in srgb, var(--accent) ${Math.round(25 + 75 * Math.min(1, v / max))}%, var(--bg3))` : '' } }));
  }
  // last 14 days bars
  const bars = h('div', { class: 'bars' });
  const labels = h('div', { class: 'row', style: { gap: '4px' } });
  const vals = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(today); d.setDate(d.getDate() - i); vals.push([d, byDay.get(dayKey(d)) || 0]); }
  const bmax = Math.max(600, ...vals.map(v => v[1]));
  for (const [d, v] of vals) { bars.append(h('i', { title: fmtDur(v), style: { height: (v / bmax * 100) + '%', opacity: v ? 1 : .25 } })); labels.append(h('span', { class: 'tiny muted', style: { flex: 1, textAlign: 'center' } }, d.toLocaleDateString([], { weekday: 'narrow' }))); }
  // top pieces
  const per = new Map();
  for (const s of sessions) if (s.scoreId && s.start > now - 30 * 864e5) per.set(s.scoreId, (per.get(s.scoreId) || 0) + s.seconds);
  const topPieces = [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  // repertoire status
  const statuses = {};
  for (const s of liveScores()) if (s.status) statuses[s.status] = (statuses[s.status] || 0) + 1;
  // neglected: performance-ready pieces not played for 3+ weeks
  const neglected = liveScores().filter(s => /ready|polish/i.test(s.status || '') && (!s.openedAt || now - s.openedAt > 21 * 864e5)).slice(0, 8);
  const goals = Array.from(state.goals.values());
  content.replaceChildren(
    h('div', { class: 'stat-row' },
      stat(fmtDur(sum(today.getTime())), 'Today'), stat(fmtDur(sum(startOfWeek())), 'This week'), stat(fmtDur(sum(now - 30 * 864e5)), 'Last 30 days'),
      stat(streak + (streak === 1 ? ' day' : ' days'), 'Days in a row'), stat(fmtDur(sessions.reduce((a, s) => a + s.seconds, 0)), 'All time')),
    goals.length ? [h('div', { class: 'section-h' }, 'Goals'), h('div', { class: 'stat-row' }, goals.map(g => goalCard(g, sessions)))] : null,
    h('div', { class: 'section-h' }, 'Practice Spots'), (await import('./spots.js')).spotsSection(),
    h('div', { class: 'section-h' }, 'Last 14 days'), bars, labels,
    h('div', { class: 'section-h' }, 'Last 6 months'), heat,
    h('div', { class: 'section-h' }, 'Most practiced (30 days)'),
    topPieces.length ? h('div', { class: 'list' }, topPieces.map(([id, sec]) => { const s = state.scores.get(id); return s ? h('div', { class: 'lrow', onclick: () => L.openScore(id) }, s.thumb ? h('img', { class: 'mini', src: s.thumb }) : h('div', { class: 'mini' }), h('div', { class: 'grow' }, h('div', { class: 'ttl' }, s.title), h('div', { class: 'sub' }, s.composers.join(', '))), h('b', {}, fmtDur(sec))) : null; })) : h('p', { class: 'muted small' }, 'Open scores to start tracking. Time is counted only while a score is on screen.'),
    Object.keys(statuses).length ? [h('div', { class: 'section-h' }, 'Repertoire'), h('div', { class: 'stat-row' }, Object.entries(statuses).map(([k, v]) => h('div', { class: 'stat', style: { cursor: 'pointer' }, onclick: () => import('./app.js').then(a => a.go({ name: 'cat', field: 'status', value: k })) }, h('div', { class: 'v' }, String(v)), h('div', { class: 'l' }, k))))] : null,
    neglected.length ? [h('div', { class: 'section-h' }, 'Keep these fresh (not played in 3+ weeks)'), h('div', { class: 'list' }, neglected.map(s => h('div', { class: 'lrow', onclick: () => L.openScore(s.id) }, icon('clock', 18), h('div', { class: 'grow ttl' }, s.title), h('span', { class: 'small muted' }, s.status))))] : null,
    h('p', { class: 'small muted' }, state.settings.trackPractice ? 'Practice tracking is on (Settings › Practice). Data stays on this device.' : 'Practice tracking is off.'));
  // On a narrow screen the 6-month grid scrolls sideways: start at this week, not six months ago
  requestAnimationFrame(() => { heat.scrollLeft = heat.scrollWidth; });
}
function stat(v, l) { return h('div', { class: 'stat' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l)); }

function goalProgress(g, sessions) {
  const now = new Date(); let since = 0;
  if (g.period === 'day') { const d = new Date(); d.setHours(0, 0, 0, 0); since = d.getTime(); }
  else if (g.period === 'week') since = startOfWeek();
  else if (g.period === 'month') since = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const rel = sessions.filter(s => s.start >= since && (!g.scoreId || s.scoreId === g.scoreId) && (!g.setlistId || s.setlistId === g.setlistId));
  const v = g.kind === 'views' ? rel.length : rel.reduce((a, s) => a + s.seconds, 0) / 60;
  return { v, pct: Math.min(1, v / (g.target || 1)) };
}
function goalCard(g, sessions) {
  const { v, pct } = goalProgress(g, sessions);
  const R = 26, C = 2 * Math.PI * R;
  const ring = `<svg class="ring" viewBox="0 0 64 64"><circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--bg3)" stroke-width="7"/><circle cx="32" cy="32" r="${R}" fill="none" stroke="var(--accent)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">${Math.round(pct * 100)}%</text></svg>`;
  const what = g.scoreId ? (state.scores.get(g.scoreId)?.title || 'score') : g.setlistId ? (state.setlists.get(g.setlistId)?.title || 'setlist') : 'anything';
  return h('div', { class: 'stat row gap', style: { cursor: 'pointer' }, onclick: () => editGoal(g) }, h('div', { html: ring }),
    h('div', {}, h('div', { style: { fontWeight: 700 } }, `${Math.round(v)} / ${g.target} ${g.kind === 'views' ? 'sessions' : 'min'}`), h('div', { class: 'small muted' }, `per ${g.period} · ${what}`)));
}
async function editGoal(g) {
  g = g || { id: uid('g_'), kind: 'time', period: 'day', target: 30 };
  const t = h('input', { type: 'number', value: g.target, min: 1 });
  const kind = h('select', {}, h('option', { value: 'time', selected: g.kind === 'time' }, 'minutes of practice'), h('option', { value: 'views', selected: g.kind === 'views' }, 'practice sessions'));
  const per = h('select', {}, ['day', 'week', 'month'].map(p => h('option', { value: p, selected: g.period === p }, 'per ' + p)));
  const scope = h('select', {}, h('option', { value: '' }, 'Any music'),
    [...state.setlists.values()].map(s => h('option', { value: 'l:' + s.id, selected: g.setlistId === s.id }, 'Setlist: ' + s.title)),
    liveScores().sort((a, b) => a.title.localeCompare(b.title)).map(s => h('option', { value: 's:' + s.id, selected: g.scoreId === s.id }, s.title)));
  const sh = sheet('Practice Goal', h('div', { class: 'dlg' }, h('div', { class: 'row gap' }, t, kind, per), scope,
    h('div', { class: 'row gap end' },
      state.goals.has(g.id) ? btn('Delete', async () => { state.goals.delete(g.id); await db.del('goals', g.id); notify('goals'); sh.close(); }, { class: 'danger' }) : null,
      btn('Save', async () => { Object.assign(g, { target: +t.value || 1, kind: kind.value, period: per.value, scoreId: scope.value.startsWith('s:') ? scope.value.slice(2) : null, setlistId: scope.value.startsWith('l:') ? scope.value.slice(2) : null }); await saveGoal(g); sh.close(); }, { class: 'primary' }))), { size: 'small' });
}
async function report() {
  const sessions = await db.all('sessions');
  const since = Date.now() - 7 * 864e5;
  const rel = sessions.filter(s => s.start >= since);
  const per = new Map(); for (const s of rel) per.set(s.scoreId, (per.get(s.scoreId) || 0) + s.seconds);
  const lines = [`Practice report — week ending ${new Date().toLocaleDateString()}`, `Total: ${fmtDur(rel.reduce((a, s) => a + s.seconds, 0))} across ${new Set(rel.map(s => s.day)).size} days`, '',
    ...[...per.entries()].sort((a, b) => b[1] - a[1]).map(([id, sec]) => `• ${state.scores.get(id)?.title || 'Free practice'} — ${fmtDur(sec)}`), '', 'Sent from Standlight'];
  const txt = lines.join('\n');
  sheet('Weekly Report', h('div', { class: 'dlg' }, h('div', { class: 'code' }, txt),
    h('div', { class: 'row gap' },
      btn('Share…', () => navigator.share ? navigator.share({ text: txt, title: 'Practice report' }).catch(() => { }) : navigator.clipboard.writeText(txt).then(() => toast('Copied')), { class: 'primary' }),
      btn('Export all sessions (CSV)', () => saveFile(new Blob(['date,score,seconds\n' + sessions.map(s => `${s.day},"${(state.scores.get(s.scoreId)?.title || '').replace(/"/g, '""')}",${s.seconds}`).join('\n')], { type: 'text/csv' }), 'practice-log.csv')))), { size: 'small' });
}
