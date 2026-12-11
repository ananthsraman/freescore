// Face-gesture page turns: the decision logic, kept apart from the camera and the face model so it can be
// tested with recorded landmarks. Input: the 468 face-mesh points of one camera frame (image coordinates,
// not mirrored). "Right" and "left" are the musician's own: point 33 is their right eye's outer corner.

const R_EYE = [33, 160, 158, 133, 153, 144];   // outer corner, upper lid ×2, inner corner, lower lid ×2
const L_EYE = [263, 387, 385, 362, 380, 373];
const NOSE = 1;
const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pt = p => Array.isArray(p) ? p : [p.x, p.y];

// Eye openness: lid gap divided by eye width (about 0.25–0.35 open, under 0.15 closed)
function eyeRatio(k, [o, u1, u2, i, l2, l1]) {
  const w = d(pt(k[o]), pt(k[i]));
  return w ? (d(pt(k[u1]), pt(k[l1])) + d(pt(k[u2]), pt(k[l2]))) / (2 * w) : 0;
}

// One frame's measurements: each eye's openness, and yaw (nose offset from between the eyes, in eye-widths).
// Turning the head to the musician's right moves the nose toward the image's left, so yaw goes down.
export function features(k) {
  if (!k || k.length < 400) return null;
  const ro = pt(k[33]), lo = pt(k[263]), n = pt(k[NOSE]);
  const iod = d(ro, lo); if (!iod) return null;
  return { right: eyeRatio(k, R_EYE), left: eyeRatio(k, L_EYE), yaw: (n[0] - (ro[0] + lo[0]) / 2) / iod };
}

const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

// mode: 'wink' (a right wink turns forward, a left wink back) or 'head' (turn right forward, left back).
// feed(frame, ms) takes features() output (null when no face is seen) and returns 'next', 'prev' or null.
// A gesture has to be held for HOLD ms; after a turn the face has to return to neutral before the next one,
// and nothing turns within COOLDOWN ms of the last turn.
export function createGestureDetector(mode, opts = {}) {
  const CAL = opts.calibrationFrames ?? 15, HOLD = opts.holdMs ?? 150, COOLDOWN = opts.cooldownMs ?? 700, LOST = opts.lostMs ?? 1000;
  const cal = [];
  let base = null, cand = null, armed = true, lastTurn = -1e9, lastSeen = -1e9;
  const api = {
    status: 'calibrating',
    reset() { cal.length = 0; base = null; cand = null; armed = true; api.status = 'calibrating'; },
    feed(f, t) {
      if (!f) { if (t - lastSeen > LOST) { cand = null; api.status = base ? 'noface' : 'calibrating'; } return null; }
      lastSeen = t;
      if (!base) {
        cal.push(f);
        if (cal.length >= CAL) { base = { right: median(cal.map(c => c.right)), left: median(cal.map(c => c.left)), yaw: median(cal.map(c => c.yaw)) }; api.status = 'watching'; }
        return null;
      }
      api.status = 'watching';
      let g = null, neutral;
      if (mode === 'head') {
        const dy = f.yaw - base.yaw;
        if (dy < -0.22) g = 'next'; else if (dy > 0.22) g = 'prev';
        neutral = Math.abs(dy) < 0.1;
      } else {
        const rClosed = f.right < base.right * 0.55, lClosed = f.left < base.left * 0.55;
        const rOpen = f.right > base.right * 0.78, lOpen = f.left > base.left * 0.78;
        if (rClosed && lOpen) g = 'next'; else if (lClosed && rOpen) g = 'prev'; // both closed is a blink: nothing
        neutral = rOpen && lOpen;
      }
      if (neutral) armed = true;
      if (!g || !armed) { cand = null; return null; }
      if (!cand || cand.g !== g) { cand = { g, since: t }; return null; }
      if (t - cand.since < HOLD || t - lastTurn < COOLDOWN) return null;
      cand = null; armed = false; lastTurn = t;
      return g;
    },
  };
  return api;
}
