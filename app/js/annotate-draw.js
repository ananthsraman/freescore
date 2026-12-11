// Pure drawing of annotation items + the stamp library.
// Coordinates are normalized to the full (uncropped, rotated) page: x∈[0,1] of width, y∈[0,1] of height.
// Sizes/widths are normalized to page width.

const SERIF = 'Georgia, "Times New Roman", serif';

function textStamp(t, { italic = false, bold = true, font = SERIF, scale = 1 } = {}) {
  return (ctx, s) => {
    const style = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}`;
    let px = Math.round(s * 0.8 * scale);
    ctx.font = `${style}${px}px ${font}`;
    const w = ctx.measureText(t).width, max = s * 1.3;
    if (w > max) { px = Math.max(6, Math.floor(px * max / w)); ctx.font = `${style}${px}px ${font}`; } // long words ("sul pont.") shrink to fit
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(t, 0, 0);
  };
}
const dyn = t => textStamp(t, { italic: true, bold: true, scale: t.length > 2 ? 0.85 : 1 });
const word = t => textStamp(t, { italic: true, bold: false, scale: 0.62 });
function boxed(t) {
  return (ctx, s) => {
    ctx.font = `bold ${Math.round(s * 0.62)}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = Math.max(s * 0.7, ctx.measureText(t).width + s * 0.3);
    ctx.lineWidth = s * 0.07; ctx.strokeRect(-w / 2, -s * 0.4, w, s * 0.8); ctx.fillText(t, 0, s * 0.03);
  };
}
function circled(t) {
  return (ctx, s) => {
    ctx.lineWidth = s * 0.07; ctx.beginPath(); ctx.arc(0, 0, s * 0.38, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `bold ${Math.round(s * 0.46)}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, 0, s * 0.03);
  };
}
const path = fn => (ctx, s) => { ctx.lineWidth = Math.max(1, s * 0.08); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; fn(ctx, s); };

// Stacked valve numbers (e.g. 1 over 3), as brass players write them; "0" means open.
function valveStack(v) {
  return (ctx, s) => {
    const n = v.length, px = Math.round(s * (n === 1 ? .62 : n === 2 ? .46 : .36));
    ctx.font = `bold ${px}px Helvetica, Arial, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [...v].forEach((d, i) => ctx.fillText(d, 0, (i - (n - 1) / 2) * px * .95));
  };
}
export const STAMPS = [
  // Fingering
  ...['0', '1', '2', '3', '4', '5'].map(n => ({ id: 'f' + n, cat: 'Fingering', draw: textStamp(n, { font: 'Helvetica, Arial, sans-serif', scale: 0.8 }) })),
  { id: 'fx1', cat: 'Fingering', draw: textStamp('x1', { font: 'Helvetica, Arial, sans-serif', scale: 0.6 }) },
  { id: 'thumb', cat: 'Fingering', draw: path((c, s) => { c.beginPath(); c.ellipse(0, -s * 0.05, s * 0.18, s * 0.24, 0, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(0, s * 0.19); c.lineTo(0, s * 0.38); c.stroke(); }) },
  // Strings
  // Winds & Brass — valve fingerings are written stacked, the way brass players pencil them in
  ...['0', '1', '2', '3', '12', '13', '23', '123'].map(v => ({ id: 'vlv' + v, cat: 'Winds & Brass', draw: valveStack(v) })),
  { id: 'open', cat: 'Winds & Brass', draw: path((c, s) => { c.beginPath(); c.arc(0, 0, s * .16, 0, Math.PI * 2); c.stroke(); }) },
  { id: 'stopped', cat: 'Winds & Brass', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .22, 0); c.lineTo(s * .22, 0); c.moveTo(0, -s * .22); c.lineTo(0, s * .22); c.stroke(); }) },
  { id: 'tongueT', cat: 'Winds & Brass', draw: textStamp('T', { font: 'Helvetica, Arial, sans-serif', scale: .6 }) },
  { id: 'tongueTK', cat: 'Winds & Brass', draw: textStamp('T K', { font: 'Helvetica, Arial, sans-serif', scale: .5 }) },
  { id: 'tongueTTK', cat: 'Winds & Brass', draw: textStamp('T T K', { font: 'Helvetica, Arial, sans-serif', scale: .45 }) },
  { id: 'mute', cat: 'Winds & Brass', draw: word('mute') }, { id: 'open-w', cat: 'Winds & Brass', draw: word('open') },
  { id: 'straight', cat: 'Winds & Brass', draw: word('str. mute') }, { id: 'cup', cat: 'Winds & Brass', draw: word('cup') }, { id: 'harmon', cat: 'Winds & Brass', draw: word('harmon') },
  { id: 'flz', cat: 'Winds & Brass', draw: word('flz.') }, { id: 'alt', cat: 'Winds & Brass', draw: word('alt.') }, { id: 'trig', cat: 'Winds & Brass', draw: word('3rd slide') },
  { id: 'doit', cat: 'Winds & Brass', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .3, s * .15); c.quadraticCurveTo(s * .15, s * .15, s * .3, -s * .3); c.stroke(); }) },
  { id: 'fall', cat: 'Winds & Brass', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .3, -s * .15); c.quadraticCurveTo(s * .15, -s * .15, s * .3, s * .3); c.stroke(); }) },
  { id: 'scoop', cat: 'Winds & Brass', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .3, s * .3); c.quadraticCurveTo(-s * .2, -s * .05, s * .3, -s * .1); c.stroke(); }) },
  { id: 'shake', cat: 'Winds & Brass', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .35, 0); for (let i = 0; i < 6; i++) c.lineTo(-s * .35 + (i + .5) * s * .12, i % 2 ? s * .1 : -s * .1); c.stroke(); }) },
  { id: 'down', cat: 'Bowing', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .3, s * .25); c.lineTo(-s * .3, -s * .25); c.lineTo(s * .3, -s * .25); c.lineTo(s * .3, s * .25); c.stroke(); c.fillRect(-s * .3, -s * .25, s * .6, s * .12); }) },
  { id: 'up', cat: 'Bowing', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .25, -s * .3); c.lineTo(0, s * .3); c.lineTo(s * .25, -s * .3); c.stroke(); }) },
  { id: 'harm', cat: 'Bowing', draw: path((c, s) => { c.beginPath(); c.arc(0, 0, s * .15, 0, Math.PI * 2); c.stroke(); }) },
  { id: 'lift', cat: 'Bowing', draw: path((c, s) => { c.beginPath(); c.arc(-s * .1, -s * .05, s * .14, Math.PI * .1, Math.PI * 1.1); c.moveTo(s * .1, -s * .05); c.arc(s * .1, -s * .05, s * .14, Math.PI * .1, Math.PI * 1.1); c.stroke(); }) },
  ...['I', 'II', 'III', 'IV'].map(n => ({ id: 'str' + n, cat: 'Bowing', draw: textStamp(n, { scale: 0.7 }) })),
  ...['1', '2', '3', '4', '5', '6'].map(n => ({ id: 'sc' + n, cat: 'Bowing', draw: circled(n) })),
  { id: 'pizz', cat: 'Bowing', draw: word('pizz.') }, { id: 'arco', cat: 'Bowing', draw: word('arco') },
  { id: 'spont', cat: 'Bowing', draw: word('sul pont.') }, { id: 'stasto', cat: 'Bowing', draw: word('sul tasto') },
  { id: 'clegno', cat: 'Bowing', draw: word('col legno') }, { id: 'consord', cat: 'Bowing', draw: word('con sord.') }, { id: 'senzasord', cat: 'Bowing', draw: word('senza sord.') },
  { id: 'wb', cat: 'Bowing', draw: textStamp('WB', { font: 'Helvetica, Arial, sans-serif', scale: .55 }) }, { id: 'lh', cat: 'Bowing', draw: textStamp('LH', { font: 'Helvetica, Arial, sans-serif', scale: .55 }) },
  { id: 'uh', cat: 'Bowing', draw: textStamp('UH', { font: 'Helvetica, Arial, sans-serif', scale: .55 }) }, { id: 'tip', cat: 'Bowing', draw: textStamp('Tip', { font: 'Helvetica, Arial, sans-serif', scale: .5 }) },
  { id: 'frog', cat: 'Bowing', draw: textStamp('Fr.', { font: 'Helvetica, Arial, sans-serif', scale: .5 }) },
  // Articulation
  { id: 'accent', cat: 'Articulation', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .3, -s * .15); c.lineTo(s * .3, 0); c.lineTo(-s * .3, s * .15); c.stroke(); }) },
  { id: 'stacc', cat: 'Articulation', draw: (c, s) => { c.beginPath(); c.arc(0, 0, s * .08, 0, Math.PI * 2); c.fill(); } },
  { id: 'stacciss', cat: 'Articulation', draw: (c, s) => { c.beginPath(); c.moveTo(-s * .07, -s * .2); c.lineTo(s * .07, -s * .2); c.lineTo(0, s * .2); c.fill(); } },
  { id: 'tenuto', cat: 'Articulation', draw: (c, s) => c.fillRect(-s * .28, -s * .04, s * .56, s * .08) },
  { id: 'marcato', cat: 'Articulation', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .2, s * .25); c.lineTo(0, -s * .25); c.lineTo(s * .2, s * .25); c.stroke(); }) },
  { id: 'fermata', cat: 'Articulation', draw: path((c, s) => { c.beginPath(); c.arc(0, s * .15, s * .38, Math.PI, 0); c.stroke(); c.beginPath(); c.arc(0, s * .08, s * .07, 0, Math.PI * 2); c.fill(); }) },
  { id: 'breath', cat: 'Articulation', draw: textStamp('’', { scale: 1.4 }) },
  { id: 'caesura', cat: 'Articulation', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .2, s * .3); c.lineTo(0, -s * .3); c.moveTo(0, s * .3); c.lineTo(s * .2, -s * .3); c.stroke(); }) },
  { id: 'trill', cat: 'Articulation', draw: textStamp('tr', { italic: true, scale: .8 }) },
  { id: 'mordent', cat: 'Articulation', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .35, s * .05); c.lineTo(-s * .2, -s * .12); c.lineTo(-s * .05, s * .12); c.lineTo(s * .1, -s * .12); c.lineTo(s * .25, s * .12); c.lineTo(s * .35, 0); c.stroke(); }) },
  { id: 'turn', cat: 'Articulation', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .35, s * .05); c.bezierCurveTo(-s * .35, -s * .25, -s * .05, -s * .25, 0, 0); c.bezierCurveTo(s * .05, s * .25, s * .35, s * .25, s * .35, -s * .05); c.stroke(); }) },
  { id: 'vib', cat: 'Articulation', draw: word('vib.') }, { id: 'novib', cat: 'Articulation', draw: word('non vib.') },
  // Dynamics
  ...['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff', 'sfz', 'sf', 'fp', 'rfz', 'sub. p'].map(d => ({ id: 'd_' + d, cat: 'Dynamics', draw: dyn(d) })),
  { id: 'cresc', cat: 'Dynamics', draw: word('cresc.') }, { id: 'dim', cat: 'Dynamics', draw: word('dim.') }, { id: 'decresc', cat: 'Dynamics', draw: word('decresc.') },
  { id: 'hairpin<', cat: 'Dynamics', draw: path((c, s) => { c.beginPath(); c.moveTo(s * .45, -s * .15); c.lineTo(-s * .45, 0); c.lineTo(s * .45, s * .15); c.stroke(); }) },
  { id: 'hairpin>', cat: 'Dynamics', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .45, -s * .15); c.lineTo(s * .45, 0); c.lineTo(-s * .45, s * .15); c.stroke(); }) },
  // Accidentals
  { id: 'sharp', cat: 'Accidentals', draw: textStamp('♯', { bold: false, scale: 1.1 }) }, { id: 'flat', cat: 'Accidentals', draw: textStamp('♭', { bold: false, scale: 1.1 }) },
  { id: 'natural', cat: 'Accidentals', draw: textStamp('♮', { bold: false, scale: 1.1 }) },
  { id: 'dsharp', cat: 'Accidentals', draw: path((c, s) => { c.lineWidth = s * .1; c.beginPath(); c.moveTo(-s * .17, -s * .17); c.lineTo(s * .17, s * .17); c.moveTo(s * .17, -s * .17); c.lineTo(-s * .17, s * .17); c.stroke(); }) },
  { id: 'dflat', cat: 'Accidentals', draw: textStamp('♭♭', { bold: false, scale: .9 }) },
  { id: 'cautsharp', cat: 'Accidentals', draw: textStamp('(♯)', { bold: false, scale: .8 }) }, { id: 'cautflat', cat: 'Accidentals', draw: textStamp('(♭)', { bold: false, scale: .8 }) },
  { id: 'cautnat', cat: 'Accidentals', draw: textStamp('(♮)', { bold: false, scale: .8 }) },
  // Tempo & text
  ...['rit.', 'rall.', 'accel.', 'a tempo', 'poco a poco', 'molto', 'subito', 'tempo I', 'meno mosso', 'più mosso', 'div.', 'unis.', 'solo', 'tutti', 'dolce', 'espr.', 'legato', 'simile', 'V.S.', 'tacet', 'loco', '8va', '8vb'].map(t => ({ id: 't_' + t, cat: 'Text', draw: word(t) })),
  // Navigation
  { id: 'segno', cat: 'Navigation', draw: path((c, s) => { c.font = `${Math.round(s * .8)}px ${SERIF}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('S', 0, 0); c.beginPath(); c.moveTo(-s * .25, s * .3); c.lineTo(s * .25, -s * .3); c.stroke(); c.beginPath(); c.arc(-s * .22, -s * .02, s * .05, 0, 7); c.fill(); c.beginPath(); c.arc(s * .22, s * .05, s * .05, 0, 7); c.fill(); }) },
  { id: 'coda', cat: 'Navigation', draw: path((c, s) => { c.beginPath(); c.ellipse(0, 0, s * .2, s * .28, 0, 0, 7); c.moveTo(-s * .38, 0); c.lineTo(s * .38, 0); c.moveTo(0, -s * .4); c.lineTo(0, s * .4); c.stroke(); }) },
  ...['D.C.', 'D.S.', 'D.S. al Coda', 'Fine', 'To Coda', '1.', '2.'].map(t => ({ id: 'n_' + t, cat: 'Navigation', draw: textStamp(t, { italic: true, scale: t.length > 5 ? .45 : .6 }) })),
  { id: 'repL', cat: 'Navigation', draw: (c, s) => { c.fillRect(-s * .2, -s * .4, s * .08, s * .8); c.fillRect(-s * .05, -s * .4, s * .03, s * .8); c.beginPath(); c.arc(s * .12, -s * .12, s * .05, 0, 7); c.arc(s * .12, s * .12, s * .05, 0, 7); c.fill(); } },
  { id: 'repR', cat: 'Navigation', draw: (c, s) => { c.fillRect(s * .12, -s * .4, s * .08, s * .8); c.fillRect(s * .02, -s * .4, s * .03, s * .8); c.beginPath(); c.arc(-s * .12, -s * .12, s * .05, 0, 7); c.arc(-s * .12, s * .12, s * .05, 0, 7); c.fill(); } },
  // Reminders
  { id: 'glasses', cat: 'Reminders', draw: path((c, s) => { c.beginPath(); c.arc(-s * .2, 0, s * .15, 0, 7); c.moveTo(s * .35, 0); c.arc(s * .2, 0, s * .15, 0, 7); c.moveTo(-s * .05, -s * .02); c.quadraticCurveTo(0, -s * .1, s * .05, -s * .02); c.moveTo(-s * .35, -s * .02); c.lineTo(-s * .45, -s * .12); c.moveTo(s * .35, -s * .02); c.lineTo(s * .45, -s * .12); c.stroke(); }) },
  { id: 'eye', cat: 'Reminders', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .4, 0); c.quadraticCurveTo(0, -s * .35, s * .4, 0); c.quadraticCurveTo(0, s * .35, -s * .4, 0); c.stroke(); c.beginPath(); c.arc(0, 0, s * .1, 0, 7); c.fill(); }) },
  { id: 'warn', cat: 'Reminders', draw: textStamp('!', { scale: 1.1 }) }, { id: 'warn2', cat: 'Reminders', draw: textStamp('!!', { scale: 1 }) },
  { id: 'q', cat: 'Reminders', draw: textStamp('?', { scale: 1 }) },
  { id: 'watch', cat: 'Reminders', draw: boxed('WATCH') }, { id: 'count', cat: 'Reminders', draw: boxed('COUNT') },
  { id: 'breathe', cat: 'Reminders', draw: word('breathe') }, { id: 'slow', cat: 'Reminders', draw: word('slow down') }, { id: 'rush', cat: 'Reminders', draw: word("don't rush") },
  { id: 'tune', cat: 'Reminders', draw: word('tune!') }, { id: 'shift', cat: 'Reminders', draw: word('shift') },
  { id: 'arrowup', cat: 'Reminders', draw: path((c, s) => { c.beginPath(); c.moveTo(0, s * .35); c.lineTo(0, -s * .35); c.moveTo(-s * .17, -s * .17); c.lineTo(0, -s * .35); c.lineTo(s * .17, -s * .17); c.stroke(); }) },
  { id: 'arrowdown', cat: 'Reminders', draw: path((c, s) => { c.beginPath(); c.moveTo(0, -s * .35); c.lineTo(0, s * .35); c.moveTo(-s * .17, s * .17); c.lineTo(0, s * .35); c.lineTo(s * .17, s * .17); c.stroke(); }) },
  { id: 'check', cat: 'Reminders', draw: path((c, s) => { c.beginPath(); c.moveTo(-s * .3, 0); c.lineTo(-s * .08, s * .22); c.lineTo(s * .32, -s * .25); c.stroke(); }) },
  { id: 'star', cat: 'Reminders', draw: textStamp('★', { bold: false, scale: .9 }) },
  // Rehearsal / piano
  ...['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map(l => ({ id: 'r' + l, cat: 'Rehearsal', draw: boxed(l) })),
  { id: 'ped', cat: 'Piano', draw: textStamp('Ped.', { italic: true, scale: .6 }) }, { id: 'pedup', cat: 'Piano', draw: textStamp('✱', { bold: false, scale: .8 }) },
  { id: 'rh', cat: 'Piano', draw: textStamp('R.H.', { scale: .5 }) }, { id: 'lhand', cat: 'Piano', draw: textStamp('L.H.', { scale: .5 }) },
  { id: 'md', cat: 'Piano', draw: textStamp('m.d.', { italic: true, scale: .5 }) }, { id: 'mg', cat: 'Piano', draw: textStamp('m.g.', { italic: true, scale: .5 }) },
  { id: 'una', cat: 'Piano', draw: word('una corda') }, { id: 'tre', cat: 'Piano', draw: word('tre corde') },
];
export const STAMP_MAP = new Map(STAMPS.map(s => [s.id, s]));
export const STAMP_CATS = [...new Set(STAMPS.map(s => s.cat))];

export function registerCustomStamps(list) {
  for (const cs of list || []) {
    if (STAMP_MAP.has(cs.id)) continue;
    const st = { id: cs.id, cat: 'Custom', custom: cs };
    if (cs.kind === 'text') st.draw = textStamp(cs.text, { italic: !!cs.italic, scale: cs.text.length > 4 ? .55 : .8 });
    else if (cs.kind === 'ink') st.draw = (c, s) => drawInkStamp(c, s, cs);
    STAMPS.push(st); STAMP_MAP.set(st.id, st);
  }
  if (!STAMP_CATS.includes('Custom') && list && list.length) STAMP_CATS.push('Custom');
}
function drawInkStamp(c, s, cs) {
  c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = Math.max(1, s * (cs.w || 0.05));
  for (const stroke of cs.strokes || []) {
    c.beginPath();
    for (let i = 0; i < stroke.length; i += 2) { const x = (stroke[i] - .5) * s, y = (stroke[i + 1] - .5) * s; i ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.stroke();
  }
}

export function drawStamp(ctx, id, x, y, size, color) {
  const st = STAMP_MAP.get(id); if (!st) return;
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = color; ctx.strokeStyle = color;
  st.draw(ctx, size); ctx.restore();
}

// ---------- Items ----------
export function drawItems(ctx, items, W, H, crop) {
  const c = crop || { x: 0, y: 0, w: 1, h: 1 };
  const X = x => (x - c.x) / c.w * W, Y = y => (y - c.y) / c.h * H, S = v => v / c.w * W;
  for (const it of items) drawItem(ctx, it, X, Y, S);
}

export function drawItem(ctx, it, X, Y, S) {
  ctx.save();
  ctx.globalAlpha = it.a ?? 1;
  const col = it.c || '#1a5fb4';
  ctx.strokeStyle = col; ctx.fillStyle = col;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (it.t === 'hl') { ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = it.a ?? .38; ctx.lineCap = 'butt'; }
  switch (it.t) {
    case 'ink': case 'hl': case 'white': {
      const p = it.p; if (!p || p.length < 3) break;
      const base = S(it.w || 0.004);
      if (it.t === 'white') { ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; }
      if (p.length === 3) { ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), base / 2, 0, 7); ctx.fill(); break; }
      const pressure = it.t === 'ink' && it.pr;
      if (!pressure) {
        ctx.lineWidth = base;
        ctx.beginPath(); ctx.moveTo(X(p[0]), Y(p[1]));
        for (let i = 3; i < p.length - 3; i += 3) {
          const mx = (X(p[i]) + X(p[i + 3])) / 2, my = (Y(p[i + 1]) + Y(p[i + 4])) / 2;
          ctx.quadraticCurveTo(X(p[i]), Y(p[i + 1]), mx, my);
        }
        ctx.lineTo(X(p[p.length - 3]), Y(p[p.length - 2]));
        ctx.stroke();
      } else {
        for (let i = 3; i < p.length; i += 3) {
          ctx.lineWidth = base * (0.35 + 1.1 * ((p[i + 2] + p[i - 1]) / 2 || 0.5));
          ctx.beginPath(); ctx.moveTo(X(p[i - 3]), Y(p[i - 2])); ctx.lineTo(X(p[i]), Y(p[i + 1])); ctx.stroke();
        }
      }
      break;
    }
    case 'line': case 'arrow': case 'rect': case 'ellipse': case 'cresc': case 'decresc': case 'bracket': case 'slur': case 'fillrect': {
      ctx.lineWidth = S(it.w || 0.003);
      const x1 = X(it.x1), y1 = Y(it.y1), x2 = X(it.x2), y2 = Y(it.y2);
      ctx.beginPath();
      if (it.t === 'line' || it.t === 'arrow') {
        ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        if (it.t === 'arrow') { const a = Math.atan2(y2 - y1, x2 - x1), L = Math.max(10, ctx.lineWidth * 4); ctx.moveTo(x2, y2); ctx.lineTo(x2 - L * Math.cos(a - .45), y2 - L * Math.sin(a - .45)); ctx.moveTo(x2, y2); ctx.lineTo(x2 - L * Math.cos(a + .45), y2 - L * Math.sin(a + .45)); }
      } else if (it.t === 'rect') ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      else if (it.t === 'fillrect') { ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); break; }
      else if (it.t === 'ellipse') ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, 7);
      else if (it.t === 'cresc' || it.t === 'decresc') {
        const open = Math.max(8, Math.abs(y2 - y1) || ctx.lineWidth * 6) / 2; const my = (y1 + y2) / 2;
        const [nx, wx] = it.t === 'cresc' ? [x1, x2] : [x2, x1];
        ctx.moveTo(wx, my - open); ctx.lineTo(nx, my); ctx.lineTo(wx, my + open);
      } else if (it.t === 'bracket') { const d = (y2 - y1) > 0 ? -8 : 8; ctx.moveTo(x1, y1 + d); ctx.lineTo(x1, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + d); }
      else if (it.t === 'slur') { const mx = (x1 + x2) / 2, my = Math.min(y1, y2) - Math.abs(x2 - x1) * .22; ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); }
      ctx.stroke();
      break;
    }
    case 'text': {
      const sz = S(it.s || 0.025);
      ctx.font = `${it.i ? 'italic ' : ''}${it.b ? 'bold ' : ''}${Math.max(6, Math.round(sz))}px ${it.f || SERIF}`;
      ctx.textBaseline = 'top';
      (it.text || '').split('\n').forEach((line, i) => ctx.fillText(line, X(it.x), Y(it.y) + i * sz * 1.2));
      break;
    }
    case 'stamp': drawStamp(ctx, it.s, X(it.x), Y(it.y), S(it.z || 0.04), col); break;
  }
  ctx.restore();
}

// Hit testing (normalized coords; aspect = page height/width so distances are fair)
export function itemBounds(it, aspect = 1.3) {
  if (it.p) { let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9; for (let i = 0; i < it.p.length; i += 3) { x1 = Math.min(x1, it.p[i]); x2 = Math.max(x2, it.p[i]); y1 = Math.min(y1, it.p[i + 1]); y2 = Math.max(y2, it.p[i + 1]); } const pad = (it.w || .004) / 2; return { x1: x1 - pad, y1: y1 - pad / aspect, x2: x2 + pad, y2: y2 + pad / aspect }; }
  if (it.t === 'text') { const s = it.s || .025; const lines = (it.text || '').split('\n'); const w = Math.max(...lines.map(l => l.length)) * s * .55; return { x1: it.x, y1: it.y, x2: it.x + w, y2: it.y + lines.length * s * 1.2 / aspect }; }
  if (it.t === 'stamp') { const z = (it.z || .04) / 2; return { x1: it.x - z, y1: it.y - z / aspect, x2: it.x + z, y2: it.y + z / aspect }; }
  return { x1: Math.min(it.x1, it.x2), y1: Math.min(it.y1, it.y2), x2: Math.max(it.x1, it.x2), y2: Math.max(it.y1, it.y2) };
}
export function hitItem(it, x, y, r = 0.012, aspect = 1.3) {
  if (it.p) {
    const rr = r + (it.w || .004) / 2;
    // distance to each segment, not just each point: a ruler line has only two points, far apart
    const P = it.p, n = P.length / 3;
    for (let i = 0; i < n; i++) {
      const ax = P[i * 3], ay = P[i * 3 + 1] * aspect, px = x, py = y * aspect;
      let qx = ax, qy = ay;
      if (i + 1 < n) {
        const bx = P[i * 3 + 3], by = P[i * 3 + 4] * aspect, vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
        const t = L ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L)) : 0;
        qx = ax + t * vx; qy = ay + t * vy;
      }
      if ((px - qx) ** 2 + (py - qy) ** 2 < rr * rr) return true;
    }
    return false;
  }
  const b = itemBounds(it, aspect);
  return x >= b.x1 - r && x <= b.x2 + r && y >= b.y1 - r && y <= b.y2 + r;
}
// Scale a marking by k around (ox, oy). x and y are fractions of the page's width and height,
// so scaling both by k keeps shapes in proportion on screen. Line widths and sizes scale too.
export function scaleItem(it, ox, oy, k) {
  const sx = x => ox + (x - ox) * k, sy = y => oy + (y - oy) * k;
  if (it.p) { for (let i = 0; i < it.p.length; i += 3) { it.p[i] = sx(it.p[i]); it.p[i + 1] = sy(it.p[i + 1]); } it.w = (it.w || .004) * k; return; }
  if ('x1' in it) { it.x1 = sx(it.x1); it.x2 = sx(it.x2); it.y1 = sy(it.y1); it.y2 = sy(it.y2); if (it.w) it.w *= k; return; }
  it.x = sx(it.x); it.y = sy(it.y);
  if (it.t === 'stamp') it.z = (it.z || .04) * k;
  else if (it.t === 'text') it.s = (it.s || .025) * k;
}
export function moveItem(it, dx, dy) {
  if (it.p) { for (let i = 0; i < it.p.length; i += 3) { it.p[i] += dx; it.p[i + 1] += dy; } }
  else if ('x1' in it) { it.x1 += dx; it.x2 += dx; it.y1 += dy; it.y2 += dy; }
  else { it.x += dx; it.y += dy; }
}

// Spoken names for stamps (VoiceOver reads these; the buttons only show a drawing).
const STAMP_NAMES = {
  fx1: 'Fingering x1', thumb: 'Thumb', open: 'Open', stopped: 'Stopped', tongueT: 'Single tongue (T)', tongueTK: 'Double tongue (T-K)', tongueTTK: 'Triple tongue (T-T-K)',
  mute: 'Mute', 'open-w': 'Open wah', straight: 'Straight mute', cup: 'Cup mute', harmon: 'Harmon mute', flz: 'Flutter tongue', alt: 'Alternate fingering', trig: 'Trigger', doit: 'Doit', fall: 'Fall', scoop: 'Scoop', shake: 'Shake',
  down: 'Down bow', up: 'Up bow', harm: 'Harmonic', lift: 'Bow lift', sc1: 'String 1', sc2: 'String 2', sc3: 'String 3', sc4: 'String 4', sc5: 'String 5', sc6: 'String 6', pizz: 'Pizzicato', arco: 'Arco', spont: 'Sul ponticello', stasto: 'Sul tasto', clegno: 'Col legno',
  consord: 'Con sordino', senzasord: 'Senza sordino', wb: 'Whole bow', lh: 'Lower half', uh: 'Upper half', tip: 'At the tip', frog: 'At the frog',
  accent: 'Accent', stacc: 'Staccato', stacciss: 'Staccatissimo', tenuto: 'Tenuto', marcato: 'Marcato', fermata: 'Fermata', breath: 'Breath mark', caesura: 'Caesura', trill: 'Trill', mordent: 'Mordent', turn: 'Turn', vib: 'Vibrato', novib: 'No vibrato',
  cresc: 'Crescendo', dim: 'Diminuendo', decresc: 'Decrescendo', 'hairpin<': 'Crescendo hairpin', 'hairpin>': 'Diminuendo hairpin',
  sharp: 'Sharp', flat: 'Flat', natural: 'Natural', dsharp: 'Double sharp', dflat: 'Double flat', cautsharp: 'Courtesy sharp', cautflat: 'Courtesy flat', cautnat: 'Courtesy natural',
  segno: 'Segno', coda: 'Coda', repL: 'Start repeat', repR: 'End repeat',
  glasses: 'Glasses: look ahead', eye: 'Watch', warn: 'Warning', warn2: 'Careful', q: 'Question', watch: 'Watch the conductor', count: 'Count', breathe: 'Breathe', slow: 'Slow down', rush: "Don't rush", tune: 'Tune', shift: 'Shift', arrowup: 'Arrow up', arrowdown: 'Arrow down', check: 'Check mark', star: 'Star',
  ped: 'Pedal down', pedup: 'Pedal up', rh: 'Right hand', lhand: 'Left hand', md: 'Main droite (right hand)', mg: 'Main gauche (left hand)', una: 'Una corda', tre: 'Tre corde',
};
export function stampName(st) {
  const id = typeof st === 'string' ? st : st?.id || '';
  if (STAMP_NAMES[id]) return STAMP_NAMES[id];
  let m;
  if ((m = id.match(/^f(\d)$/))) return 'Finger ' + m[1];
  if ((m = id.match(/^vlv(\d+)$/))) { const v = m[1].split(''); return v[0] === '0' ? 'Open (no valves)' : v.length === 1 ? 'Valve ' + v[0] : 'Valves ' + v.slice(0, -1).join(', ') + ' and ' + v.at(-1); }
  if ((m = id.match(/^str(I+V?|IV)$/))) return 'String ' + m[1];
  if ((m = id.match(/^r([A-Z])$/))) return 'Rehearsal mark ' + m[1];
  if ((m = id.match(/^[dtn]_(.+)$/))) return m[1];
  const obj = typeof st === 'object' ? st : STAMP_MAP.get(id);
  return obj?.text || obj?.name || id;
}
