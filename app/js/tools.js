// Practice tools: metronome, tuner, drone, piano/pitch pipe, audio tracks, recorder, practice timer.
// All are floating panels usable on top of a score, or full-size from the Tools page.
import { state, saveScore, putFile, getFileBlob, setSetting, uid, db } from './db.js';
import { h, icon, btn, menu, toast, sheet, promptDlg, $, $$, clamp, fmtDur, pickFiles } from './util.js';

// ---------- Audio context ----------
let ac = null;
// iOS: 'playback' keeps the metronome/drone audible even with the mute switch on; mic tools need 'play-and-record'.
export function setAudioSession(type) { try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch { } }
export function audio() {
  if (!ac) { setAudioSession('playback'); ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const a4 = () => state.settings.a4 || 440;
export const midiToFreq = m => a4() * Math.pow(2, (m - 69) / 12);
export const freqToMidi = f => 69 + 12 * Math.log2(f / a4());
export const noteName = m => NOTE_NAMES[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);

// ---------- Floating panels ----------
const panels = new Map();
// On a phone there is room for one open panel: expanding one shrinks the others to their title bar (they keep running).
const narrowScreen = () => innerWidth < 600;
function focusPanel(el) { if (narrowScreen()) panels.forEach(o => { if (o.el !== el) o.el.classList.add('min'); }); }
function panel(id, title, body, { width = 360, onClose } = {}) {
  if (panels.has(id)) { const p = panels.get(id); p.el.classList.remove('min'); focusPanel(p.el); p.el.style.zIndex = ++zTop; return p; }
  const saved = JSON.parse(localStorage.getItem('fs.panel.' + id) || 'null');
  const el = h('div', { class: 'fpanel', style: { width: width + 'px', left: (saved?.x ?? Math.max(10, innerWidth - width - 20)) + 'px', top: (saved?.y ?? 80 + panels.size * 30) + 'px', zIndex: ++zTop } });
  const head = h('div', { class: 'fp-head' }, h('h3', {}, title),
    btn('Minimize', () => { if (el.classList.toggle('min')) return; focusPanel(el); el.style.zIndex = ++zTop; }, { icon: 'down', iconOnly: true, class: 'ghost sm' }),
    btn('Close', () => close(), { icon: 'close', iconOnly: true, class: 'ghost sm' }));
  const bodyWrap = h('div', { class: 'fp-body' }, body);
  el.append(head, bodyWrap);
  document.body.append(el);
  // keep inside viewport
  const fit = () => { const r = el.getBoundingClientRect(); el.style.left = clamp(r.left, 4, innerWidth - Math.min(r.width, innerWidth) - 4) + 'px'; el.style.top = clamp(r.top, 4, innerHeight - 60) + 'px'; };
  fit();
  let drag = null;
  head.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; drag = { x: e.clientX - el.offsetLeft, y: e.clientY - el.offsetTop }; head.setPointerCapture(e.pointerId); el.style.zIndex = ++zTop; });
  head.addEventListener('pointermove', e => { if (!drag) return; el.style.left = (e.clientX - drag.x) + 'px'; el.style.top = (e.clientY - drag.y) + 'px'; });
  head.addEventListener('pointerup', () => { if (!drag) return; drag = null; fit(); localStorage.setItem('fs.panel.' + id, JSON.stringify({ x: el.offsetLeft, y: el.offsetTop })); });
  const close = () => { el.remove(); panels.delete(id); onClose && onClose(); };
  const p = { el, close, body: bodyWrap };
  focusPanel(el);
  panels.set(id, p);
  return p;
}
let zTop = 150;
export const floatingPanel = panel;
export function closePanel(id) { panels.get(id)?.close(); }
/** Close the frontmost open (not minimized) floating panel. Returns true if one was closed. */
export function closeTopPanel() {
  const open = [...panels.values()].filter(p => p.el.isConnected && !p.el.classList.contains('min'));
  if (!open.length) return false;
  open.sort((a, b) => (+a.el.style.zIndex || 0) - (+b.el.style.zIndex || 0)).pop().close();
  return true;
}

export function openTool(name, opts = {}) {
  ({ metronome: openMetronome, tuner: openTuner, drone: openDrone, piano: openPiano, audio: openAudio, recorder: o => o.score ? import('./takes.js').then(m => m.openTakes(o.score)) : openRecorder(o), timer: openTimer })[name]?.(opts);
}

// =====================================================================
// METRONOME — sample-accurate Web Audio scheduler
// =====================================================================
const M = {
  bpm: 100, beats: 4, unit: 4, accents: [2, 1, 1, 1], sub: 1, swing: 0, subVol: 0.5, sound: 'wood', vol: 0.9, pan: 0,
  mode: 'both', running: false, countIn: 0, trainer: null, gap: null, poly: 0, randomMute: 0,
  nextTime: 0, beat: 0, subIdx: 0, bar: 0, timer: null, taps: [],
};
Object.assign(M, JSON.parse(localStorage.getItem('fs.metro') || '{}'), { running: false });
const saveM = () => localStorage.setItem('fs.metro', JSON.stringify({ bpm: M.bpm, beats: M.beats, unit: M.unit, accents: M.accents, sub: M.sub, swing: M.swing, subVol: M.subVol, sound: M.sound, vol: M.vol, pan: M.pan, mode: M.mode, poly: M.poly }));

const SOUNDS = {
  wood: { label: 'Woodblock', play: (t, lvl, out) => blip(t, lvl === 2 ? 1650 : 1100, 0.045, 'sine', out, lvl, 0.004, true) },
  click: { label: 'Click', play: (t, lvl, out) => noiseClick(t, lvl, out) },
  beep: { label: 'Beep', play: (t, lvl, out) => blip(t, lvl === 2 ? 1760 : 880, 0.07, 'square', out, lvl * 0.5) },
  cowbell: { label: 'Cowbell', play: (t, lvl, out) => { blip(t, lvl === 2 ? 800 : 540, 0.12, 'square', out, lvl * 0.35); blip(t, lvl === 2 ? 1200 : 810, 0.12, 'square', out, lvl * 0.3); } },
  soft: { label: 'Soft tick', play: (t, lvl, out) => blip(t, lvl === 2 ? 2400 : 2000, 0.02, 'triangle', out, lvl * 0.6) },
  drum: { label: 'Kick & hat', play: (t, lvl, out) => lvl === 2 ? kick(t, out) : noiseClick(t, lvl * 0.7, out, 7000) },
};
function blip(t, f, dur, type, out, lvl = 1, att = 0.002, pitchDrop = false) {
  const c = audio(); const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (pitchDrop) o.frequency.exponentialRampToValueAtTime(f * 0.7, t + dur);
  const v = Math.min(1, (lvl === 2 ? 1 : lvl === 1 ? 0.6 : lvl) * M.vol);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + att); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.02);
}
let noiseBuf = null;
function noiseClick(t, lvl, out, hp = 3000) {
  const c = audio();
  if (!noiseBuf) { noiseBuf = c.createBuffer(1, c.sampleRate * 0.05, c.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4); }
  const s = c.createBufferSource(); s.buffer = noiseBuf;
  const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = lvl === 2 ? hp * 0.6 : hp;
  const g = c.createGain(); g.gain.value = Math.min(1.5, (lvl === 2 ? 1.4 : lvl === 1 ? 0.8 : lvl) * M.vol);
  s.connect(f).connect(g).connect(out); s.start(t);
}
function kick(t, out) {
  const c = audio(); const o = c.createOscillator(), g = c.createGain();
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  g.gain.setValueAtTime(M.vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.22);
}
let metroOut = null;
function metroBus() {
  const c = audio();
  if (!metroOut) { metroOut = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); metroOut.connect(c.destination); }
  if (metroOut.pan) metroOut.pan.value = M.pan;
  return metroOut;
}

function schedule() {
  const c = audio();
  const out = metroBus();
  while (M.nextTime < c.currentTime + 0.12) {
    const beatDur = 60 / M.bpm * (4 / M.unit) * (M.unit === 8 && M.compound ? 1 : 1);
    const subDur = beatDur / M.sub;
    let t = M.nextTime;
    // swing on 2-subdivision
    if (M.sub === 2 && M.swing && M.subIdx === 1) t += subDur * M.swing * 0.66;
    const isBeat = M.subIdx === 0;
    const lvl = isBeat ? (M.accents[M.beat] ?? 1) : (M.subVol > 0 ? M.subVol * 0.5 : 0);
    const muted = (M.gap && Math.floor(M.bar % (M.gap.play + M.gap.mute)) >= M.gap.play) || (M.randomMute && isBeat && M.beat !== 0 && Math.random() < M.randomMute / 100);
    if (lvl > 0 && !muted && M.mode !== 'visual') SOUNDS[M.sound]?.play(t, isBeat ? lvl : lvl, out);
    // polyrhythm layer: M.poly evenly spaced pulses per bar
    if (M.poly && isBeat && M.beat === 0 && M.mode !== 'visual' && !muted) {
      const barDur = beatDur * M.beats;
      for (let k = 0; k < M.poly; k++) blip(t + k * barDur / M.poly, 2600, 0.03, 'sine', out, 0.5);
    }
    if (isBeat) {
      const beat = M.beat, bar = M.bar, bpm = M.bpm;
      const delay = Math.max(0, (t - c.currentTime) * 1000);
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('fs:beat', { detail: { beat, bar, bpm, visual: M.mode !== 'audio' && !muted } }));
        $$('.beat').forEach((b, i) => b.classList.toggle('now', i === beat));
        const bc = $('#m-barcount'); if (bc) bc.textContent = `bar ${bar + 1}` + (M.gap ? (Math.floor(bar % (M.gap.play + M.gap.mute)) >= M.gap.play ? ' · silent' : '') : '');
      }, delay);
    }
    M.nextTime += subDur;
    M.subIdx++;
    if (M.subIdx >= M.sub) {
      M.subIdx = 0; M.beat++;
      if (M.beat >= M.beats) {
        M.beat = 0; M.bar++;
        if (M.countIn && M.bar >= M.countIn) { setTimeout(() => stopMetronome(), Math.max(0, (M.nextTime - c.currentTime) * 1000)); M.nextTime = 1e12; break; }
        if (M.trainer && M.bar % M.trainer.every === 0 && M.bpm < M.trainer.target) { M.bpm = Math.min(M.trainer.target, M.bpm + M.trainer.step); updateMetroUI(); }
      }
    }
  }
}
export function startMetronome() {
  const c = audio();
  if (M.running) return;
  M.running = true; M.beat = 0; M.subIdx = 0; M.bar = 0; M.nextTime = c.currentTime + 0.06;
  M.timer = setInterval(schedule, 25); schedule();
  updateMetroUI();
}
export function stopMetronome() {
  M.running = false; clearInterval(M.timer);
  $$('.beat').forEach(b => b.classList.remove('now'));
  window.dispatchEvent(new CustomEvent('fs:metronome-stop'));
  updateMetroUI();
}
export const isMetronomeRunning = () => M.running;
export const metronomeBpm = () => M.bpm;
export function metronomeCommand(cmd, bpm) {
  if (bpm) { M.bpm = clamp(+bpm, 20, 400); }
  if (cmd === 'start') startMetronome(); else if (cmd === 'stop') stopMetronome(); else if (cmd === 'set') updateMetroUI(); else M.running ? stopMetronome() : startMetronome();
}
function tapTempo() {
  const now = performance.now();
  M.taps = M.taps.filter(t => now - t < 2500); M.taps.push(now);
  if (M.taps.length >= 2) {
    const ints = M.taps.slice(1).map((t, i) => t - M.taps[i]);
    M.bpm = clamp(Math.round(60000 / (ints.reduce((a, b) => a + b) / ints.length)), 20, 400);
    updateMetroUI(); saveM();
  }
}
function tempoName(b) { return b < 40 ? 'Grave' : b < 60 ? 'Largo' : b < 66 ? 'Larghetto' : b < 76 ? 'Adagio' : b < 108 ? 'Andante' : b < 120 ? 'Moderato' : b < 156 ? 'Allegro' : b < 176 ? 'Vivace' : b < 200 ? 'Presto' : 'Prestissimo'; }

let metroScore = null;
function openMetronome(opts = {}) {
  if (opts.score) { metroScore = opts.score; if (opts.score.bpm) M.bpm = opts.score.bpm; const ts = (opts.score.timeSig || '').split('/'); if (+ts[0]) { M.beats = +ts[0]; M.unit = +ts[1] || 4; fixAccents(); } }
  if (opts.score && !M.running && window.fsCurrentScore?.id === opts.score.id) { lastBmTempo = null; applyBookmarkTempo(window.fsCurrentPage || 0); } // the current movement's own tempo wins
  const p = panel('metronome', 'Metronome', h('div', { id: 'metro-ui' }), { width: 380 });
  updateMetroUI();
  return p;
}
function fixAccents() { const a = []; for (let i = 0; i < M.beats; i++) a.push(M.accents[i] ?? (i === 0 ? 2 : 1)); M.accents = a; if (M.beats > 0 && a[0] === 1 && !M._userAcc) a[0] = 2; }
function updateMetroUI() {
  const root = $('#metro-ui'); if (!root) return;
  const set = (k, v) => { M[k] = v; saveM(); updateMetroUI(); };
  const bpmEl = h('div', { class: 'big-num center', title: 'Tap to type' }, String(M.bpm));
  bpmEl.addEventListener('click', async () => { const v = await promptDlg('Tempo (BPM)', { value: String(M.bpm), ok: 'Set' }); if (+v) set('bpm', clamp(Math.round(+v), 20, 400)); });
  const slider = h('input', { type: 'range', min: 20, max: 300, value: M.bpm, 'aria-label': 'Tempo (beats per minute)', oninput: e => { M.bpm = +e.target.value; bpmEl.textContent = M.bpm; nameEl.textContent = tempoName(M.bpm); }, onchange: saveM });
  const nameEl = h('div', { class: 'center muted small' }, tempoName(M.bpm));
  const beats = h('div', { class: 'beats' }, M.accents.map((lv, i) => h('div', { class: 'beat lvl' + lv, title: 'Tap: accent → normal → silent', onclick: () => { M._userAcc = true; M.accents[i] = (lv + 2) % 3; saveM(); updateMetroUI(); } }, String(i + 1))));
  const sel = (k, opts) => h('select', { style: { width: 'auto' }, onchange: e => set(k, isNaN(+e.target.value) ? e.target.value : +e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: M[k] == v }, l)));
  root.replaceChildren(
    h('div', { class: 'row gap' },
      btn('−', () => set('bpm', clamp(M.bpm - 1, 20, 400)), { class: 'sm' }), btn('−5', () => set('bpm', clamp(M.bpm - 5, 20, 400)), { class: 'sm' }),
      h('div', { class: 'grow' }, bpmEl, nameEl),
      btn('+5', () => set('bpm', clamp(M.bpm + 5, 20, 400)), { class: 'sm' }), btn('+', () => set('bpm', clamp(M.bpm + 1, 20, 400)), { class: 'sm' })),
    slider, beats, h('div', { class: 'center tiny muted', id: 'm-barcount' }, M.running ? 'running' : ''),
    h('div', { class: 'row gap', style: { justifyContent: 'center', margin: '8px 0' } },
      btn(M.running ? 'Stop' : 'Start', () => M.running ? stopMetronome() : startMetronome(), { class: 'primary', icon: M.running ? 'stop' : 'play' }),
      btn('Tap', () => tapTempo(), { icon: 'hand' })),
    h('div', { class: 'row gap wrap', style: { justifyContent: 'center' } },
      h('label', { class: 'row gap small' }, 'Time', h('input', { type: 'number', min: 1, max: 32, value: M.beats, style: { width: '60px' }, onchange: e => { M.beats = clamp(+e.target.value || 4, 1, 32); fixAccents(); saveM(); updateMetroUI(); } }), '/', sel('unit', [[2, '2'], [4, '4'], [8, '8'], [16, '16']])),
      h('label', { class: 'row gap small' }, 'Sub', sel('sub', [[1, '♩'], [2, '♫ 8ths'], [3, 'triplets'], [4, '16ths'], [5, 'quintuplets'], [6, 'sextuplets']]))),
    h('div', { class: 'row gap wrap', style: { justifyContent: 'center', marginTop: '8px' } },
      h('label', { class: 'row gap small' }, 'Sound', sel('sound', Object.entries(SOUNDS).map(([k, v]) => [k, v.label]))),
      h('div', { class: 'seg' }, [['audio', 'Hear'], ['visual', 'See'], ['both', 'Both']].map(([k, l]) => h('button', { class: M.mode === k ? 'on' : '', onclick: () => set('mode', k) }, l)))),
    h('details', { style: { marginTop: '10px' } }, h('summary', { class: 'small' }, 'Trainer, count-in, swing, polyrhythm…'),
      h('div', { class: 'col gap', style: { marginTop: '8px' } },
        M.sub === 2 ? h('label', { class: 'field' }, `Swing ${Math.round(M.swing * 100)}%`, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: M.swing, onchange: e => set('swing', +e.target.value) })) : null,
        h('label', { class: 'field' }, `Subdivision volume`, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: M.subVol, onchange: e => set('subVol', +e.target.value) })),
        h('label', { class: 'field' }, `Volume`, h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: M.vol, onchange: e => set('vol', +e.target.value) })),
        h('label', { class: 'row gap small' }, 'Output', h('div', { class: 'seg' }, [[-1, 'Left'], [0, 'Both'], [1, 'Right']].map(([v, l]) => h('button', { class: M.pan === v ? 'on' : '', onclick: () => set('pan', v) }, l)))),
        h('label', { class: 'row gap small' }, 'Count-in only:', h('input', { type: 'number', min: 0, max: 16, value: M.countIn || 0, style: { width: '64px' }, onchange: e => M.countIn = +e.target.value }), 'bars then stop (0 = off)'),
        h('label', { class: 'row gap small wrap' }, 'Speed trainer: +', h('input', { type: 'number', id: 'tr-step', value: M.trainer?.step || 2, style: { width: '56px' } }), 'BPM every', h('input', { type: 'number', id: 'tr-every', value: M.trainer?.every || 4, style: { width: '56px' } }), 'bars up to', h('input', { type: 'number', id: 'tr-target', value: M.trainer?.target || M.bpm + 20, style: { width: '64px' } }),
          btn(M.trainer ? 'Off' : 'On', () => { M.trainer = M.trainer ? null : { step: +$('#tr-step').value || 2, every: +$('#tr-every').value || 4, target: +$('#tr-target').value || M.bpm + 20 }; updateMetroUI(); }, { class: 'sm' + (M.trainer ? ' on' : '') })),
        h('label', { class: 'row gap small wrap' }, 'Gap trainer: play', h('input', { type: 'number', id: 'gp', value: M.gap?.play || 2, style: { width: '56px' } }), 'bars, silent', h('input', { type: 'number', id: 'gm', value: M.gap?.mute || 2, style: { width: '56px' } }),
          btn(M.gap ? 'Off' : 'On', () => { M.gap = M.gap ? null : { play: +$('#gp').value || 2, mute: +$('#gm').value || 2 }; updateMetroUI(); }, { class: 'sm' + (M.gap ? ' on' : '') })),
        h('label', { class: 'row gap small' }, 'Random silent beats', h('input', { type: 'range', min: 0, max: 60, value: M.randomMute, style: { width: '120px' }, onchange: e => M.randomMute = +e.target.value }), `${M.randomMute}%`),
        h('label', { class: 'row gap small' }, 'Polyrhythm: also', h('input', { type: 'number', min: 0, max: 15, value: M.poly, style: { width: '56px' }, onchange: e => set('poly', +e.target.value) }), 'even pulses per bar (0 = off)'))),
    metroScore ? h('div', { class: 'row gap', style: { marginTop: '10px' } }, h('span', { class: 'small muted grow ellipsis' }, '♪ ' + metroScore.title),
      btn('Save tempo to score', async () => { metroScore.bpm = M.bpm; metroScore.timeSig = `${M.beats}/${M.unit}`; await saveScore(metroScore); toast('Saved — this tempo loads whenever you open it'); }, { class: 'sm' })) : null);
}
const loadScoreTempo = s => { metroScore = s; if (s?.bpm && !M.running) { M.bpm = s.bpm; const ts = (s.timeSig || '').split('/'); if (+ts[0]) { M.beats = +ts[0]; M.unit = +ts[1] || 4; fixAccents(); } updateMetroUI(); } };
window.addEventListener('fs:scoreopen', e => { loadScoreTempo(e.detail.score); applyBookmarkTempo(window.fsCurrentPage || 0); }); // page events fire before scoreopen, so re-check the movement tempo here
// Movements with their own tempo: a bookmark's BPM wins while you're inside it (unless the metronome is running).
let lastBmTempo = null;
window.addEventListener('fs:pagechange', e => applyBookmarkTempo(e.detail?.page ?? 0));
function applyBookmarkTempo(page) {
  if (!metroScore || M.running) return;
  const p = page + 1;
  const bm = [...state.bookmarks.values()].find(b => b.scoreId === metroScore.id && b.bpm && p >= b.start && p <= b.end);
  const want = bm ? bm.bpm : (lastBmTempo ? metroScore.bpm : 0);
  if (want && want !== M.bpm) { M.bpm = want; updateMetroUI(); }
  lastBmTempo = bm ? bm.id : null;
}
window.addEventListener('fs:scoreclose', () => { metroScore = null; });
if (window.fsCurrentScore) queueMicrotask(() => { loadScoreTempo(window.fsCurrentScore); applyBookmarkTempo(window.fsCurrentPage || 0); }); // tools loaded after a score was opened

// =====================================================================
// TUNER — autocorrelation pitch detection with history trace
// =====================================================================
const T = { stream: null, an: null, raf: 0, hist: [], transpose: 0, smooth: null };
const TRANSPOSE = [[0, 'Concert (C)'], [-2, 'B♭ instrument'], [-9, 'E♭ instrument'], [-7, 'F instrument'], [-5, 'G instrument'], [3, 'A instrument']];
function detectPitch(buf, sr) {
  // RMS gate
  let rms = 0; for (let i = 0; i < buf.length; i++) rms += buf[i] * buf[i]; rms = Math.sqrt(rms / buf.length);
  if (rms < 0.008) return { f: 0, rms };
  // YIN-style cumulative mean normalized difference
  const N = Math.floor(buf.length / 2), d = new Float32Array(N);
  for (let tau = 1; tau < N; tau++) { let s = 0; for (let i = 0; i < N; i++) { const x = buf[i] - buf[i + tau]; s += x * x; } d[tau] = s; }
  let run = 0; d[0] = 1;
  for (let tau = 1; tau < N; tau++) { run += d[tau]; d[tau] = d[tau] * tau / (run || 1); }
  const minTau = Math.floor(sr / 2000), maxTau = Math.min(N - 1, Math.floor(sr / 40));
  let tau = -1;
  for (let t = minTau; t < maxTau; t++) { if (d[t] < 0.12) { while (t + 1 < maxTau && d[t + 1] < d[t]) t++; tau = t; break; } }
  if (tau < 0) return { f: 0, rms };
  const x0 = d[tau - 1], x1 = d[tau], x2 = d[tau + 1];
  const better = tau + (x2 - x0) / (2 * (2 * x1 - x2 - x0) || 1);
  return { f: sr / better, rms, clarity: 1 - x1 };
}
async function openTuner() {
  const note = h('div', { class: 'tuner-note' }, '–');
  const cents = h('div', { class: 'tuner-cents muted' }, 'Play a note');
  const needle = h('div', { class: 'tuner-needle' });
  const meter = h('div', { class: 'tuner-meter' }, needle);
  const hist = h('canvas', { class: 'tuner-hist', width: 680, height: 160 });
  const level = h('div', { class: 'meter-bar' }, h('i'));
  const a4in = h('input', { type: 'number', 'aria-label': 'Reference pitch A (Hz)', value: a4(), min: 400, max: 480, step: 0.5, style: { width: '80px' }, onchange: e => setSetting('a4', clamp(+e.target.value, 400, 480)) });
  const tr = h('select', { 'aria-label': 'Show note names for', style: { width: 'auto' }, onchange: e => T.transpose = +e.target.value }, TRANSPOSE.map(([v, l]) => h('option', { value: v }, l)));
  const p = panel('tuner', 'Tuner', h('div', {},
    note, cents, meter, hist, h('div', { style: { margin: '8px 0' } }, level),
    h('div', { class: 'row gap wrap small' }, 'A4 =', a4in, 'Hz', tr),
    h('p', { class: 'tiny muted' }, 'The trace shows your pitch over the last few seconds, including how steady long tones are and where vibrato centers. If a drone is playing, the readout also shows the pure (just) interval to it.')),
    { width: 380, onClose: stopTuner });
  try {
    setAudioSession('play-and-record');
    T.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) { cents.textContent = 'Microphone access is needed for the tuner.'; return; }
  const c = audio();
  const src = c.createMediaStreamSource(T.stream);
  T.an = c.createAnalyser(); T.an.fftSize = 4096; src.connect(T.an);
  const buf = new Float32Array(T.an.fftSize);
  let lastT = 0;
  const loop = (ts) => {
    T.raf = requestAnimationFrame(loop);
    if (ts - lastT < 45) return; lastT = ts;
    T.an.getFloatTimeDomainData(buf);
    const r = detectPitch(buf, c.sampleRate);
    level.firstChild.style.width = Math.min(100, r.rms * 400) + '%';
    if (r.f > 0) {
      T.smooth = T.smooth ? T.smooth * 0.6 + r.f * 0.4 : r.f;
      if (Math.abs(T.smooth - r.f) / r.f > 0.03) T.smooth = r.f;
      const m = freqToMidi(T.smooth) + T.transpose;
      const nearest = Math.round(m), ct = (m - nearest) * 100;
      note.textContent = noteName(nearest).replace(/-?\d+$/, x => x);
      let extra = '';
      if (D.playing) {
        const dm = freqToMidi(T.smooth) - D.midi; const semis = ((Math.round(dm) % 12) + 12) % 12;
        const JUST = [0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73];
        extra = ` · vs drone (just): ${(((dm - Math.round(dm)) * 100) - JUST[semis]) >= 0 ? '+' : ''}${(((dm - Math.round(dm)) * 100) - JUST[semis]).toFixed(0)}¢`;
      }
      cents.textContent = `${ct >= 0 ? '+' : ''}${ct.toFixed(0)} cents · ${T.smooth.toFixed(1)} Hz${extra}`;
      cents.style.color = Math.abs(ct) < 5 ? 'var(--ok)' : Math.abs(ct) < 15 ? 'var(--warn)' : 'var(--danger)';
      needle.style.left = (50 + clamp(ct, -50, 50)) + '%';
      T.hist.push(ct);
    } else { T.hist.push(null); }
    if (T.hist.length > 140) T.hist.shift();
    drawHist(hist);
  };
  loop(0);
}
function drawHist(cv) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(48,164,108,.15)'; ctx.fillRect(0, H / 2 - H * 0.05, W, H * 0.1);
  ctx.strokeStyle = 'rgba(128,128,128,.4)'; ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
  ctx.strokeStyle = '#a4372d'; ctx.lineWidth = 3; ctx.beginPath();
  let pen = false;
  T.hist.forEach((v, i) => { const x = i / 139 * W; if (v == null) { pen = false; return; } const y = H / 2 - clamp(v, -50, 50) / 50 * (H / 2 - 4); pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; });
  ctx.stroke();
}
function stopTuner() { cancelAnimationFrame(T.raf); T.stream?.getTracks().forEach(t => t.stop()); T.stream = null; T.hist = []; if (!R.stream) setAudioSession('playback'); }

// =====================================================================
// DRONE — sustained tone with selectable timbre & just-tuned intervals
// =====================================================================
const D = { playing: false, midi: 57, timbre: 'warm', vol: 0.35, fifth: false, octave: false, third: 0, nodes: [], master: null };
Object.assign(D, JSON.parse(localStorage.getItem('fs.drone') || '{}'), { playing: false, nodes: [], master: null });
const saveD = () => localStorage.setItem('fs.drone', JSON.stringify({ midi: D.midi, timbre: D.timbre, vol: D.vol, fifth: D.fifth, octave: D.octave, third: D.third }));
const TIMBRES = { pure: 'Pure (sine)', warm: 'Warm organ', strings: 'Strings', reed: 'Reed', choir: 'Choir' };
function voice(freq, gain, timbre) {
  const c = audio(); const g = c.createGain(); g.gain.value = gain;
  const oscs = [];
  const add = (f, type, amp, detune = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune; const og = c.createGain(); og.gain.value = amp; o.connect(og).connect(g); o.start(); oscs.push(o); };
  if (timbre === 'pure') add(freq, 'sine', 1);
  else if (timbre === 'warm') { add(freq, 'sine', 1); add(freq * 2, 'sine', .45); add(freq * 3, 'sine', .22); add(freq * 4, 'sine', .12); }
  else if (timbre === 'strings') { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq * 6; f.Q.value = 0.7; g.disconnect(); const g2 = c.createGain(); g2.gain.value = 0.35; [-6, 0, 6].forEach(d => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = d; o.connect(g2); o.start(); oscs.push(o); }); g2.connect(f).connect(g); }
  else if (timbre === 'reed') { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq * 4; const g2 = c.createGain(); g2.gain.value = .4; const o = c.createOscillator(); o.type = 'square'; o.frequency.value = freq; o.connect(g2).connect(f).connect(g); o.start(); oscs.push(o); }
  else if (timbre === 'choir') { [-12, -4, 0, 5, 11].forEach(d => add(freq, 'triangle', .3, d)); add(freq * 2, 'sine', .15); }
  return { g, oscs };
}
function startDrone() {
  stopDrone(true);
  const c = audio();
  D.master = c.createGain(); D.master.gain.setValueAtTime(0, c.currentTime); D.master.gain.linearRampToValueAtTime(D.vol, c.currentTime + 0.4);
  D.master.connect(c.destination);
  const f = midiToFreq(D.midi);
  const parts = [[f, 1]];
  if (D.fifth) parts.push([f * 1.5, 0.6]);
  if (D.octave) parts.push([f * 2, 0.5]);
  if (D.third === 1) parts.push([f * 5 / 4, 0.5]);
  if (D.third === -1) parts.push([f * 6 / 5, 0.5]);
  D.nodes = parts.map(([fr, a]) => { const v = voice(fr, a / parts.length * 1.4, D.timbre); v.g.connect(D.master); return v; });
  D.playing = true; updateDroneUI();
}
function stopDrone(quick = false) {
  if (!D.master) { D.playing = false; updateDroneUI(); return; }
  const c = audio(); const m = D.master, nodes = D.nodes;
  m.gain.cancelScheduledValues(c.currentTime); m.gain.setValueAtTime(m.gain.value, c.currentTime); m.gain.linearRampToValueAtTime(0, c.currentTime + (quick ? 0.05 : 0.3));
  setTimeout(() => { nodes.forEach(n => n.oscs.forEach(o => { try { o.stop(); } catch { } })); m.disconnect(); }, quick ? 80 : 350);
  D.master = null; D.nodes = []; D.playing = false; updateDroneUI();
}
function keyToMidi(key) {
  const m = (key || '').match(/^([A-G])([♯#♭b]?)/); if (!m) return null;
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '♯' || m[2] === '#' ? 1 : m[2] ? -1 : 0);
  return 48 + ((base + 12) % 12);
}
function openDrone(opts = {}) {
  if (opts.score) { const k = keyToMidi(opts.score.key); if (k != null) { D.midi = k; D.third = /minor/i.test(opts.score.key) ? -1 : D.third; } }
  if (opts.note != null) D.midi = opts.note;
  panel('drone', 'Drone', h('div', { id: 'drone-ui' }), { width: 380, onClose: () => stopDrone() });
  updateDroneUI();
}
function updateDroneUI() {
  const root = $('#drone-ui'); if (!root) return;
  const re = () => { saveD(); if (D.playing) startDrone(); else updateDroneUI(); };
  const pc = ((D.midi % 12) + 12) % 12, oct = Math.floor(D.midi / 12) - 1;
  root.replaceChildren(
    h('div', { class: 'big-num center' }, NOTE_NAMES[pc] + oct),
    h('div', { class: 'center small muted' }, midiToFreq(D.midi).toFixed(2) + ' Hz'),
    h('div', { class: 'chips', style: { justifyContent: 'center', margin: '10px 0' } }, NOTE_NAMES.map((n, i) => h('button', { class: 'chip' + (i === pc ? ' on' : ''), onclick: () => { D.midi = (oct + 1) * 12 + i; re(); } }, n))),
    h('div', { class: 'row gap', style: { justifyContent: 'center' } },
      btn('Oct −', () => { D.midi = Math.max(24, D.midi - 12); re(); }, { class: 'sm' }),
      btn(D.playing ? 'Stop' : 'Play', () => D.playing ? stopDrone() : startDrone(), { class: 'primary', icon: D.playing ? 'stop' : 'play' }),
      btn('Oct +', () => { D.midi = Math.min(96, D.midi + 12); re(); }, { class: 'sm' })),
    h('div', { class: 'row gap wrap', style: { justifyContent: 'center', marginTop: '10px' } },
      h('select', { 'aria-label': 'Drone sound', style: { width: 'auto' }, onchange: e => { D.timbre = e.target.value; re(); } }, Object.entries(TIMBRES).map(([k, l]) => h('option', { value: k, selected: D.timbre === k }, l))),
      btn('+5th', () => { D.fifth = !D.fifth; re(); }, { class: 'sm' + (D.fifth ? ' on' : '') }),
      btn('+8va', () => { D.octave = !D.octave; re(); }, { class: 'sm' + (D.octave ? ' on' : '') }),
      btn('+M3', () => { D.third = D.third === 1 ? 0 : 1; re(); }, { class: 'sm' + (D.third === 1 ? ' on' : '') }),
      btn('+m3', () => { D.third = D.third === -1 ? 0 : -1; re(); }, { class: 'sm' + (D.third === -1 ? ' on' : '') })),
    h('label', { class: 'field', style: { marginTop: '10px' } }, 'Volume', h('input', { type: 'range', min: 0.02, max: 0.9, step: 0.01, value: D.vol, oninput: e => { D.vol = +e.target.value; if (D.master) D.master.gain.value = D.vol; }, onchange: saveD })),
    h('p', { class: 'tiny muted' }, 'Intervals are tuned pure (just), so you can hear beats disappear when you are perfectly in tune. A4 = ' + a4() + ' Hz (change in Tuner or Settings).'));
}

// =====================================================================
// PIANO / PITCH PIPE
// =====================================================================
const activeKeys = new Map();
function pianoNote(m, on) {
  const c = audio();
  if (on) {
    const g = c.createGain(); g.connect(c.destination);
    const f = midiToFreq(m); const t = c.currentTime;
    const oscs = [[1, .6, 'triangle'], [2, .25, 'sine'], [3, .1, 'sine'], [4, .05, 'sine']].map(([k, a, ty]) => { const o = c.createOscillator(); o.type = ty; o.frequency.value = f * k; const og = c.createGain(); og.gain.value = a; o.connect(og).connect(g); o.start(t); return o; });
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.5, t + .008); g.gain.exponentialRampToValueAtTime(.18, t + .4); g.gain.exponentialRampToValueAtTime(.08, t + 2.5);
    activeKeys.set(m, { g, oscs });
  } else {
    const k = activeKeys.get(m); if (!k) return; activeKeys.delete(m);
    const t = c.currentTime; k.g.gain.cancelScheduledValues(t); k.g.gain.setValueAtTime(k.g.gain.value, t); k.g.gain.exponentialRampToValueAtTime(0.0001, t + (P.sustain ? 1.6 : .25));
    setTimeout(() => k.oscs.forEach(o => o.stop()), P.sustain ? 1700 : 300);
  }
}
const P = { base: 48, sustain: false };
function openPiano() {
  panel('piano', 'Piano & Pitch Pipe', h('div', { id: 'piano-ui' }), { width: Math.min(640, innerWidth - 20) });
  drawPiano();
}
function drawPiano() {
  const root = $('#piano-ui'); if (!root) return;
  const kb = h('div', { class: 'piano' });
  const whites = [], blacks = [];
  for (let m = P.base; m <= P.base + 24; m++) { const pc = m % 12; if ([1, 3, 6, 8, 10].includes(pc)) blacks.push(m); else whites.push(m); }
  whites.forEach(m => kb.append(h('div', { class: 'wk', 'data-m': m }, m % 12 === 0 ? noteName(m) : '')));
  const ww = 100 / whites.length;
  blacks.forEach(m => { const wi = whites.indexOf(m - 1); kb.append(h('div', { class: 'bk', 'data-m': m, style: { left: `calc(${(wi + 1) * ww}% - ${ww * 0.32}%)`, width: ww * 0.64 + '%' } })); });
  const down = new Map();
  kb.addEventListener('pointerdown', e => { const k = e.target.closest('[data-m]'); if (!k) return; kb.setPointerCapture(e.pointerId); const m = +k.dataset.m; down.set(e.pointerId, m); k.classList.add('down'); pianoNote(m, true); $('#pp-note') && ($('#pp-note').textContent = noteName(m) + ' · ' + midiToFreq(m).toFixed(1) + ' Hz'); });
  const up = e => { const m = down.get(e.pointerId); if (m == null) return; down.delete(e.pointerId); $(`[data-m="${m}"]`, kb)?.classList.remove('down'); pianoNote(m, false); };
  kb.addEventListener('pointerup', up); kb.addEventListener('pointercancel', up);
  root.replaceChildren(
    h('div', { class: 'row gap', style: { marginBottom: '8px' } }, btn('◀ Octave', () => { P.base = Math.max(24, P.base - 12); drawPiano(); }, { class: 'sm' }), btn('Octave ▶', () => { P.base = Math.min(84, P.base + 12); drawPiano(); }, { class: 'sm' }),
      btn('Sustain', () => { P.sustain = !P.sustain; drawPiano(); }, { class: 'sm' + (P.sustain ? ' on' : '') }), h('span', { id: 'pp-note', class: 'small muted grow', style: { textAlign: 'right' } }, 'Hold a key for a pitch')),
    kb);
}

// =====================================================================
// AUDIO TRACKS (per score) — speed, A–B loop, page-turn replay
// =====================================================================
const AU = { el: null, score: null, track: null, loop: null, recording: false, turns: [] };
async function openAudio(opts = {}) {
  const sc = opts.score; if (!sc) return toast('Open a score first');
  AU.score = sc;
  panel('audio', 'Audio Tracks', h('div', { id: 'audio-ui' }), { width: 400, onClose: () => { AU.el?.pause(); } });
  await drawAudio();
  if (opts.autoplay && sc.audio?.length) { await loadTrack(sc.audio.find(a => a.kind !== 'recording') || sc.audio[0]); AU.el.play(); }
}
async function loadTrack(t) {
  AU.track = t;
  const blob = await getFileBlob(t.fileId); if (!blob) return toast('Audio missing');
  if (!AU.el) { AU.el = new Audio(); AU.el.preservesPitch = true; AU.el.webkitPreservesPitch = true; AU.el.addEventListener('timeupdate', onTime); AU.el.addEventListener('ended', () => drawAudio()); }
  if (AU.el._url) URL.revokeObjectURL(AU.el._url);
  AU.el._url = URL.createObjectURL(blob); AU.el.src = AU.el._url;
  AU.el.playbackRate = t.speed || 1;
  AU.loop = t.loop || null;
  await new Promise(r => { AU.el.onloadedmetadata = r; setTimeout(r, 1500); });
  drawAudio();
}
function onTime() {
  const el = AU.el; if (!el) return;
  if (AU.loop && el.currentTime >= AU.loop.b) el.currentTime = AU.loop.a;
  const pos = $('#au-pos'); if (pos && !pos._drag) pos.value = el.currentTime;
  const tl = $('#au-time'); if (tl) tl.textContent = `${fmtDur(el.currentTime)} / ${fmtDur(el.duration || 0)}`;
  // replay page turns
  const turns = AU.track?.turns;
  if (turns && !AU.recording && !el.paused) {
    for (const tt of turns) if (tt.t > (AU._lastT ?? 0) && tt.t <= el.currentTime) window.dispatchEvent(new CustomEvent('fs:turn', { detail: 1 }));
  }
  AU._lastT = el.currentTime;
}
window.addEventListener('fs:pagechange', () => { if (AU.recording && AU.el && !AU.el.paused) AU.turns.push({ t: AU.el.currentTime }); });
async function drawAudio() {
  const root = $('#audio-ui'); if (!root) return;
  const sc = AU.score; sc.audio = sc.audio || [];
  const el = AU.el;
  const list = h('div', { class: 'list' }, sc.audio.length ? sc.audio.map((t, i) => h('div', { class: 'lrow' + (AU.track?.id === t.id ? ' selected' : ''), onclick: () => loadTrack(t) },
    icon(t.kind === 'recording' ? 'mic' : 'music', 18), h('div', { class: 'grow' }, h('div', { class: 'ttl ellipsis' }, t.name), h('div', { class: 'sub' }, (t.kind === 'recording' ? 'Recording · ' : '') + (t.turns ? `${t.turns.length} page turns recorded` : ''))),
    btn('More', e => { e.stopPropagation(); menu(e.currentTarget, [
      { label: 'Rename', icon: 'text', fn: async () => { const n = await promptDlg('Track name', { value: t.name }); if (n) { t.name = n; await saveScore(sc); drawAudio(); } } },
      { label: 'Share / Save', icon: 'share', fn: async () => { const b = await getFileBlob(t.fileId); const { saveFile } = await import('./util.js'); saveFile(b, t.name + (b.type.includes('mp4') ? '.m4a' : '.webm')); } },
      { label: 'Clear Page-Turn Replay', icon: 'close', disabled: !t.turns, fn: async () => { delete t.turns; await saveScore(sc); drawAudio(); } },
      { label: 'Remove', icon: 'trash', danger: true, fn: async () => { sc.audio.splice(i, 1); await db.del('files', t.fileId); await saveScore(sc); if (AU.track?.id === t.id) { AU.el?.pause(); AU.track = null; } drawAudio(); } },
    ]); }, { icon: 'more', iconOnly: true, class: 'ghost' }))) : h('div', { class: 'lrow muted' }, 'No tracks yet. Add a recording of the piece (accompaniment, reference performance) to play along.'));
  const t = AU.track;
  root.replaceChildren(list,
    h('div', { class: 'row gap', style: { margin: '10px 0' } }, btn('Add Audio File', async () => {
      const files = await pickFiles({ accept: 'audio/*,.mp3,.m4a,.wav,.aac,.aif,.aiff,.caf', multiple: true });
      for (const f of files) { const id = await putFile(f, f.name); sc.audio.push({ id: uid('a'), fileId: id, name: f.name.replace(/\.[^.]+$/, ''), kind: 'track', speed: 1 }); }
      await saveScore(sc); drawAudio();
    }, { icon: 'plus', class: 'sm' }), btn('Record', () => openRecorder({ score: sc }), { icon: 'mic', class: 'sm' })),
    t && el ? h('div', { class: 'col gap' },
      h('div', { class: 'row gap' },
        btn(el.paused ? 'Play' : 'Pause', () => { el.paused ? el.play() : el.pause(); setTimeout(drawAudio, 50); }, { icon: el.paused ? 'play' : 'pause', class: 'primary' }),
        btn('−5s', () => el.currentTime = Math.max(0, el.currentTime - 5), { class: 'sm' }), btn('+5s', () => el.currentTime += 5, { class: 'sm' }),
        h('span', { id: 'au-time', class: 'small muted grow', style: { textAlign: 'right' } })),
      (() => { const r = h('input', { type: 'range', id: 'au-pos', 'aria-label': 'Playback position', min: 0, max: el.duration || 1, step: 0.1, value: el.currentTime }); r.addEventListener('pointerdown', () => r._drag = true); r.addEventListener('change', () => { el.currentTime = +r.value; r._drag = false; }); return r; })(),
      h('label', { class: 'field' }, `Speed ${Math.round((t.speed || 1) * 100)}% (pitch preserved)`, h('input', { type: 'range', min: 0.4, max: 1.5, step: 0.05, value: t.speed || 1, onchange: async e => { t.speed = +e.target.value; el.playbackRate = t.speed; await saveScore(sc); drawAudio(); } })),
      h('div', { class: 'row gap wrap' },
        btn('Set A', () => { AU.loop = { a: el.currentTime, b: AU.loop?.b > el.currentTime ? AU.loop.b : el.duration }; drawAudio(); }, { class: 'sm' }),
        btn('Set B', () => { AU.loop = { a: AU.loop?.a ?? 0, b: el.currentTime }; drawAudio(); }, { class: 'sm' }),
        btn(AU.loop ? `Loop ${fmtDur(AU.loop.a)}–${fmtDur(AU.loop.b)} ✕` : 'No loop', async () => { AU.loop = null; t.loop = null; await saveScore(sc); drawAudio(); }, { class: 'sm' + (AU.loop ? ' on' : '') }),
        AU.loop ? btn('Save loop', async () => { t.loop = AU.loop; await saveScore(sc); toast('Loop saved'); }, { class: 'sm' }) : null),
      h('div', { class: 'row gap wrap' },
        btn(AU.recording ? 'Stop recording turns' : 'Record page turns', async () => {
          if (AU.recording) { AU.recording = false; t.turns = AU.turns; await saveScore(sc); toast(`Saved ${AU.turns.length} turns. Next time, pages turn on their own.`); }
          else { AU.recording = true; AU.turns = []; el.currentTime = 0; el.play(); toast('Turn pages as the track plays'); }
          drawAudio();
        }, { class: 'sm' + (AU.recording ? ' on' : ''), icon: 'pages' }))) : null);
  onTime();
}

// =====================================================================
// RECORDER
// =====================================================================
const R = { rec: null, chunks: [], stream: null, start: 0, raf: 0 };
async function openRecorder(opts = {}) {
  const sc = opts.score || null;
  const lvl = h('div', { class: 'meter-bar' }, h('i'));
  const time = h('div', { class: 'big-num center' }, '0:00');
  const status = h('div', { class: 'center small muted' }, sc ? 'Recordings are saved with “' + sc.title + '”' : 'Recordings are saved to Recordings');
  const list = h('div', { class: 'list', style: { marginTop: '10px' } });
  const recBtn = btn('Record', () => R.rec ? stopRec() : startRec(), { class: 'primary', icon: 'mic' });
  panel('recorder', 'Recorder', h('div', {}, time, status, h('div', { style: { margin: '10px 0' } }, lvl), h('div', { class: 'row', style: { justifyContent: 'center' } }, recBtn), list), { width: 360, onClose: () => { if (R.rec) stopRec(); } });
  const drawList = async () => {
    let items;
    if (sc) items = (sc.audio || []).filter(a => a.kind === 'recording');
    else items = (await db.get('settings', 'recordings'))?.value || [];
    list.replaceChildren(...(items.length ? items.slice().reverse().map(a => h('div', { class: 'lrow', onclick: async () => { const b = await getFileBlob(a.fileId); const au = new Audio(URL.createObjectURL(b)); au.play(); } }, icon('play', 16), h('div', { class: 'grow' }, a.name), h('span', { class: 'small muted' }, a.dur ? fmtDur(a.dur) : ''))) : [h('div', { class: 'lrow muted' }, 'No recordings yet')]));
  };
  drawList();
  async function startRec() {
    setAudioSession('play-and-record');
    try { R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); }
    catch { return toast('Microphone permission is needed'); }
    const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
    R.rec = new MediaRecorder(R.stream, mime ? { mimeType: mime } : undefined);
    R.chunks = []; R.rec.ondataavailable = e => e.data.size && R.chunks.push(e.data);
    R.rec.start(1000); R.start = Date.now();
    const c = audio(); const an = c.createAnalyser(); c.createMediaStreamSource(R.stream).connect(an); const buf = new Float32Array(1024);
    const tick = () => { R.raf = requestAnimationFrame(tick); an.getFloatTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v)); lvl.firstChild.style.width = Math.min(100, p * 110) + '%'; time.textContent = fmtDur((Date.now() - R.start) / 1000); };
    tick();
    recBtn.replaceWith(Object.assign(recBtn, {})); recBtn.lastChild.textContent = 'Stop'; recBtn.classList.add('danger');
  }
  async function stopRec() {
    const rec = R.rec; R.rec = null; cancelAnimationFrame(R.raf);
    await new Promise(r => { rec.onstop = r; rec.stop(); });
    R.stream.getTracks().forEach(t => t.stop()); if (!T.stream) setTimeout(() => setAudioSession('playback'), 0);
    const blob = new Blob(R.chunks, { type: rec.mimeType || 'audio/mp4' });
    const dur = (Date.now() - R.start) / 1000;
    const name = `Practice ${new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
    const fileId = await putFile(blob, name);
    const item = { id: uid('a'), fileId, name, kind: 'recording', dur, at: Date.now() };
    if (sc) { sc.audio = sc.audio || []; sc.audio.push(item); await saveScore(sc); }
    else { const cur = (await db.get('settings', 'recordings'))?.value || []; cur.push(item); await db.put('settings', { key: 'recordings', value: cur }); }
    recBtn.lastChild.textContent = 'Record'; recBtn.classList.remove('danger'); lvl.firstChild.style.width = '0';
    toast('Recording saved'); drawList();
  }
}

// =====================================================================
// PRACTICE TIMER
// =====================================================================
function openTimer(opts = {}) {
  let running = false, start = 0, acc = 0, countdown = 0, raf = 0;
  const disp = h('div', { class: 'big-num center' }, '0:00');
  const goal = h('input', { type: 'number', placeholder: 'minutes (optional countdown)', min: 0 });
  const tick = () => {
    const el = acc + (running ? Date.now() - start : 0);
    disp.textContent = countdown ? fmtDur(Math.max(0, countdown * 60 - el / 1000)) : fmtDur(el / 1000);
    if (countdown && el / 1000 >= countdown * 60 && running) { running = false; acc = countdown * 60000; blip(audio().currentTime, 880, .6, 'sine', audio().destination, .8); toast('Practice block finished.'); }
    raf = requestAnimationFrame(tick);
  };
  const toggle = btn('Start', () => {
    if (running) { acc += Date.now() - start; running = false; toggle.lastChild.textContent = 'Resume'; }
    else { countdown = +goal.value || 0; start = Date.now(); running = true; toggle.lastChild.textContent = 'Pause'; }
  }, { class: 'primary' });
  panel('timer', 'Practice Timer', h('div', { class: 'col gap' }, disp, goal, h('div', { class: 'row gap', style: { justifyContent: 'center' } }, toggle,
    btn('Log & Reset', async () => {
      const sec = Math.round((acc + (running ? Date.now() - start : 0)) / 1000);
      if (sec > 5) await db.put('sessions', { id: uid('x_'), scoreId: opts.score?.id || null, start: Date.now() - sec * 1000, seconds: sec, day: new Date().toISOString().slice(0, 10), manual: true });
      acc = 0; running = false; toggle.lastChild.textContent = 'Start'; toast(`Logged ${fmtDur(sec)}`);
    })), h('p', { class: 'tiny muted' }, 'Time spent with a score open is logged automatically too (see Dashboard).')), { width: 320, onClose: () => cancelAnimationFrame(raf) });
  tick();
}

// ---------- Tools page ----------
export function renderToolsPage(content, top) {
  import('./library.js').then(L => L.topbar(top, { title: 'Practice Tools' }));
  const card = (ic, title, text, fn) => h('button', { onclick: fn }, icon(ic, 28), h('div', {}, title), h('div', { class: 'small muted', style: { fontWeight: 400 } }, text));
  content.replaceChildren(
    h('div', { class: 'quick', style: { gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))' } },
      card('metronome', 'Metronome', 'Accents, subdivisions, swing, speed & gap trainers, polyrhythms, visual pulse, autoturn', () => openTool('metronome')),
      card('tuner', 'Tuner', 'Precise cents, pitch history trace, transposing, A4 calibration, just-intonation vs drone', () => openTool('tuner')),
      card('drone', 'Drone', 'Five timbres, pure fifths/thirds/octaves, plays the score’s key', () => openTool('drone')),
      card('piano', 'Piano & Pitch Pipe', 'Two octaves, sustain, any register', () => openTool('piano')),
      card('mic', 'Recorder', 'Record yourself; recordings attach to the score', () => openTool('recorder')),
      card('clock', 'Practice Timer', 'Countdown blocks that log to your dashboard', () => openTool('timer')),
      card('target', 'Practice Spots', 'Jump to a random unmastered hard passage from your whole library, at its current ladder tempo', () => import('./spots.js').then(m => m.randomSpot())),
      card('chart', 'Dashboard & Goals', 'Streaks, heatmap, goals, weekly report for your teacher', () => import('./app.js').then(a => a.go({ name: 'dashboard' })))),
    h('p', { class: 'small muted', style: { marginTop: '16px' } }, 'Every tool floats over your music — open them from the tuning-fork button while reading a score. Panels can be dragged anywhere and minimized.'));
}
