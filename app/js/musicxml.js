// MusicXML (.musicxml / .xml / .mxl) → engraved PDF pages, via OpenSheetMusicDisplay (BSD-3, vendored).
// MusicXML becomes a normal score (annotate, bookmark, setlist…),
// and because the original is kept, it can be re-engraved in any transposition — e.g. a concert-pitch
// part for B♭ trumpet, E♭ alto sax or F horn — in one tap.
import { putFile, getFileBlob } from './db.js';

let osmdLoaded = null;
function loadOsmd() {
  if (window.opensheetmusicdisplay) return Promise.resolve();
  if (!osmdLoaded) osmdLoaded = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'vendor/osmd.min.js';
    s.onload = res; s.onerror = () => { osmdLoaded = null; rej(new Error('Could not load the MusicXML engraver')); };
    document.head.append(s);
  });
  return osmdLoaded;
}

export const XML_EXT = ['musicxml', 'mxl', 'xml'];

// Accepts File/Blob/ArrayBuffer/string; returns the MusicXML text (unzipping .mxl).
export async function readMusicXml(src) {
  let bytes;
  if (typeof src === 'string') return src;
  if (src instanceof ArrayBuffer) bytes = new Uint8Array(src);
  else bytes = new Uint8Array(await src.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { // PK → compressed .mxl
    const files = window.fflate.unzipSync(bytes);
    const dec = n => new TextDecoder().decode(files[n]);
    let root = null;
    if (files['META-INF/container.xml']) root = (dec('META-INF/container.xml').match(/full-path="([^"]+)"/) || [])[1];
    if (!root || !files[root]) root = Object.keys(files).find(n => !n.startsWith('META-INF') && /\.(xml|musicxml)$/i.test(n));
    if (!root) throw new Error('No score inside this .mxl file');
    return dec(root);
  }
  return new TextDecoder().decode(bytes);
}

export function isMusicXml(text) { return /<(score-partwise|score-timewise)\b/.test(text.slice(0, 4000)); }

// What's in a score: pitched notes can be transposed; percussion (<unpitched>) can't.
export function analyzeXml(xml) {
  const pitched = (xml.match(/<pitch>/g) || []).length, unpitched = (xml.match(/<unpitched\b/g) || []).length;
  return { pitched, unpitched, notes: pitched + unpitched };
}

// Plain-language explanation for a file that isn't usable MusicXML (null if it is fine).
export function whyNotMusicXml(name, text) {
  const ext = (name.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
  if (ext === 'pdf' || text.startsWith('%PDF')) return 'That file is still a PDF. In the converter, choose Export (or Save As) › MusicXML, then pick the .musicxml or .mxl file it makes.';
  if (/^(jpe?g|png|heic|heif|gif|webp|tiff?|bmp)$/.test(ext)) return 'That file is a picture, not converted music. Run it through the converter first, then export as MusicXML.';
  if (/^(mscz|mscx)$/.test(ext)) return 'That is a MuseScore file. In MuseScore choose File › Export › MusicXML, then import the .musicxml or .mxl file.';
  if (/^(mid|midi)$/.test(ext)) return 'That is a MIDI file. Open it in MuseScore and export it as MusicXML; MIDI on its own doesn’t contain the notation.';
  if (!isMusicXml(text)) return 'That file isn’t MusicXML. Export from the converter as MusicXML (.musicxml or .mxl).';
  return null;
}

// Friendly checks before engraving. mode: 'import' | 'transpose'
export function checkScoreXml(xml, mode = 'import') {
  const a = analyzeXml(xml);
  if (!a.notes) throw new Error('This file has no notes in it. The converter may not have recognized the page; try a sharper scan, or check the result in MuseScore before exporting.');
  if (mode === 'transpose' && !a.pitched) throw new Error('This part is percussion only (unpitched notes), so there is nothing to transpose.');
  return a;
}

export const TRANSPOSITIONS = [
  { label: 'Concert pitch (as written)', semis: 0 },
  { label: 'B♭ instruments (trumpet, clarinet, tenor sax)', semis: 2 },
  { label: 'E♭ instruments (alto/bari sax, E♭ clarinet)', semis: 9 },
  { label: 'F instruments (horn, English horn)', semis: 7 },
  { label: 'E♭ trumpet', semis: -3 },
  { label: 'Up an octave', semis: 12 },
  { label: 'Down an octave', semis: -12 },
];

// Render to PDF bytes. semis = semitones to transpose the written notes.
function prepareXml(xml, semis, inLabel) {
  // OSMD shows <movement-title>; many files only have <work-title>.
  if (!/<movement-title>/.test(xml)) { const wt = (xml.match(/<work-title>([^<]*)<\/work-title>/) || [])[1]; if (wt) xml = xml.replace(/<work>[\s\S]*?<\/work>/, '').replace(/(<score-partwise[^>]*>|<score-timewise[^>]*>)/, `$1<movement-title>${wt}</movement-title>`); }
  inLabel = inLabel.replace('♭', 'b').replace('♯', '#'); // engraving fonts lack ♭/♯ glyphs
  if (semis && inLabel) xml = xml.replace(/<part-name>([^<]*)<\/part-name>/g, (m, n) => `<part-name>${n.replace(/\s*\(concert pitch\)|\s*in C\b/i, '')} in ${inLabel}</part-name>`);
  return xml;
}
// Staves in one system decide the print size: a one-staff part at about printed-part size,
// voice-and-piano or piano at about the size of a printed song or piano score.
export function zoomFor(osmd) {
  let staves = 0;
  try { for (const inst of osmd.Sheet.Instruments) staves += inst.Staves.length; } catch { staves = 1; }
  return staves <= 1 ? 1.45 : staves === 2 ? 1.05 : staves === 3 ? 0.85 : 0.75;
}

export async function musicXmlToPdf(xml, { semis = 0, title = '', inLabel = '', zoom = 0 } = {}) {
  xml = prepareXml(xml, semis, inLabel);
  await loadOsmd();
  const O = window.opensheetmusicdisplay;
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: '1100px', background: '#fff' });
  document.body.append(host);
  try {
    const osmd = new O.OpenSheetMusicDisplay(host, { backend: 'svg', autoResize: false, pageFormat: 'Letter_P', pageBackgroundColor: '#FFFFFF', drawTitle: true, drawComposer: true, drawPartNames: true, drawingParameters: 'default' });
    await osmd.load(xml);
    try { osmd.EngravingRules.PageTopMargin = 9; osmd.EngravingRules.PageBottomMargin = 6; } catch { }
    osmd.zoom = zoom || zoomFor(osmd); // a single part reads larger; songs and piano scores need room for their systems
    if (semis) { osmd.TransposeCalculator = new O.TransposeCalculator(); osmd.Sheet.Transpose = semis; osmd.updateGraphic(); }
    osmd.render();
    const svgs = [...host.querySelectorAll('svg')];
    if (!svgs.length) throw new Error('Nothing to engrave');
    const { PDFDocument } = window.PDFLib;
    const pdf = await PDFDocument.create();
    pdf.setTitle(title || osmd.Sheet?.TitleString || 'Score');
    const W = 612, H = 792, SCALE = 2.6; // letter, ~190 dpi
    for (const svg of svgs) {
      let vb = svg.viewBox?.baseVal; let vx = vb?.x || 0, vy = vb?.y || 0, sw = vb?.width || svg.width.baseVal.value, sh = vb?.height || svg.height.baseVal.value;
      // grow the page to include anything drawn outside it (OSMD can place the title above the page edge)
      try { const bb = svg.getBBox(), pad = sw * 0.03;
        if (!vb?.width) { vx = 0; vy = 0; }
        const x1 = Math.min(vx, bb.x - pad), y1 = Math.min(vy, bb.y - pad), x2 = Math.max(vx + sw, bb.x + bb.width + pad), y2 = Math.max(vy + sh, bb.y + bb.height + pad);
        vx = x1; vy = y1; sw = x2 - x1; sh = y2 - y1;
        svg.setAttribute('viewBox', `${vx} ${vy} ${sw} ${sh}`); svg.setAttribute('width', sw); svg.setAttribute('height', sh);
      } catch { }
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
      const img = new Image(); img.src = url; await img.decode(); URL.revokeObjectURL(url);
      const c = document.createElement('canvas'); c.width = Math.round(W * SCALE); c.height = Math.round(W * SCALE * sh / sw);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      const png = await new Promise(r => c.toBlob(r, 'image/png'));
      const em = await pdf.embedPng(new Uint8Array(await png.arrayBuffer()));
      const ph = W * sh / sw;
      const page = pdf.addPage([W, Math.max(ph, 100)]);
      page.drawImage(em, { x: 0, y: 0, width: W, height: ph });
    }
    return { bytes: await pdf.save(), title: osmd.Sheet?.TitleString || '', composer: osmd.Sheet?.ComposerString || '' };
  } finally { host.remove(); }
}

// Import: keeps the source XML next to the PDF so it can be re-transposed later.
export async function importMusicXml(file, path) {
  let xml;
  try { xml = await readMusicXml(file); } catch { throw new Error('That file couldn’t be opened. It may be damaged; try exporting it again.'); }
  const why = whyNotMusicXml(file.name || '', xml);
  if (why) throw new Error(why);
  checkScoreXml(xml, 'import');
  let r;
  try { r = await musicXmlToPdf(xml); } catch (e) { throw new Error('Standlight couldn’t engrave this file (' + e.message + '). Open it in MuseScore, check it, and export it again.'); }
  const { addPdf } = await import('./importer.js');
  const { titleFromFilename } = await import('./util.js');
  const name = (r.title || titleFromFilename(file.name)) + '.pdf';
  const res = await addPdf(r.bytes, { name, path, dedupe: false });
  const sc = res.score;
  const srcId = await putFile(new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' }), file.name);
  sc.source = { kind: 'musicxml', fileId: srcId, semis: 0 };
  if (r.composer && !sc.composers.length) sc.composers = [r.composer];
  if (!sc.audio) sc.audio = [];
  const { saveScore } = await import('./db.js');
  await saveScore(sc);
  return res;
}

// Make a transposed copy (a new score, linked as Related to the original).
export async function transposeCopy(sc, semis, label) {
  const blob = await getFileBlob(sc.source.fileId);
  const xml = await blob.text();
  checkScoreXml(xml, 'transpose');
  const total = (sc.source.semis || 0) + semis;
  if (!Number.isFinite(total) || Math.abs(total) > 24) throw new Error('That is more than two octaves from the original. Pick a smaller transposition.');
  const short = label.replace(/\s*\(.*\)$/, '');
  const inLabel = (short.match(/^([A-G][♭♯]?)(?=\s|$)/) || [])[1] || '';
  const r = await musicXmlToPdf(xml, { semis: (sc.source.semis || 0) + semis, inLabel });
  const { addPdf } = await import('./importer.js');
  const res = await addPdf(r.bytes, { name: `${sc.title} (${short}).pdf`, path: sc.path, dedupe: false });
  const n = res.score;
  const { saveScore } = await import('./db.js');
  Object.assign(n, { composers: [...sc.composers], genres: [...(sc.genres || [])], tags: [...(sc.tags || [])], source: { ...sc.source, semis: (sc.source.semis || 0) + semis }, related: [sc.id], relLabel: short });
  sc.related = [...new Set([...(sc.related || []), n.id])];
  await saveScore(n); await saveScore(sc);
  return n;
}

// Attach an externally converted MusicXML file to a PDF/scanned score: imports it next to the original,
// copies its info, and links the two as Related so you can flip between the scan and the clean version.
export async function attachConversion(orig, file) {
  const res = await importMusicXml(file, orig.path);
  const n = res.score;
  const { saveScore } = await import('./db.js');
  Object.assign(n, { title: orig.title, composers: orig.composers?.length ? [...orig.composers] : n.composers, genres: [...(orig.genres || [])], tags: [...(orig.tags || [])], key: orig.key || n.key, related: [...new Set([...(n.related || []), orig.id])], relLabel: 'Converted' });
  orig.related = [...new Set([...(orig.related || []), n.id])];
  await saveScore(n); await saveScore(orig);
  return n;
}

// A converted (MusicXML) version already linked to this score, if any.
export function convertedVersion(sc, scores) {
  if (sc.source?.kind === 'musicxml') return sc;
  return (sc.related || []).map(id => scores.get(id)).find(r => r && !r.deletedAt && r.source?.kind === 'musicxml' && !r.source.semis) || null;
}
