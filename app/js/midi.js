// MIDI page turning (opt-in): MIDI foot pedals and controllers turn pages, where the browser offers Web MIDI
// (Chrome and Edge on Mac, Windows, ChromeOS and Android; Safari on iPad does not). Off until the user turns it on
// in Settings › Page Turning, so the browser's MIDI permission is never asked for unprompted.
// Messages are named by kind and number: 'cc:64' (sustain pedal), 'cc:67' (soft pedal), 'note:60', 'pc:3'.
// Only a press counts: note-on with velocity, or a controller crossing up to 64 or more. Releases are ignored.
import { state } from './db.js';

export const supported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
let access = null, handler = null, learner = null;
const ccHigh = new Map(); // "input:channel:cc" -> was the controller already pressed (stops repeats while held)

/** Turn one raw MIDI message into a name like 'cc:64', or null if it isn't a press. */
export function pressName(data, key = '') {
  const [status, a = 0, b = 0] = data, type = status & 0xf0, ch = status & 0x0f;
  if (type === 0x90 && b > 0) return 'note:' + a;
  if (type === 0xc0) return 'pc:' + a;
  if (type === 0xb0) {
    const k = `${key}:${ch}:${a}`, was = ccHigh.get(k) || false, now = b >= 64;
    ccHigh.set(k, now);
    return now && !was ? 'cc:' + a : null;
  }
  return null;
}
export const label = n => {
  const [kind, num] = n.split(':');
  return kind === 'cc' ? ({ 64: 'Sustain pedal', 66: 'Sostenuto pedal', 67: 'Soft pedal' }[num] || 'Controller ' + num) : kind === 'note' ? 'Note ' + num : 'Program ' + (Number(num) + 1);
};

function onMessage(e) {
  const n = pressName(e.data, e.target?.id || '');
  if (!n) return;
  if (learner) { const f = learner; learner = null; f(n); return; }
  const map = state.settings.midiMap || {};
  if ((map.next || []).includes(n)) handler?.('next');
  else if ((map.prev || []).includes(n)) handler?.('prev');
}
function wire() { for (const input of access.inputs.values()) input.onmidimessage = onMessage; }

/** Ask for MIDI access (only after the user has turned the setting on) and listen on every input, including ones plugged in later. */
export async function start() {
  if (!supported()) return false;
  if (!access) {
    access = await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = () => wire();
  }
  wire(); return true;
}
export function stop() { if (access) for (const input of access.inputs.values()) input.onmidimessage = null; ccHigh.clear(); }
export const inputNames = () => access ? [...access.inputs.values()].map(i => i.name || 'MIDI device') : [];
/** The reader registers how a turn is done (with its double-turn guard). */
export function onTurn(fn) { handler = fn; }
/** The next press is reported to fn instead of turning a page (for "Learn"). */
export function learn(fn) { learner = fn; }
export function cancelLearn() { learner = null; }
