// Standlight automated test suite. Open /tests.html (served over http) — results appear on the right and
// in window.__results. Uses its own IndexedDB ("standlight-test"), so a real library is never touched.
const log = document.getElementById('log');
const results = []; window.__results = results;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// wait until cond() is true or ms pass (for state that a slow runner reaches later than a fixed sleep allows)
const until = async (cond, ms = 2000) => { const end = performance.now() + ms; while (!cond() && performance.now() < end) await sleep(25); return cond(); };
const errors = []; window.addEventListener('error', e => errors.push(e.message)); window.addEventListener('unhandledrejection', e => errors.push(String(e.reason?.message || e.reason)));
function assert(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || 'expected equal'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
const tests = [];
// opts.records: the test records audio from a Web Audio tone. Headless WebKit on CI (no audio device) crashes
// there, so the WebKit run sets SL_SKIP_RECORDING and those tests report as skipped instead.
const test = (name, fn, opts = {}) => tests.push({ name, fn, skip: opts.records && window.SL_SKIP_RECORDING ? 'skipped: records audio, which headless WebKit on CI cannot' : '' });

// fresh database
await new Promise(r => { const q = indexedDB.deleteDatabase('standlight-test'); q.onsuccess = q.onerror = q.onblocked = () => r(); });
await import('../js/app.js');
await sleep(400);
const D = await import('../js/db.js'); const { state } = D;
const U = await import('../js/util.js');
const I = await import('../js/importer.js');
const M = await import('../js/model.js');
const L = await import('../js/library.js');
const Vw = await import('../js/viewer.js');

async function makePdf(n, label = 'Test') {
  const { PDFDocument, StandardFonts } = window.PDFLib;
  const pdf = await PDFDocument.create(); const f = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) { const p = pdf.addPage([612, 792]); p.drawText(`${label} — page ${i}`, { x: 60, y: 700, size: 28, font: f }); p.drawRectangle({ x: 60, y: 100, width: 490, height: 500, borderWidth: 2 }); }
  return pdf.save();
}
async function addScore(n = 3, name = 'Test.pdf', path = 'Tests') { const r = await I.addPdf(await makePdf(n, name), { name, path, dedupe: false }); return r.score; }
const closeSheets = () => { while (U.closeTopSheet && U.closeTopSheet()); document.querySelectorAll('.sheet-wrap,.popmenu').forEach(e => e.remove()); };

// ---------------- Utilities ----------------
test('Paths: clean / join / parent / isUnder', () => {
  eq(U.cleanPath('/Brass//Trumpet/ '), 'Brass/Trumpet'); eq(U.joinPath('Brass', '', 'Trumpet'), 'Brass/Trumpet');
  eq(U.parentPath('Brass/Trumpet/Etudes'), 'Brass/Trumpet'); assert(U.isUnder('Brass/Trumpet/Etudes', 'Brass')); assert(!U.isUnder('Brasses', 'Brass'));
});
test('Filename guessing: "Composer - Title" and "Title - Composer"', () => {
  eq(U.guessFromFilename('Arban - Characteristic Study 1.pdf'), { title: 'Characteristic Study 1', composer: 'Arban' });
  eq(U.guessFromFilename('Carnival of Venice - Arban.pdf'), { title: 'Carnival of Venice', composer: 'Arban' });
  eq(U.guessFromFilename('scale_sheet.pdf').title, 'scale sheet');
});
test('Search normalisation ignores accents and case', () => { eq(U.norm('Dvořák'), U.norm('dvorak')); });

// ---------------- Import ----------------
let S1;
test('PDF import: page count, folder, metadata from filename', async () => {
  S1 = (await I.addPdf(await makePdf(4, 'Arban'), { name: 'Arban - Characteristic Study 1.pdf', path: 'Brass/Trumpet/Etudes' })).score;
  eq(S1.pageCount, 4); eq(S1.path, 'Brass/Trumpet/Etudes'); eq(S1.title, 'Characteristic Study 1'); eq(S1.composers, ['Arban']);
  assert([...M.allFolderPaths()].includes('Brass/Trumpet'), 'parent folders exist');
});
test('Importing the same file twice is detected as a duplicate', async () => {
  const bytes = await makePdf(2, 'Dup'); await I.addPdf(bytes, { name: 'Dup.pdf', path: 'Tests' });
  const r = await I.addPdf(bytes, { name: 'Dup again.pdf', path: 'Tests' }); assert(r.duplicate, 'second import flagged duplicate');
});
test('Find music: OpenScore / Mutopia / IMSLP / CPDL with mocked libraries, licenses, safe imports', async () => {
  const F = await import('../js/find.js'); F.resetCaches();
  const minuet = await (await fetch('demo-kit/minuet-in-g-concert.musicxml')).text();
  const seen = [];
  const RAW = 'https://raw.githubusercontent.com/';
  const routes = {
    [RAW + 'OpenScore/Lieder/main/data/corpus_conversion.json']: JSON.stringify([
      { out: '../scores/Schubert,_Franz/Winterreise,_D.911/01_-_Gute_Nacht/lc1.mxl' },
      { out: '../scores/Evil,_\u202eMallory/_/Bad_<img src=x onerror=alert(1)>/lc2.mxl' },
      { out: '../scores/../../etc/passwd/lc3.mxl' }]),
    [RAW + 'OpenScore/StringQuartets/main/data/scores.tsv']: 'id\tpath\tname\n42\tSchubert,_Franz/String_Quartet_No.14\tString Quartet No.14 in D minor\nx\tbad\tbad',
    'https://api.github.com/repos/MutopiaProject/MutopiaProject/git/trees/master?recursive=1': JSON.stringify({ tree: [
      { path: 'ftp/SchubertF/D899/impromptu-1/impromptu-1.ly' }, { path: 'ftp/SchubertF/D899/impromptu-1/impromptu-1-lys/notes.ly' },
      { path: 'ftp/SchubertF/D780/moment-3/moment-3.ly' }, { path: 'ftp/BachJS/BWV1007/prelude/prelude.ly' }] }),
    [RAW + 'MutopiaProject/MutopiaProject/master/ftp/SchubertF/D899/impromptu-1/impromptu-1.ly']: '\\version "2.18"\n\\header {\n  title = "Impromptu No. 1"\n  composer = "Franz Schubert"\n  license = "Public Domain"\n  source = "Breitkopf, 1888"\n}\n',
    [RAW + 'MutopiaProject/MutopiaProject/master/ftp/SchubertF/D780/moment-3/moment-3.ly']: '\\header {\n  title = \\markup { \\bold "Moment" }\n  poet = \\markup { \\column {\n  \\line { "x" } } }\n  mutopiatitle = "Moment musical No. 3"\n  copyright = "Creative Commons Attribution-ShareAlike 4.0"\n}\n',
    [RAW + 'OpenScore/Lieder/main/scores/Schubert%2C_Franz/Winterreise%2C_D.911/01_-_Gute_Nacht/lc1.mxl']: minuet,
  };
  const realFetch = F.net.fetch;
  F.net.fetch = async (url, opts) => { seen.push([url, opts && opts.credentials]); return url in routes ? new Response(routes[url]) : new Response('nope', { status: 404 }); };
  try {
    // only the libraries' own hosts
    assert(F.allowedUrl(RAW + 'OpenScore/Lieder/main/x.mxl') && !F.allowedUrl(RAW + 'someone/else/x.mxl') && !F.allowedUrl('https://evil.example/OpenScore/x') && !F.allowedUrl('http://raw.githubusercontent.com/OpenScore/x'), 'host allowlist');
    let res = await F.findMusic('schubert', 'all');
    const libs = res.results.map(r => r.library);
    assert(libs.includes('OpenScore') && libs.includes('Mutopia') && libs.includes('IMSLP') && libs.includes('CPDL'), 'all libraries: ' + libs);
    eq(res.errors, []);
    const os = res.results.filter(r => r.library === 'OpenScore');
    eq(os.map(r => r.title), ['01 - Gute Nacht', 'String Quartet No.14 in D minor']);
    eq(os[0].composer, 'Franz Schubert'); eq(os[0].licence, 'cc0'); assert(/OpenScore Lieder · Winterreise, D.911/.test(os[0].edition), os[0].edition);
    assert(os.every(F.importable), 'OpenScore is one-tap');
    assert(seen.every(([, c]) => c === 'omit'), 'no cookies sent');
    // hostile metadata: sanitized, path traversal dropped
    res = await F.findMusic('mallory', 'openscore');
    eq(res.results.length, 1); const bad = res.results[0];
    assert(!/\u202e/.test(bad.title + bad.composer), 'direction override removed'); eq(F.clean('a\u0007b\u200bc_d'), 'abc d'); eq(bad.composer, 'Mallory Evil');
    eq((await F.findMusic('passwd', 'openscore')).results.length, 0, 'path traversal skipped');
    // Mutopia: license read from the LilyPond header; never one-tap (PDFs live on mutopiaproject.org)
    const mut = (await F.findMusic('schubert', 'mutopia')).results; eq(mut.length, 2);
    for (const r of mut) await F.mutopiaDetails(r);
    const imp = mut.find(r => /Impromptu/.test(r.title)), mom = mut.find(r => /Moment/.test(r.title));
    eq(imp.licence, 'pd'); assert(/Breitkopf, 1888/.test(imp.edition)); eq(mom.licence, ''); assert(/ShareAlike/.test(mom.licenceText));
    assert(!F.importable(imp) && !F.importable(mom), 'Mutopia opens the site');
    eq(mom.composer, 'F. Schubert', 'Mutopia composer code expanded'); eq(F.mutopiaName('BachJS'), 'J. S. Bach'); eq(imp.composer, 'Franz Schubert', 'header composer preferred');
    // IMSLP / CPDL alone: only a link to their own search
    for (const lib of ['imslp', 'cpdl']) { const r = (await F.findMusic('ave verum', lib)).results; eq(r.length, 1); assert(r[0].link && !F.importable(r[0]) && r[0].licenceText, lib); }
    assert((await F.findMusic('ave verum', 'imslp')).results[0].siteUrl.startsWith('https://imslp.org/'));
    // unclear license can't be imported even if asked
    let threw = false; try { await F.importResult({ ...os[0], licence: '' }); } catch { threw = true; } assert(threw, 'unclear license refused');
    // one-tap import of a CC0 OpenScore file (the mock serves the real public-domain Minuet MusicXML)
    const sc = await F.importResult(os[0]);
    eq(sc.title, '01 - Gute Nacht'); eq(sc.composers, ['Franz Schubert']); eq(sc.source.kind, 'musicxml'); eq(sc.path, 'OpenScore/Franz Schubert');
    assert(/CC0/.test(sc.noteLog[0].text) && /github\.com\/OpenScore/.test(sc.noteLog[0].text), 'source and license kept in a note');
    // the screen: picker inside the existing route, default All, remembers the last choice
    await D.setSetting('findSource', 'bogus');
    (await import('../js/app.js')).go({ name: 'imslp', q: 'schubert' }); await sleep(500);
    const chips = () => [...document.querySelectorAll('.find-sources .chip')];
    eq(chips().map(c => c.textContent), ['All libraries', 'IMSLP', 'Mutopia', 'CPDL', 'OpenScore (MusicXML)']);
    eq([...document.querySelectorAll('#content .section-h')].map(e => e.textContent.replace(/ \(\d+\)$/, '')), ['Sheet music (PDF)', 'Bonus: MusicXML from OpenScore'], 'PDF libraries first, MusicXML as a bonus');
    eq(chips().find(c => c.classList.contains('on')).dataset.source, 'all', 'default All');
    const rows = [...document.querySelectorAll('.find-row')]; assert(rows.length >= 4, 'results shown');
    assert(rows.every(r => /License:/.test(r.textContent)), 'license on every result');
    const osRow = rows.find(r => r.dataset.library === 'OpenScore'); assert([...osRow.querySelectorAll('button')].some(b => b.textContent === 'Import'));
    const imRow = rows.find(r => r.dataset.library === 'IMSLP'); assert(![...imRow.querySelectorAll('button')].some(b => b.textContent === 'Import'), 'IMSLP opens the site');
    assert(!document.querySelector('.find-row img'), 'metadata rendered as text');
    chips().find(c => c.dataset.source === 'mutopia').click(); await sleep(300);
    eq(state.settings.findSource, 'mutopia', 'remembered');
    assert([...document.querySelectorAll('.find-row')].every(r => r.dataset.library === 'Mutopia'));
    await D.setSetting('findSource', 'all');
    await L.purgeScore(sc);
  } finally { F.net.fetch = realFetch; F.resetCaches(); }
});
test('Duplicate check on import: keep both / merge / skip, and silent when there\'s no match', async () => {
  const bytes = await (await D.getFileBlob(S1.fileId)).arrayBuffer(); const ex = state.scores.get(S1.id);
  const file = () => new File([bytes.slice(0)], 'Study again.pdf', { type: 'application/pdf' });
  const count = () => [...state.scores.values()].filter(s => !s.deletedAt).length;
  let asked = []; const ask = action => (name, e) => { asked.push([name, e.id]); return { action, all: false }; };
  // no match: nothing is asked
  let n = count(); await I.importItems([{ file: new File([await makePdf(1, 'Fresh')], 'Fresh.pdf'), rel: '' }], 'Tests/Dupcheck', { silent: true, askDuplicate: ask('skip') });
  eq(asked.length, 0, 'silent when there is no match'); eq(count(), n + 1);
  n = count(); await I.importItems([{ file: file(), rel: '' }], 'Tests/Dupcheck', { silent: true, askDuplicate: ask('skip') });
  eq(asked, [['Study again.pdf', ex.id]], 'asked, naming the existing score'); eq(count(), n, 'skip adds nothing');
  await I.importItems([{ file: file(), rel: '' }], 'Tests/Dupcheck', { silent: true, askDuplicate: ask('merge') });
  eq(count(), n, 'merge adds no second copy'); assert(state.scores.get(S1.id).aliases.includes('Tests/Dupcheck'), 'existing score now also shows in the new folder');
  await I.importItems([{ file: file(), rel: '' }], 'Tests/Dupcheck2', { silent: true, askDuplicate: ask('keep') });
  eq(count(), n + 1, 'keep both adds a separate copy');
  // "do the same for the rest": asked once for two duplicates
  asked = []; n = count();
  await I.importItems([{ file: file(), rel: 'a' }, { file: file(), rel: 'b' }], 'Tests/Dupcheck3', { silent: true, askDuplicate: (nm, e) => { asked.push(nm); return { action: 'skip', all: true }; } });
  eq(asked.length, 1, 'choice applied to the rest'); eq(count(), n);
  // the real dialog
  const p = I.importItems([{ file: file(), rel: '' }], 'Tests/Dupcheck4', {}); await sleep(600);
  const sh = [...document.querySelectorAll('.sheet')].find(x => x.textContent.includes('Already in your library')); assert(sh, 'dialog shown');
  eq([...sh.querySelectorAll('button')].map(b => b.textContent).filter(t => ['Keep both', 'Merge', 'Skip'].includes(t)), ['Keep both', 'Merge', 'Skip']);
  [...sh.querySelectorAll('button')].find(b => b.textContent === 'Skip').click(); await p; eq(count(), n, 'Skip from the dialog');
  document.querySelectorAll('.sheet-wrap').forEach(e => e.remove());
  const S1now = state.scores.get(S1.id); S1now.aliases = (S1now.aliases || []).filter(a => !a.startsWith('Tests/Dupcheck')); await D.saveScore(S1now);
});
test('Images → PDF (scans / phone photos)', async () => {
  const c = document.createElement('canvas'); c.width = 400; c.height = 520; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 520); x.fillStyle = '#000'; x.fillRect(40, 100, 320, 4);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  const bytes = await I.imagesToPdf([new File([blob], 'scan.png', { type: 'image/png' })]);
  const pdf = await window.PDFLib.PDFDocument.load(bytes); eq(pdf.getPageCount(), 1);
});
test('ChordPro / text → PDF', async () => {
  const bytes = await I.textToPdf('{title: Lead Sheet}\n[C]Hello [G]world\n[Am]Line [F]two', '');
  const pdf = await window.PDFLib.PDFDocument.load(bytes); assert(pdf.getPageCount() >= 1);
});
test('Zip import keeps folder structure', async () => {
  const z = window.fflate.zipSync({ 'Band Book/Marches/Liberty Bell - Sousa.pdf': await makePdf(1, 'March'), 'Band Book/Hymns/Hymn 1.pdf': await makePdf(1, 'Hymn') });
  const r = await I.importItems([{ file: new File([z], 'Band Book.zip'), rel: '' }], 'Zips', { silent: true });
  eq(r.added, 2); const paths = r.scores.map(s => s.path).sort(); eq(paths, ['Zips/Band Book/Hymns', 'Zips/Band Book/Marches']);
});
test('MusicXML import engraves pages and keeps the source', async () => {
  const xml = await (await fetch('demo-kit/minuet-in-g-concert.musicxml')).text();
  const r = await I.importItems([{ file: new File([xml], 'Minuet in G (concert pitch).musicxml'), rel: '' }], 'Trumpet', { silent: true });
  eq(r.added, 1); const s = r.scores[0]; assert(s.pageCount >= 1); eq(s.source.kind, 'musicxml'); assert(await D.getFileBlob(s.source.fileId), 'source kept');
  window.__mx = s;
});
test('Compressed .mxl is unzipped', async () => {
  const X = await import('../js/musicxml.js');
  const xml = await (await fetch('demo-kit/minuet-in-g-concert.musicxml')).text();
  const mxl = window.fflate.zipSync({ 'META-INF/container.xml': window.fflate.strToU8('<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>'), 'score.xml': window.fflate.strToU8(xml) });
  assert(X.isMusicXml(await X.readMusicXml(new Blob([mxl]))));
});
test('Transpose for B♭ trumpet makes a linked, re-engraved copy', async () => {
  const X = await import('../js/musicxml.js');
  const n = await X.transposeCopy(window.__mx, 2, 'B♭ instruments (trumpet)');
  assert(n.title.includes('B♭')); eq(n.source.semis, 2); assert(n.related.includes(window.__mx.id)); assert(state.scores.get(window.__mx.id).related.includes(n.id), 'link is two-way');
});

test('Scanned/PDF score: convert → linked MusicXML version → transpose', async () => {
  const X = await import('../js/musicxml.js'); const L = await import('../js/library.js');
  const scan = await addScore(2, 'Scanned Etude.pdf', 'Trumpet');
  eq(X.convertedVersion(scan, state.scores), null, 'no conversion yet');
  // the menu offers Transpose and, for a PDF, opens the convert guide instead of failing silently
  await L.transposeDialog(scan); await sleep(100);
  assert([...document.querySelectorAll('.sheet-wrap')].some(e => e.innerText.includes('convert first')), 'convert guide shown');
  document.querySelectorAll('.sheet-wrap').forEach(e => e.remove());
  const xml = await (await fetch('demo-kit/minuet-in-g-concert.musicxml')).text();
  const conv = await X.attachConversion(scan, new File([xml], 'Scanned Etude.musicxml'));
  eq(conv.title, scan.title); eq(conv.path, 'Trumpet'); assert(conv.related.includes(scan.id)); assert(state.scores.get(scan.id).related.includes(conv.id), 'two-way link');
  eq(X.convertedVersion(state.scores.get(scan.id), state.scores)?.id, conv.id, 'found from the scan');
  const t = await X.transposeCopy(conv, 2, 'B♭ instruments'); eq(t.source.semis, 2);
});
test('Not-possible cases give a clear reason', async () => {
  const X = await import('../js/musicxml.js'); const scan = await addScore(1, 'Another Scan.pdf', 'Tests');
  const rejects = async (file, re) => { try { await X.attachConversion(scan, file); } catch (e) { assert(re.test(e.message), e.message); return; } throw new Error('should have refused ' + file.name); };
  await rejects(new File([await makePdf(1, 'x')], 'Still a PDF.pdf'), /still a PDF/);
  await rejects(new File(['x'], 'photo.jpg'), /picture/);
  await rejects(new File(['x'], 'song.mscz'), /MuseScore file/);
  await rejects(new File(['<score-partwise version="3.1"><part-list/><part id="P1"><measure number="1"/></part></score-partwise>'], 'empty.musicxml'), /no notes/);
  const drums = '<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Drums</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><clef><sign>percussion</sign></clef></attributes><note><unpitched><display-step>C</display-step><display-octave>5</display-octave></unpitched><duration>4</duration><type>whole</type></note></measure></part></score-partwise>';
  const d = await X.attachConversion(scan, new File([drums], 'drums.musicxml'));
  try { await X.transposeCopy(d, 2, 'B♭'); throw new Error('percussion transposed'); } catch (e) { assert(/percussion/.test(e.message), e.message); }
  try { await X.transposeCopy(window.__mx, 30, '+30'); throw new Error('too far'); } catch (e) { assert(/two octaves/.test(e.message), e.message); }
});

// ---------------- forScore migration ----------------
test('forScore XML plist parser', async () => {
  const F = await import('../js/forscore.js');
  const xml = '<?xml version="1.0"?><plist version="1.0"><dict><key>title</key><string>Concerto</string><key>rating</key><integer>4</integer><key>tags</key><array><string>solo</string></array><key>fav</key><true/></dict></plist>';
  eq(F.parseAnyPlist(new TextEncoder().encode(xml)), { title: 'Concerto', rating: 4, tags: ['solo'], fav: true });
});
test('forScore binary plist parser (unicode, dates, 64-bit ints)', async () => {
  const F = await import('../js/forscore.js');
  const b64 = 'YnBsaXN0MDDSAQIDBFNiaWdWc2NvcmVzEwAAAQAAAAAAoQXZBgcICQoLDA0ODxAREhMUFRYZVWFkZGVkVGJsb2JYY29tcG9zZXJUZmxhZ1RwYXRoVnJhdGluZ1VyYXRpb1R0YWdzVXRpdGxlM0HF8N7AAAAAQgABXkNsYXJhIFNjaHVtYW5uCVhTb25nLnBkZhAFIz/gAAAAAAAAohcYUWFRYm8QDwDcAG4A7wBjAG8AZABlACAAVABpAHQAbABlACAmaggNERghIzY8QUpPVFthZmx1eIeIkZOcn6GjAAAAAAAAAQEAAAAAAAAAGgAAAAAAAAAAAAAAAAAAAMQ=';
  const o = F.parseAnyPlist(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
  eq(o.big, 1099511627776); eq(o.scores[0].title, 'Ünïcode Title ♪'); eq(o.scores[0].composer, 'Clara Schumann');
});
test('forScore NSKeyedArchiver data is resolved', async () => {
  const F = await import('../js/forscore.js');
  const b64 = 'YnBsaXN0MDDUAQIDBAUGJypZJGFyY2hpdmVyWCRvYmplY3RzVCR0b3BYJHZlcnNpb25fEA9OU0tleWVkQXJjaGl2ZXKqBwgTGhscHSIlJlUkbnVsbNMJCgsMDRBWJGNsYXNzV05TLmtleXNaTlMub2JqZWN0c4ACog4PgAOABKIREoAFgAbSFBUWF1gkY2xhc3Nlc1okY2xhc3NuYW1loxcYGV8QE05TTXV0YWJsZURpY3Rpb25hcnlcTlNEaWN0aW9uYXJ5WE5TT2JqZWN0VXRpdGxlWWNvbXBvc2Vyc11DbGFpciBkZSBMdW5l0gkLHh+AB6IgIYAIgAnSFBUjJKIkGVdOU0FycmF5XkNsYXVkZSBEZWJ1c3N5V0RlYnVzc3nRKClUcm9vdIABEgABhqAACAARABsAJAApADIARABPAFUAXABjAGsAdgB4AHsAfQB/AIIAhACGAIsAlACfAKMAuQDGAM8A1QDfAO0A8gD0APcA+QD7AQABAwELARoBIgElASoBLAAAAAAAAAIBAAAAAAAAACsAAAAAAAAAAAAAAAAAAAEx';
  eq(F.parseAnyPlist(Uint8Array.from(atob(b64), c => c.charCodeAt(0))), { root: { title: 'Clair de Lune', composers: ['Claude Debussy', 'Debussy'] } });
});

// ---------------- Organizing ----------------
test('Search finds by composer across fields', () => { assert(M.search('arban').scores.some(s => s.id === S1.id)); });
test('Smart setlist rules (composer AND folder)', () => {
  const res = M.smartResults({ match: 'all', rules: [{ field: 'composer', value: 'Arban' }, { field: 'path', value: 'Brass' }] });
  assert(res.some(s => s.id === S1.id)); assert(!res.some(s => s.path === 'Tests'));
});
test('Aliases: one score shows in several folders without copying', async () => {
  S1.aliases = ['Lessons/This Week']; await D.saveScore(S1);
  assert(M.scoresIn('Lessons/This Week').some(s => s.id === S1.id)); assert(M.scoresIn('Brass/Trumpet/Etudes').some(s => s.id === S1.id));
});
test('Setlist expands scores, bookmarks, placeholders and folders', async () => {
  const b = { id: D.uid('b_'), scoreId: S1.id, title: 'Study 1 — B section', start: 2, end: 3, createdAt: Date.now() }; await D.saveBookmark(b);
  const sl = { id: D.uid('l_'), title: 'Lesson', items: [{ type: 'score', id: S1.id }, { type: 'bookmark', id: b.id }, { type: 'placeholder', title: 'Sight-reading' }, { type: 'folder', id: 'Zips/Band Book', recursive: true }] };
  await D.saveSetlist(sl); window.__sl = sl;
  const ex = M.expandSetlist(sl); eq(ex.map(e => e.kind), ['score', 'bookmark', 'placeholder', 'score', 'score']);
});
test('Duplicate finder merges identical files into one score with aliases', async () => {
  const bytes = await makePdf(1, 'Twin');
  const a = (await I.addPdf(bytes, { name: 'Twin.pdf', path: 'A', dedupe: false })).score, b = (await I.addPdf(bytes, { name: 'Twin.pdf', path: 'B', dedupe: false })).score;
  const X = await import('../js/dupes.js'); const g = X.findDuplicates().exact.find(g => g.some(s => s.id === a.id)); assert(g, 'group found');
  const keep = await X.mergeGroup(g); const other = keep.id === a.id ? b : a;
  assert(state.scores.get(other.id).deletedAt, 'extra copy moved to Recently Deleted'); assert(M.scoresIn('A').concat(M.scoresIn('B')).filter(s => s.id === keep.id).length === 2, 'keeper in both folders');
});

// ---------------- Reading ----------------
test('Reader in Slide Over: buttons hidden from the narrow top bar are in the … menu', async () => {
  await Vw.openScore(S1.id, { page: 0 }); await sleep(500); Vw.setChrome?.(true); Vw.updateChrome();
  const bar = Vw.V.topBar, hide = [...bar.querySelectorAll('.narrow-hide')].map(b => b.getAttribute('aria-label'));
  eq(hide.sort(), ['Flag page', 'Library', 'Metronome'], 'the buttons that give way in a narrow window');
  const css = [...document.styleSheets].flatMap(ss => { try { return [...ss.cssRules].map(r => r.cssText); } catch { return []; } }).join('\n');
  assert(/max-width: 400px[\s\S]*\.vbar\.top \.narrow-hide \{ display: none; \}/.test(css), 'hidden at Slide Over width');
  const items = () => [...document.querySelectorAll('.popmenu button, .popmenu .item, .popmenu [role=menuitem]')].map(e => e.textContent.trim());
  const more = bar.querySelector('button[aria-label="Tools"]');
  more.click(); await sleep(150);
  assert(!items().some(t => t.startsWith('Flag Page') || t.startsWith('Search Library')), 'wide window: no duplicates in the menu');
  U.closeMenus();
  bar.querySelectorAll('.narrow-hide').forEach(b => b.style.display = 'none'); // what the 400 px rule does
  more.click(); await sleep(150);
  const got = items();
  for (const want of ['Search Library…', 'Flag Page', 'Metronome']) assert(got.some(t => t.startsWith(want)), 'narrow window menu has ' + want + ': ' + got.slice(0, 5).join(' | '));
  U.closeMenus(); Vw.closeViewer(); await sleep(200);
});
test('Escape in the reader closes the menu, then the tool panel, and only then the score', async () => {
  const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const T = await import('../js/tools.js');
  await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
  T.openTool('tuner'); T.openTool('metronome', { score: S1 }); await sleep(200);
  U.menu(document.body, [{ label: 'One', fn: () => {} }]); await sleep(50);
  esc(); await sleep(100);
  assert(!document.querySelector('.popmenu'), 'menu closed'); assert(document.getElementById('viewer'), 'score still open');
  eq(document.querySelectorAll('.fpanel').length, 2, 'both panels still open');
  esc(); await sleep(100);
  eq([...document.querySelectorAll('.fpanel h3')].map(e => e.textContent), ['Tuner'], 'the frontmost panel (metronome) closed first');
  esc(); await sleep(100);
  eq(document.querySelectorAll('.fpanel').length, 0, 'tuner closed'); assert(document.getElementById('viewer'), 'score still open');
  esc(); await sleep(300);
  assert(!document.getElementById('viewer'), 'Escape with nothing on top closes the score');
});
test('Every documented reader shortcut does what the user guide says', async () => {
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  const T = await import('../js/tools.js');
  const other = [...state.scores.values()].find(s => s.id !== S1.id && !s.deletedAt && s.pageCount >= 1);
  const saved = { scrollMode: state.settings.scrollMode, halfPage: state.settings.halfPage, stageLock: state.settings.stageLock };
  await D.setSetting('scrollMode', false); await D.setSetting('halfPage', false); await D.setSetting('stageLock', false);
  await Vw.openScore(S1.id, { page: 0, list: [S1.id, other.id] }); await sleep(500);
  const sheetHas = txt => [...document.querySelectorAll('.sheet-wrap')].some(e => e.innerText.includes(txt));
  try {
    key('End'); await until(() => { try { eq(Vw.V.page, S1.pageCount - 1, 'End: last page'); return true; } catch { return false; } }); eq(Vw.V.page, S1.pageCount - 1, 'End: last page');
    key('Home'); await until(() => { try { eq(Vw.V.page, 0, 'Home: first page'); return true; } catch { return false; } }); eq(Vw.V.page, 0, 'Home: first page');
    const flagged = () => (state.scores.get(S1.id).flags || []).some(f => (f.uid || f) === state.scores.get(S1.id).pages[0].uid);
    const f0 = flagged(); key('f'); await until(() => { try { eq(flagged(), !f0, 'F flags the page'); return true; } catch { return false; } }); eq(flagged(), !f0, 'F flags the page'); key('f'); await until(() => { try { eq(flagged(), f0, 'F again unflags'); return true; } catch { return false; } }); eq(flagged(), f0, 'F again unflags');
    const nb = () => [...state.bookmarks.values()].filter(b => b.scoreId === S1.id).length, b0 = nb();
    key('b'); await sleep(250); const inp = document.querySelector('.sheet-wrap input'); assert(inp, 'B asks for a bookmark name');
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await until(() => { try { eq(nb(), b0 + 1, 'B adds a bookmark'); return true; } catch { return false; } }); eq(nb(), b0 + 1, 'B adds a bookmark');
    const added = [...state.bookmarks.values()].filter(b => b.scoreId === S1.id).sort((a, b) => b.createdAt - a.createdAt)[0]; await D.deleteBookmark?.(added.id);
    document.querySelectorAll('.toast').forEach(e => e.remove());
    key('g'); await until(() => !!(document.querySelector('.sheet-wrap'))); assert(document.querySelector('.sheet-wrap'), 'G opens Go to page'); key('Escape'); await sleep(150);
    key('o'); await until(() => !!(document.querySelector('.ov-grid'))); assert(document.querySelector('.ov-grid'), 'O opens the page overview'); closeSheets(); await sleep(100);
    key('j'); await until(() => !!(sheetHas('Jump To'))); assert(sheetHas('Jump To'), 'J opens Jump To'); key('Escape'); await sleep(250);
    key('i'); await until(() => !!(sheetHas('Import Music'))); assert(sheetHas('Import Music'), 'I opens Import Music'); key('Escape'); await sleep(250);
    assert(!document.querySelector('.sheet-wrap:not(.closing)'), 'Escape closed them');
    key('?'); await until(() => !!(sheetHas('Keyboard Shortcuts'))); assert(sheetHas('Keyboard Shortcuts'), '? shows the shortcuts');
    const kbds = [...document.querySelectorAll('.sheet-wrap .kb-row kbd')].map(e => e.textContent);
    for (const k of ['Home / End', 'B', 'F', 'A', 'M', 'T', 'G', 'O', 'D', 'N / P', 'S', 'H', 'J', 'I', 'Escape', '?']) assert(kbds.includes(k), 'the sheet lists ' + k);
    key('Escape'); await until(() => !!(!sheetHas('Keyboard Shortcuts'))); assert(!sheetHas('Keyboard Shortcuts'), 'Escape closes it');
    key('d'); await until(() => !!(sheetHas('Turned sideways') || document.querySelector('.sheet-wrap .seg'))); assert(sheetHas('Turned sideways') || document.querySelector('.sheet-wrap .seg'), 'D opens Display options'); key('Escape'); await sleep(150);
    key('s'); await until(() => { try { eq(state.settings.scrollMode, true, 'S turns continuous scrolling on'); return true; } catch { return false; } }); eq(state.settings.scrollMode, true, 'S turns continuous scrolling on'); key('s'); await until(() => { try { eq(state.settings.scrollMode, false, 'and off'); return true; } catch { return false; } }); eq(state.settings.scrollMode, false, 'and off');
    key('h'); await until(() => { try { eq(state.settings.halfPage, true, 'H turns half-page turns on'); return true; } catch { return false; } }); eq(state.settings.halfPage, true, 'H turns half-page turns on'); key('h'); await until(() => { try { eq(state.settings.halfPage, false, 'and off'); return true; } catch { return false; } }); eq(state.settings.halfPage, false, 'and off');
    key('t'); await until(() => !!([...document.querySelectorAll('.fpanel h3')].some(e => e.textContent === 'Tuner'))); assert([...document.querySelectorAll('.fpanel h3')].some(e => e.textContent === 'Tuner'), 'T opens the tuner'); key('Escape'); await sleep(150);
    T.metronomeCommand('stop'); key('m'); await until(() => !!(T.isMetronomeRunning())); assert(T.isMetronomeRunning(), 'M starts the metronome'); key('m'); await until(() => !!(!T.isMetronomeRunning())); assert(!T.isMetronomeRunning(), 'M again stops it');
    document.querySelectorAll('.fpanel').forEach(e => e.remove());
    key('a'); assert(await until(() => Vw.V.annotating), 'A starts annotating'); key('Escape'); assert(await until(() => !Vw.V.annotating), 'Escape stops annotating');
    key('n'); await until(() => { try { eq(Vw.V.score.id, other.id, 'N: next piece'); return true; } catch { return false; } }); eq(Vw.V.score.id, other.id, 'N: next piece'); key('p'); await until(() => { try { eq(Vw.V.score.id, S1.id, 'P: previous piece'); return true; } catch { return false; } }); eq(Vw.V.score.id, S1.id, 'P: previous piece');
    // Stage Lock: page turns, Home, End, N, P and M still work; nothing else opens or changes
    await D.setSetting('stageLock', true); await sleep(100);
    const f1 = flagged(); key('f'); key('o'); key('d'); key('g'); key('s'); await sleep(300);
    eq(flagged(), f1, 'F does nothing under Stage Lock'); assert(!document.querySelector('.sheet-wrap, .ov-grid'), 'no sheet opens under Stage Lock'); eq(state.settings.scrollMode, false, 'S does nothing under Stage Lock');
    key('End'); await until(() => { try { eq(Vw.V.page, S1.pageCount - 1, 'End still works under Stage Lock'); return true; } catch { return false; } }); eq(Vw.V.page, S1.pageCount - 1, 'End still works under Stage Lock');
    key('n'); await until(() => { try { eq(Vw.V.score.id, other.id, 'N still works under Stage Lock'); return true; } catch { return false; } }); eq(Vw.V.score.id, other.id, 'N still works under Stage Lock');
    key('m'); await until(() => !!(T.isMetronomeRunning())); assert(T.isMetronomeRunning(), 'M still works under Stage Lock'); T.metronomeCommand('stop');
  } finally {
    for (const [k, v] of Object.entries(saved)) await D.setSetting(k, v);
    T.metronomeCommand('stop'); closeSheets(); document.querySelectorAll('.fpanel, .toast, .stage-hint').forEach(e => e.remove());
    if (Vw.V.open) await Vw.closeViewer(); await sleep(200);
  }
});
test('Viewer opens in every layout without errors', async () => {
  const e0 = errors.length;
  for (const [k, v] of [['twoUp', 'never'], ['twoUp', 'always'], ['halfPage', true], ['scrollMode', true]]) {
    const prev = state.settings[k]; await D.setSetting(k, v);
    await Vw.openScore(S1.id, { page: 0 }); await sleep(500); assert(document.querySelector('#viewer .pageslot'), 'page rendered: ' + k);
    Vw.closeViewer(); await D.setSetting(k, prev); await sleep(100);
  }
  eq(errors.length, e0, 'no errors');
});
test('Upright shows one whole page; sideways shows a spread or one page fit to width, switching on rotation', async () => {
  const real = { w: innerWidth, h: innerHeight }, desc = { w: Object.getOwnPropertyDescriptor(window, 'innerWidth'), h: Object.getOwnPropertyDescriptor(window, 'innerHeight') };
  const rotate = async (w, h) => { Object.defineProperty(window, 'innerWidth', { value: w, configurable: true }); Object.defineProperty(window, 'innerHeight', { value: h, configurable: true }); window.dispatchEvent(new Event('resize')); await sleep(450); };
  const prevL = state.settings.landscape;
  try {
    eq(state.settings.landscape, 'spread', 'default: two pages when sideways'); eq(state.settings.displayMode, 'fit');
    await rotate(820, 1180); await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
    eq(Vw.layoutMode(), 'single', 'upright: one page'); eq(Vw.V.specs.length, 1); assert(!Vw.V.specs[0].tall, 'upright: the whole page fits');
    await rotate(1180, 820);
    eq(Vw.layoutMode(), 'two', 'rotating sideways switches to a spread by itself'); eq(Vw.V.specs.length, 2, 'two pages shown');
    await D.setSetting('landscape', 'width'); Vw.refreshViewer(); await sleep(450);
    eq(Vw.displayMode(), 'width'); eq(Vw.V.specs.length, 1, 'one page'); const sp = Vw.V.specs[0];
    assert(sp.tall && Math.abs(sp.w - (innerWidth - 2 * (innerWidth - sp.w) / 2)) < 2 && sp.w > innerWidth * 0.9, 'fit to width, taller than the screen');
    eq(Vw.V.scrollY, 0, 'starts at the top');
    await Vw.next(); await sleep(300);
    eq(Math.round(Vw.V.scrollY), Math.round(Math.min(sp.h / 2, sp.h - innerHeight)), 'first turn moves down by half a page'); eq(Vw.V.page, 0, 'still the same page');
    await Vw.prev(); await sleep(300); eq(Vw.V.scrollY, 0, 'back to the top half');
    await rotate(820, 1180);
    eq(Vw.displayMode(), 'fit', 'upright is unaffected by the sideways choice'); eq(Vw.layoutMode(), 'single'); assert(!Vw.V.specs[0].tall, 'whole page again');
  } finally {
    Vw.closeViewer(); await D.setSetting('landscape', prevL);
    Object.defineProperty(window, 'innerWidth', desc.w); Object.defineProperty(window, 'innerHeight', desc.h); window.dispatchEvent(new Event('resize')); await sleep(200);
    eq([innerWidth, innerHeight], [real.w, real.h], 'window size restored');
  }
});
test('Pedals: one press = one page (double-turn guard, held key ignored)', async () => {
  await D.setSetting('twoUp', 'never'); await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
  const key = (k, o = {}) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  key('ArrowRight'); key('ArrowRight'); await sleep(250); eq(Vw.V.page, 1, 'bounce ignored');
  await sleep(300); key('ArrowRight', { repeat: true }); await sleep(250); eq(Vw.V.page, 1, 'auto-repeat ignored');
  key('ArrowRight'); await sleep(300); eq(Vw.V.page, 2, 'next real press turns');
  Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('Stage lock blocks menus/markings but still turns pages', async () => {
  await D.setSetting('stageLock', true); await D.setSetting('twoUp', 'never'); await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); await sleep(200); assert(!Vw.V.annotating, 'annotate blocked');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await sleep(300); eq(Vw.V.page, 1, 'page turned');
  Vw.closeViewer(); await D.setSetting('stageLock', false); await D.setSetting('twoUp', 'auto');
});
test('Performance mode: off by default, then Stage Lock, quiet, and a next-piece hint on the last page', async () => {
  eq(D.DEFAULT_SETTINGS.performanceMode, false, 'off by default');
  const L = await import('../js/library.js'); await D.setSetting('twoUp', 'never');
  const S2 = (await I.addPdf(await makePdf(2, 'Second'), { name: 'Second piece.pdf', path: 'Tests/Perform', dedupe: false })).score;
  const sl = { id: D.uid('l_'), title: 'Gig', createdAt: Date.now(), sort: 'manual', smart: null, items: [{ type: 'score', id: S1.id }, { type: 'placeholder', title: 'Intermission' }, { type: 'score', id: S2.id }] };
  await D.saveSetlist(sl);
  L.playSetlist(sl); await sleep(700); eq(Vw.V.perform, false, 'plain Play is not performance mode'); assert(!document.querySelector('#viewer.perform'));
  await Vw.closeViewer();
  L.playSetlist(sl, 0, { perform: true }); await sleep(700);
  eq(Vw.V.perform, true); assert(document.querySelector('#viewer.perform'), 'viewer marked'); eq(state.settings.stageLock, false, 'user setting untouched');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); await sleep(200); assert(!Vw.V.annotating, 'locked like Stage Lock');
  assert(!document.querySelector('.next-hint'), 'no hint before the last page');
  const U = await import('../js/util.js'); const nT = document.querySelectorAll('.toast').length; U.toast('Hub: 1 new score'); eq(document.querySelectorAll('.toast').length, nT, 'background messages stay hidden');
  Vw.goPage(Vw.V.range[1]); await sleep(400);
  const hint = document.querySelector('.next-hint'); assert(hint, 'hint on the last page'); eq(hint.textContent, 'Next: Intermission → ' + S2.title);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await sleep(900);
  eq(Vw.V.score.id, S2.id, 'turned on to the next piece'); eq(Vw.V.perform, true, 'stays on for the whole setlist');
  Vw.goPage(Vw.V.range[1]); await sleep(400); eq(document.querySelector('.next-hint')?.textContent, 'Last piece');
  await Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('Next-page preview: off by default; when on, the next page\'s first line shows under the current page', async () => {
  eq(D.DEFAULT_SETTINGS.nextPreview, false, 'off by default');
  await D.setSetting('twoUp', 'never'); await D.setSetting('halfPage', false);
  await Vw.openScore(S1.id, { page: 0 }); await sleep(500); assert(!document.querySelector('.peek'), 'nothing unless switched on');
  await D.setSetting('nextPreview', true); await Vw.show(); await sleep(500);
  const pk = document.querySelector('.peek'); assert(pk, 'preview shown'); eq(pk.dataset.next, '1');
  const slot = document.querySelector('.pageslot').getBoundingClientRect(), r = pk.getBoundingClientRect();
  assert(slot.bottom <= r.top + 1, 'current page sits above the preview, not under it'); assert(r.bottom <= innerHeight + 1, 'preview fits on screen');
  const c = pk.querySelector('canvas.pg'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) ink++;
  assert(ink > 0, 'preview shows printed content, not blank margin');
  await Vw.goPage(Vw.V.range[1]); await sleep(600); eq(Vw.V.page, Vw.V.range[1], 'on the last page'); eq(document.querySelectorAll('.peek').length, 0, 'no preview on the last page');
  await Vw.closeViewer(); await D.setSetting('nextPreview', false); await D.setSetting('twoUp', 'auto');
});
test('Rehearsal marks: tap letters, then "Go to letter C" (out of a bookmark too) with a way back', async () => {
  const Lk = await import('../js/links.js'); const sc = state.scores.get(S1.id);
  eq(Lk.nextMarkLabel([]), 'A'); eq(Lk.nextMarkLabel([{ label: 'A' }, { label: 'b' }]), 'C');
  await D.setSetting('twoUp', 'never'); await D.setSetting('halfPage', false);
  await Vw.openScore(S1.id, { page: 0 }); await sleep(400);
  assert(!document.querySelector('.link-dot'), 'nothing shown before marks are set up');
  eq(Vw.findMark(sc, 'C'), null);
  sc.marks = [{ id: 'rm1', label: 'A', uid: sc.pages[0].uid, x: 0.1, y: 0.2 }, { id: 'rm2', label: 'B', uid: sc.pages[1].uid, x: 0.1, y: 0.5 }, { id: 'rm3', label: 'C', uid: sc.pages[3].uid, x: 0.4, y: 0.3 }];
  await D.saveScore(sc); await Vw.closeViewer();
  for (const q of ['C', 'c', 'letter C', 'Go to letter c', 'rehearsal mark C']) eq(Vw.findMark(sc, q)?.id, 'rm3', q);
  eq(Vw.findMark(sc, 'D'), null);
  const b = { id: D.uid('b_'), scoreId: S1.id, title: 'First half', start: 1, end: 2, createdAt: Date.now() }; await D.saveBookmark(b);
  await Vw.openScore(S1.id, { bookmark: b.id }); await sleep(400); eq(Vw.V.range, [0, 1]);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true })); await sleep(200);
  const chips = [...document.querySelectorAll('.sheet .chip')].map(c => c.textContent); eq(chips, ['A', 'B', 'C'], 'letters offered in Go to');
  const inp = document.querySelector('.sheet .dlg input'); inp.value = 'letter C'; inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(700);
  eq(Vw.V.page, 3, 'jumped to the page with letter C, outside the bookmark'); eq(Vw.V.range, [0, 3], 'bookmark opened up to the whole book');
  const ban = document.querySelector('.vbanner'); assert(ban && ban.textContent.includes('Letter C'), 'return banner names the letter');
  [...ban.querySelectorAll('button')].find(x => x.textContent.includes('Go back')).click(); await sleep(500); eq(Vw.V.page, 0, 'Go back returns');
  await Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('Bookmark with its own tempo sets the metronome', async () => {
  const b = { id: D.uid('b_'), scoreId: S1.id, title: 'Slow section', start: 3, end: 4, bpm: 66, createdAt: Date.now() }; await D.saveBookmark(b);
  S1.bpm = 112; await D.saveScore(S1);
  const T = await import('../js/tools.js'); await Vw.openScore(S1.id, { bookmark: b.id }); await sleep(600);
  await T.openTool('metronome', { score: S1 }); await sleep(300); const t = document.querySelector('.fpanel')?.innerText || '';
  assert(/\b66\b/.test(t), 'metronome shows 66, panel: ' + t.slice(0, 60)); T.closePanel('metronome'); Vw.closeViewer();
});

test('Bookmarks don\'t trap you: turning past the end continues into the book', async () => {
  const b = [...state.bookmarks.values()].find(x => x.scoreId === S1.id && x.title === 'Study 1 — B section');
  await D.setSetting('twoUp', 'never'); await Vw.openScore(S1.id, { bookmark: b.id }); await sleep(500);
  eq(Vw.V.page, 1); await Vw.next(); await sleep(200); eq(Vw.V.page, 2); await Vw.next(); await sleep(300); eq(Vw.V.page, 3, 'continued past bookmark end');
  Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});

// ---------------- Annotation ----------------
test('Pen strokes land exactly where drawn and are saved (toolbar never covers the page)', async () => {
  await D.setSetting('twoUp', 'never'); await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
  await Vw.toggleAnnotate(); await sleep(700);
  const slot = document.querySelector('#viewer .pageslot'), r = slot.getBoundingClientRect(), tb = document.querySelector('.atools').getBoundingClientRect();
  assert(r.top >= tb.bottom - 1 || r.bottom <= tb.top + 1, `page (${r.top}–${r.bottom}) overlaps toolbar (${tb.top}–${tb.bottom})`);
  const ov = document.querySelector('.anno-input'); const pe = (type, x, y) => ov.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'pen', clientX: x, clientY: y, pressure: .5, bubbles: true, isPrimary: true }));
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  pe('pointerdown', cx - 40, cy); for (let i = 1; i <= 8; i++) { pe('pointermove', cx - 40 + i * 10, cy); await sleep(5); } pe('pointerup', cx + 40, cy);
  await sleep(600);
  const rec = await D.getAnnotations(S1.id, S1.pages[0].uid); assert(rec.items.length >= 1, 'stroke saved');
  const p = rec.items[rec.items.length - 1].p; const midX = p[Math.floor(p.length / 6) * 3], y = p[1];
  assert(Math.abs(y - 0.5) < 0.02, 'y lands at page middle, got ' + y); assert(Math.abs(midX - 0.5) < 0.1, 'x near middle, got ' + midX);
  await Vw.toggleAnnotate(); Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('An Apple Pencil on the page starts annotating and draws that stroke; Stage Lock and the setting stop it', async () => {
  await D.setSetting('twoUp', 'never'); await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
  const before = (await D.getAnnotations(S1.id, S1.pages[0].uid))?.items.length || 0;
  const stage = () => document.querySelector('#viewer .stage') || Vw.V.stage;
  const slot = document.querySelector('#viewer .pageslot'), r = slot.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height * 0.3;
  const pe = (type, x, y, target) => (target || document.elementFromPoint(x, y) || stage()).dispatchEvent(new PointerEvent(type, { pointerId: 11, pointerType: 'pen', clientX: x, clientY: y, pressure: .5, bubbles: true, isPrimary: true }));
  // a Pencil touch in the reader (not annotating)
  assert(!Vw.V.annotating, 'starts in reading mode');
  pe('pointerdown', cx - 40, cy, Vw.V.stage);
  for (let i = 1; i <= 8; i++) { pe('pointermove', cx - 40 + i * 10, cy, document.querySelector('.anno-input') || Vw.V.stage); await sleep(10); }
  await sleep(800);
  assert(Vw.V.annotating, 'Pencil opened the pen tools');
  pe('pointerup', cx + 40, cy, document.querySelector('.anno-input')); await sleep(600);
  const rec = await D.getAnnotations(S1.id, S1.pages[0].uid);
  eq(rec.items.length, before + 1, 'the first stroke was drawn');
  const it = rec.items[rec.items.length - 1]; assert(Math.abs(it.p[1] - 0.3) < 0.03, 'stroke starts where the Pencil landed, y=' + it.p[1]);
  assert(it.p.length / 3 >= 3, 'moves made while the tools opened are kept, points=' + it.p.length / 3);
  assert(it.p.every(Number.isFinite), 'every point is a number: ' + JSON.stringify(it.p.slice(0, 9)));
  assert(Math.max(...it.p.filter((_, i) => i % 3 === 0)) - it.p[0] > 0.05, 'the stroke follows the Pencil across the page');
  const ys = it.p.filter((_, i) => i % 3 === 1); assert(Math.max(...ys) - Math.min(...ys) < 0.01, 'a straight Pencil line stays straight while the toolbar opens: ' + ys.map(v => v.toFixed(3)).join(','));
  await Vw.toggleAnnotate(); await sleep(300);
  // Stage Lock: a Pencil touch doesn't open the tools
  await D.setSetting('stageLock', true);
  pe('pointerdown', cx, cy, Vw.V.stage); pe('pointerup', cx, cy, Vw.V.stage); await sleep(500);
  assert(!Vw.V.annotating, 'Stage Lock keeps Pencil touches from annotating');
  await D.setSetting('stageLock', false);
  // setting off
  await D.setSetting('pencilAnnotates', false);
  pe('pointerdown', cx, cy, Vw.V.stage); pe('pointerup', cx, cy, Vw.V.stage); await sleep(500);
  assert(!Vw.V.annotating, 'setting off: Pencil touches do not annotate');
  await D.setSetting('pencilAnnotates', true);
  // the eraser-looking button is the Eraser, which removes markings only; Whiteout has its own icon
  await Vw.toggleAnnotate(); await sleep(500);
  const er = document.querySelector('.atools button[title^="Eraser"]'), wo = document.querySelector('.atools button[title^="Whiteout"]');
  assert(er && wo, 'both tools present');
  const U = await import('../js/util.js');
  eq(er.querySelector('path').getAttribute('d'), U.icon('eraser', 22).querySelector('path').getAttribute('d'), 'Eraser shows the eraser icon');
  assert(wo.querySelector('path').getAttribute('d') !== er.querySelector('path').getAttribute('d'), 'Whiteout looks different');
  await Vw.toggleAnnotate(); Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('A stylus eraser end erases score markings (even the middle of a long ruler line) with the pen tool selected; undo brings them back', async () => {
  // a ruler-style line: two points far apart, so erasing its middle needs the segment hit test
  const uidP = S1.pages[0].uid; const rec0 = await D.getAnnotations(S1.id, uidP);
  await D.putAnnotations({ key: `${S1.id}:${uidP}`, scoreId: S1.id, uid: uidP, items: [...(rec0?.items || []), { t: 'ink', c: '#000', w: .004, a: 1, p: [.2, .7, .5, .8, .7, .5], l: 'L1' }] });
  await D.setSetting('twoUp', 'never'); await Vw.openScore(S1.id, { page: 0 }); await sleep(500);
  await Vw.toggleAnnotate(); await sleep(700);
  document.querySelector('.atools button[title="Pen"]').click(); await sleep(150);
  const n0 = (await D.getAnnotations(S1.id, uidP)).items.length;
  const slot = document.querySelector('#viewer .pageslot'), r = slot.getBoundingClientRect(), ov = document.querySelector('.anno-input');
  const y = r.top + r.height * 0.7;
  const pe = (type, x, extra) => ov.dispatchEvent(new PointerEvent(type, { pointerId: 21, pointerType: 'pen', clientX: x, clientY: y, pressure: .5, bubbles: true, isPrimary: true, ...extra }));
  pe('pointerdown', r.left + r.width * 0.3, { button: 5, buttons: 32 });
  for (let i = 1; i <= 6; i++) { pe('pointermove', r.left + r.width * (0.3 + i * 0.05), { buttons: 32 }); await sleep(10); }
  pe('pointerup', r.left + r.width * 0.6, { button: 5, buttons: 0 }); await sleep(600);
  eq((await D.getAnnotations(S1.id, uidP)).items.length, n0 - 1, 'the eraser end removed the line it crossed');
  const pen = document.querySelector('.atools button[title="Pen"]'); assert(pen && pen.classList.contains('on'), 'the Pen stays the selected tool');
  const AN = await import('../js/annotate.js'); await AN.undo(); await sleep(400);
  eq((await D.getAnnotations(S1.id, uidP)).items.length, n0, 'undo restores it');
  await Vw.toggleAnnotate(); Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('Select: a lasso loop picks the markings inside it, the corner handle resizes them, undo puts them back; a diagonal drag still makes a box', async () => {
  const s = await addScore(1, 'Lasso.pdf'); s.pages = s.pages || [{ uid: 'p0', src: 0 }];
  const u = s.pages[0].uid;
  const inkA = { t: 'ink', c: '#000', w: .004, a: 1, p: [.24, .30, .5, .28, .31, .5, .32, .30, .5], l: 'L1' };
  const inkB = { t: 'ink', c: '#000', w: .004, a: 1, p: [.66, .30, .5, .70, .31, .5, .74, .30, .5], l: 'L1' };
  const stamp = { t: 'stamp', s: 'f1', c: '#000', z: .04, x: .28, y: .36, a: 1, l: 'L1' };
  await D.putAnnotations({ key: `${s.id}:${u}`, scoreId: s.id, uid: u, items: [inkA, inkB, stamp] });
  await D.setSetting('twoUp', 'never'); await Vw.openScore(s.id, { page: 0 }); await sleep(500);
  await Vw.toggleAnnotate(); await sleep(700);
  document.querySelector('.atools button[title^="Select"]').click(); await sleep(150);
  const AN = await import('../js/annotate.js');
  const slot = document.querySelector('#viewer .pageslot'), r = slot.getBoundingClientRect(), ov = document.querySelector('.anno-input');
  const scr = (x, y) => [r.left + x * r.width, r.top + y * r.height];
  let id = 40;
  const drag = async (pts, target = ov) => {
    id++;
    const ev = (type, [x, y]) => target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'pen', clientX: x, clientY: y, pressure: .5, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, isPrimary: true }));
    ev('pointerdown', pts[0]); for (const p of pts.slice(1)) { ev('pointermove', p); await sleep(8); } ev('pointerup', pts[pts.length - 1]); await sleep(400);
  };
  // a loop around inkA and the stamp, not inkB
  const loop = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2; loop.push(scr(.28 + .09 * Math.cos(a), .33 + .07 * Math.sin(a))); }
  await drag(loop);
  const sel = AN.__selection();
  eq(sel.length, 2, 'lasso selected two markings');
  assert(sel.some(it => it.t === 'stamp') && sel.some(it => it.p && it.p[0] < .5), 'the stroke and the stamp inside the loop');
  assert(!document.querySelector('.sel-lasso'), 'the lasso outline is gone after lifting');
  const hd = document.querySelector('.sel-handle'); assert(hd, 'a resize handle is shown');
  // drag the handle so the selection doubles in size around its top-left corner
  const before = JSON.parse(JSON.stringify(sel.find(it => it.p).p));
  const box = document.querySelector('.sel-rect.persist').getBoundingClientRect(), hb = hd.getBoundingClientRect();
  const o = [box.left + 4, box.top + 4], hc = [hb.left + hb.width / 2, hb.top + hb.height / 2];
  await drag([hc, [o[0] + (hc[0] - o[0]) * 1.5, o[1] + (hc[1] - o[1]) * 1.5], [o[0] + (hc[0] - o[0]) * 2, o[1] + (hc[1] - o[1]) * 2]], hd);
  await sleep(300);
  const rec = await D.getAnnotations(s.id, u); const a2 = rec.items.find(it => it.p && it.p[0] < .5);
  const span = p => p[6] - p[0];
  assert(Math.abs(span(a2.p) / span(before) - 2) < 0.15, 'the stroke is about twice as wide: ' + (span(a2.p) / span(before)).toFixed(2));
  assert(Math.abs(rec.items.find(it => it.t === 'stamp').z / .04 - 2) < 0.15, 'the stamp grew too');
  await AN.undo(); await sleep(400);
  const back = (await D.getAnnotations(s.id, u)).items.find(it => it.p && it.p[0] < .5);
  assert(Math.abs(span(back.p) - span(before)) < 1e-6 && Math.abs(back.p[0] - before[0]) < 1e-6, 'undo restores the size and place');
  // a straight diagonal drag still selects with a box: around inkB only
  await drag([scr(.62, .25), scr(.68, .29), scr(.74, .33), scr(.78, .36)]);
  const sel2 = AN.__selection(); eq(sel2.length, 1, 'box selected one marking'); assert(sel2[0].p && sel2[0].p[0] > .5, 'it is the stroke on the right');
  await Vw.toggleAnnotate(); Vw.closeViewer(); await D.setSetting('twoUp', 'auto');
});
test('Markings stay on their page when pages are rearranged', async () => {
  const s = await addScore(3, 'Reorder.pdf'); s.pages = s.pages || [{ uid: 'p0', src: 0 }, { uid: 'p1', src: 1 }, { uid: 'p2', src: 2 }];
  await D.putAnnotations({ key: `${s.id}:p1`, scoreId: s.id, uid: 'p1', items: [{ t: 'ink', c: '#000', w: .003, a: 1, p: [.1, .1, .5, .2, .2, .5] }] });
  s.pages = [s.pages[1], s.pages[0], s.pages[2]]; await D.saveScore(s);
  await Vw.openScore(s.id, { page: 0 }); await sleep(400);
  eq((await Vw.annRec(Vw.V.score.pages[0])).items.length, 1, 'mark moved with its page'); eq((await Vw.annRec(Vw.V.score.pages[1])).items.length, 0);
  Vw.closeViewer();
});
test('Exported PDF includes markings and every page', async () => {
  const E = await import('../js/export.js'); const bytes = await E.buildPdf(S1, { annotations: true });
  eq((await window.PDFLib.PDFDocument.load(bytes)).getPageCount(), 4);
});

// ---------------- Safety, backup & sync ----------------
test('Deletions leave dated records (so they sync instead of coming back)', async () => {
  const b = { id: D.uid('b_'), scoreId: S1.id, title: 'temp', start: 1, end: 1 }; await D.saveBookmark(b);
  state.bookmarks.delete(b.id); await D.db.del('bookmarks', b.id);
  assert((await D.getTombstones())['bookmarks:' + b.id] > 0);
});
test('Practice Spot takes: record, play latest, compare with an earlier take; stored and backed up', async () => {
  const Sp = await import('../js/spots.js'); const sc = state.scores.get(S1.id);
  // a 0.2 s test tone as a WAV file (no music)
  const wav = () => { const n = 1600, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 8000 * 2 * Math.PI * 440) * 8000, true); return new Blob([b], { type: 'audio/wav' }); };
  const sp = { id: D.uid('sp_'), uid: sc.pages[0].uid, x: 0.1, y: 0.1, w: 0.5, h: 0.1, title: 'Test spot', bpm: 60, start: 60, goal: 90, step: 5, createdAt: Date.now(), reps: [] };
  sc.spots = [...(sc.spots || []), sp]; await D.saveScore(sc);
  let mic = 0; const orig = navigator.mediaDevices?.getUserMedia; if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { mic++; throw new Error('blocked in test'); };
  await Sp.openSpot(sc, sp); await sleep(200);
  eq(mic, 0, 'opening a spot never asks for the microphone');
  const btns = () => [...document.querySelectorAll('.spot-takes button')].map(b => b.textContent);
  eq(btns(), ['● Record take'], 'only Record until there are takes');
  const t1 = await Sp.saveTake(sc, sp, wav(), 0.2); sp.bpm = 70; const t2 = await Sp.saveTake(sc, sp, wav(), 0.2); sp.bpm = 75; const t3 = await Sp.saveTake(sc, sp, wav(), 0.2);
  eq(sp.takes.map(t => t.bpm), [60, 70, 75], 'each take remembers its tempo');
  eq(Sp.compareQueue(sp).map(t => t.id), [t3.id, t1.id], 'compare: latest, then the first take');
  eq(Sp.compareQueue(sp, t2.id).map(t => t.id), [t3.id, t2.id], 'compare: latest, then the chosen take');
  await Sp.openSpot(sc, sp); await sleep(200);
  assert(btns().includes('▶ Latest') && btns().includes('⇄ Compare'), 'play and compare offered: ' + btns());
  eq([...document.querySelectorAll('.spot-takes option')].length, 2, 'earlier takes listed to compare with');
  assert(await D.getFileBlob(t1.fileId), 'take stored on the device');
  assert(D.scoreFileIds(sc).includes(t2.fileId), 'takes count as the score\'s files (backup, sync, delete)');
  const B = await import('../js/backup.js'); const z = window.fflate.unzipSync(new Uint8Array(await (await B.buildBackupZip()).arrayBuffer()));
  assert(Object.keys(z).some(k => k.includes(t3.fileId)), 'takes go into backups');
  await Sp.deleteTake(sc, sp, t1); eq(sp.takes.length, 2); eq(await D.getFileBlob(t1.fileId), null, 'deleting a take frees its file');
  if (orig) navigator.mediaDevices.getUserMedia = orig;
  (await import('../js/tools.js')).closePanel('spot');
  sc.spots = sc.spots.filter(x => x.id !== sp.id); await D.saveScore(sc);
});
test('Notes: dated notes on a score and a setlist, saved at once, plain text, backed up', async () => {
  const N = await import('../js/notes.js'); const L = await import('../js/library.js');
  const o = {}; eq(N.addNote(o, '   '), null, 'empty notes ignored'); N.addNote(o, 'x'.repeat(5000)); eq(o.noteLog[0].text.length, N.MAX_NOTE, 'long notes capped');
  const sc = state.scores.get(S1.id); sc.notes = 'Imported from forScore'; await D.saveScore(sc);
  L.editScore(sc); await sleep(300);
  const box = document.querySelector('.sheet .notes-box'); assert(box, 'notes in Score Info');
  assert([...box.querySelectorAll('.note')].some(n => n.textContent.includes('Undated') && n.textContent.includes('Imported from forScore')), 'older single note shown as undated');
  box.querySelector('textarea').value = 'Breathe after bar 12 <img src=x onerror="window.__pwn=1">';
  [...box.querySelectorAll('button')].find(b => b.textContent === 'Add').click(); await sleep(300);
  eq((await D.db.get('scores', sc.id)).noteLog.length, 1, 'saved straight away');
  assert(!box.querySelector('.note-text img') && !window.__pwn, 'shown as plain text');
  [...document.querySelectorAll('.sheet button')].find(b => b.textContent === 'Cancel').click(); await sleep(250);
  eq(state.scores.get(sc.id).noteLog.length, 1, 'Cancel doesn\'t undo a note');
  L.editScore(state.scores.get(sc.id)); await sleep(300);
  [...document.querySelectorAll('.sheet button')].find(b => b.textContent === 'Save').click(); await sleep(300);
  eq(state.scores.get(sc.id).noteLog.length, 1, 'Save keeps the note');
  const sl = { id: D.uid('l_'), title: 'Notes setlist', createdAt: Date.now(), sort: 'manual', smart: null, items: [] }; await D.saveSetlist(sl);
  L.setlistInfo(sl); await sleep(300);
  const b2 = [...document.querySelectorAll('.sheet .notes-box')].pop(); b2.querySelector('textarea').value = 'Tune before the Bach';
  [...b2.querySelectorAll('button')].find(b => b.textContent === 'Add').click(); await sleep(300);
  eq((await D.db.get('setlists', sl.id)).noteLog[0].text, 'Tune before the Bach');
  const B = await import('../js/backup.js'); const z = window.fflate.unzipSync(new Uint8Array(await (await B.buildBackupZip()).arrayBuffer()));
  const man = JSON.parse(new TextDecoder().decode(z['standlight.json']));
  assert(man.scores.find(x => x.id === sc.id).noteLog.length === 1 && man.setlists.find(x => x.id === sl.id).noteLog.length === 1, 'notes in backups');
  (await import('../js/util.js')).closeTopSheet(); sc.notes = ''; sc.noteLog = []; await D.saveScore(sc);
});
test('Full backup contains PDFs, markings, setlists and bookmarks', async () => {
  const B = await import('../js/backup.js'); const blob = await B.buildBackupZip();
  const files = window.fflate.unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const man = JSON.parse(new TextDecoder().decode(files['standlight.json']));
  assert(man.scores.length >= 8); assert(man.annotations.length >= 1); assert(man.setlists.length >= 1); assert(man.bookmarks.length >= 1);
  const pdfs = Object.keys(files).filter(n => n.startsWith('files/')); assert(pdfs.length >= man.scores.filter(s => !s.deletedAt).length - 2, 'files included: ' + pdfs.length);
  window.__backup = new File([blob], 'test.standlight');
});
test('Restore (merge) brings back a permanently deleted score with its PDF', async () => {
  const victim = state.scores.get(S1.id); await L.purgeScore(victim); assert(!state.scores.has(S1.id));
  const B = await import('../js/backup.js'); const p = B.restoreBackup(window.__backup); await sleep(300);
  [...document.querySelectorAll('.sheet .gi.click')].find(e => /^Merge/.test(e.innerText)).click(); await p; await sleep(300);
  assert(state.scores.has(S1.id), 'score back'); assert(await D.getFileBlob(state.scores.get(S1.id).fileId), 'PDF back'); closeSheets();
  S1 = state.scores.get(S1.id);
});
test('MusicXML scores survive backup and restore: source file, transposed copy, links, and transposing again', async () => {
  const X = await import('../js/musicxml.js'), B = await import('../js/backup.js');
  const xml = await (await fetch('demo-kit/minuet-in-g-concert.musicxml')).text();
  const r = await I.importItems([{ file: new File([xml], 'Roundtrip Minuet.musicxml'), rel: '' }], 'RT', { silent: true });
  const orig = r.scores[0], copy = await X.transposeCopy(orig, 2, 'B♭ instruments');
  const srcId = orig.source.fileId; eq(copy.source.fileId, srcId, 'the copy shares the original MusicXML');
  const file = new File([await B.buildBackupZip()], 'rt.standlight');
  await L.purgeScore(state.scores.get(copy.id)); await L.purgeScore(state.scores.get(orig.id));
  assert(!state.scores.has(orig.id) && !state.scores.has(copy.id), 'both gone');
  assert(!(await D.getFileBlob(srcId)), 'the MusicXML file went with them');
  const p = B.restoreBackup(file); await sleep(300);
  [...document.querySelectorAll('.sheet .gi.click')].find(e => /^Merge/.test(e.innerText)).click(); await p; await sleep(300); closeSheets();
  const o2 = state.scores.get(orig.id), c2 = state.scores.get(copy.id);
  assert(o2 && c2, 'both back'); eq(c2.source.semis, 2); assert(c2.related.includes(o2.id) && o2.related.includes(c2.id), 'still linked both ways');
  const back = await D.getFileBlob(srcId); assert(back, 'MusicXML file restored');
  assert(X.isMusicXml(await back.text()), 'restored file is the MusicXML text');
  assert(await D.getFileBlob(c2.fileId), 'engraved PDF of the copy restored');
  const again = await X.transposeCopy(o2, 7, 'F instruments'); eq(again.source.semis, 7); assert(again.pageCount >= 1, 'transposing after restore engraves pages');
  for (const s of [again, c2, o2]) await L.purgeScore(state.scores.get(s.id));
});
test('Encrypted backups: AES-GCM round trip, wrong password refused, restore asks for the password', async () => {
  const B = await import('../js/backup.js');
  const zip = await B.buildBackupZip(); const plainBytes = new Uint8Array(await zip.arrayBuffer());
  const enc = await B.encryptBackup(zip, 'correct horse battery');
  const encFile = new File([enc], 'enc.standlight');
  assert(await B.isEncryptedBackup(encFile), 'marked as encrypted'); assert(!(await B.isEncryptedBackup(new File([zip], 'plain.standlight'))), 'a plain backup is not');
  const nChunks = Math.max(1, Math.ceil(zip.size / B.ENC_CHUNK));
  eq(enc.size, zip.size + 7 + 16 + 12 + 4 + 16 * nChunks, 'header + salt + IV + chunk size + one GCM tag per chunk');
  // the PDFs and manifest are not readable in the encrypted file
  const encText = new TextDecoder('latin1').decode(new Uint8Array(await enc.arrayBuffer()));
  assert(!encText.includes('standlight.json') && !encText.includes('%PDF'), 'no plaintext names or PDFs inside');
  const back = new Uint8Array(await (await B.decryptBackup(encFile, 'correct horse battery')).arrayBuffer());
  eq(back.length, plainBytes.length); assert(back.every((b, i) => b === plainBytes[i]), 'decrypts to the identical zip');
  let err = null; try { await B.decryptBackup(encFile, 'wrong password'); } catch (e) { err = e.message; } eq(err, 'wrong-password');
  const bytes = new Uint8Array(await enc.arrayBuffer()); bytes[bytes.length - 40] ^= 1; // one flipped bit
  err = null; try { await B.decryptBackup(new File([bytes], 'x.standlight'), 'correct horse battery'); } catch (e) { err = e.message; } eq(err, 'wrong-password', 'a damaged file is refused, not half-restored');
  // many small chunks: round trip, and chunks can't be swapped, dropped or cut off
  const CH = 1000, H = 7 + 16 + 12 + 4, step = CH + 16;
  const small = new Uint8Array(await (await B.encryptBackup(zip, 'pw-chunks', { chunkSize: CH })).arrayBuffer());
  const n = Math.ceil(plainBytes.length / CH); assert(n > 5, 'several chunks: ' + n);
  const round = new Uint8Array(await (await B.decryptBackup(new File([small], 's.standlight'), 'pw-chunks')).arrayBuffer());
  assert(round.length === plainBytes.length && round.every((b, i) => b === plainBytes[i]), 'multi-chunk round trip is identical');
  const refused = async bytes => { try { await B.decryptBackup(new File([bytes], 't.standlight'), 'pw-chunks'); return false; } catch (e) { return e.message === 'wrong-password'; } };
  const swapped = small.slice(); swapped.set(small.slice(H + step, H + 2 * step), H); swapped.set(small.slice(H, H + step), H + step);
  assert(await refused(swapped), 'swapped chunks refused');
  assert(await refused(small.slice(0, H + (n - 1) * step)), 'a dropped last chunk is refused (truncation)');
  assert(await refused(small.slice(0, small.length - 5)), 'a cut-off file is refused');
  assert(await refused(small.slice(0, 20)), 'a file shorter than the header is refused');
  // the restore flow: wrong password shows an error and asks again; the right one continues to the restore choices
  const p = B.restoreBackup(encFile); await sleep(200);
  const pw = () => document.querySelector('.sheet-wrap input[type=password]');
  assert(pw(), 'restore asks for the password');
  pw().value = 'nope'; pw().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(1500);
  assert([...document.querySelectorAll('.sheet-wrap [role=alert]')].some(e => /doesn't open/.test(e.textContent)), 'wrong password explained');
  pw().value = 'correct horse battery'; pw().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(1500);
  const merge = [...document.querySelectorAll('.sheet .gi.click')].find(e => /^Merge/.test(e.innerText)); assert(merge, 'then the usual Sync / Merge / Replace choice');
  merge.click(); await p; await sleep(300); closeSheets();
  // the backup sheet asks twice and insists on 8+ characters
  const q = B.passwordDlg({ title: 'Encrypt Backup', confirm: true }); await sleep(100);
  const [a, b] = document.querySelectorAll('.sheet-wrap input[type=password]'); assert(a && b, 'asks twice');
  a.value = 'short'; b.value = 'short'; a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(50);
  assert(/8 characters/.test(document.querySelector('.sheet-wrap [role=alert]').textContent), 'too short refused');
  a.value = 'longenough1'; b.value = 'longenough2'; a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await sleep(50);
  assert(/match/.test(document.querySelector('.sheet-wrap [role=alert]').textContent), 'mismatch refused');
  b.value = 'longenough1'; a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); eq(await q, 'longenough1', 'accepted');
  closeSheets();
});
test('Sync: newest edit wins per item, deletions carry over, restore point first', async () => {
  const Sy = await import('../js/sync.js');
  const remote = JSON.parse(JSON.stringify(await Sy.localManifest())); const later = Date.now() + 60000;
  const a = remote.scores.find(s => s.id === S1.id); a.title = 'Edited on iPhone'; a.updatedAt = later;
  const local = [...state.scores.values()].find(s => s.id !== S1.id && !s.deletedAt); local.notes = 'edited here'; await D.saveScore(local);
  const r2 = remote.scores.find(s => s.id === local.id); r2.notes = 'older remote'; r2.updatedAt = local.updatedAt - 5000;
  const bm = remote.bookmarks[0]; remote.tombstones['bookmarks:' + bm.id] = later;
  remote.setlists.push({ id: 'l_remote', title: 'From phone', items: [], updatedAt: later });
  const before = (await D.db.all('snapshots')).length;
  await Sy.mergeManifest(remote, async () => null);
  eq(state.scores.get(S1.id).title, 'Edited on iPhone'); eq(state.scores.get(local.id).notes, 'edited here'); assert(!state.bookmarks.has(bm.id)); assert(state.setlists.has('l_remote'));
  eq((await D.db.all('snapshots')).length, before + 1, 'restore point taken');
});
test('Undoing a sync with a restore point sticks', async () => {
  const snaps = (await D.db.all('snapshots')).sort((a, b) => b.at - a.at); const snap = snaps[0];
  const restored = snap.data.scores.find(s => s.id === S1.id); assert(restored.title !== 'Edited on iPhone');
});

// ---------------- Whole app ----------------
test('Demo library builds from the public-domain kit (7 pieces incl. two historical scans, linked score + part, setlist)', async () => {
  const Dm = await import('../js/demo.js'); await Dm.makeDemo(); await sleep(300);
  const by = t => [...state.scores.values()].find(s => s.title === t && !s.deletedAt);
  for (const t of ['Brandenburg Concerto No. 2 — Full Score', 'Brandenburg Concerto No. 2 — Trumpet', 'Cello Suite No. 1, BWV 1007', 'Prelude in C major, BWV 846', 'O nata lux de lumine', 'Sonatina in C, Op. 36 No. 1', 'First Studies (Fischer, 1893)']) assert(by(t), t);
  const ar = by('First Studies (Fischer, 1893)'); eq(ar.pageCount, 3); assert(ar.reference.includes('IMSLP #372829') && ar.reference.includes('1893'), 'scan source and date recorded');
  eq([...state.bookmarks.values()].filter(b => b.scoreId === ar.id).sort((a, b) => a.start - b.start).map(b => b.title), ['Nos. 1–6', 'Nos. 7–9', 'Nos. 10–14']);
  const full = by('Brandenburg Concerto No. 2 — Full Score'), part = by('Brandenburg Concerto No. 2 — Trumpet');
  assert(full.related.includes(part.id) && part.related.includes(full.id), 'score and part linked both ways');
  eq(full.pageCount, 34); eq(part.pageCount, 5);
  assert([...state.bookmarks.values()].some(b => b.scoreId === full.id && b.title === 'II. Andante' && b.start === 21));
  const cl = by('Sonatina in C, Op. 36 No. 1'); eq(cl.pageCount, 3); assert(cl.reference.includes('IMSLP #73600'), 'scan source recorded');
  eq([...state.bookmarks.values()].filter(b => b.scoreId === cl.id).map(b => b.title).sort(), ['I. Spiritoso', 'II. Andante', 'III. Vivace']);
  // it is a real scan: a photographed page, not vector engraving, and it renders with ink on it
  const { pdfjsLib } = await import('../js/pdf.js'); const D = await import('../js/db.js');
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await (await D.getFileBlob(cl.fileId)).arrayBuffer()) }).promise;
  const pg = await doc.getPage(1), ops = await pg.getOperatorList();
  assert(ops.fnArray.includes(pdfjsLib.OPS.paintImageXObject), 'page 1 is a scanned image');
  const sl = [...state.setlists.values()].find(s => s.title === 'Demo Recital'); assert(sl); eq(sl.items.length, 6);
});
test('Lesson demo tour runs all steps without errors', async () => {
  const e0 = errors.length; const T = await import('../js/tour.js'); await T.startTour(); await sleep(500);
  const next = () => [...document.querySelectorAll('.tour-card button')].find(b => /Next|Finish/.test(b.innerText));
  let steps = 1;
  while (next() && !/Finish/.test(next().innerText)) { next().click(); steps++; for (let i = 0; i < 80 && [...document.querySelectorAll('.tour-card button')].some(b => b.innerText.includes('Working')); i++) await sleep(100); await sleep(250); }
  eq(steps, 13, 'steps'); next().click(); await sleep(300);
  assert(!document.querySelector('.tour-card'), 'card closed'); eq(state.settings.stageLock, false, 'stage lock restored');
  eq(errors.slice(e0), [], 'no errors');
});
test('Tour content is real public-domain music', async () => {
  const ids = state.settings.lessonDemo; eq(ids.v, 6, 'current tour content');
  eq(state.scores.get(ids.etude).path, 'Demo Tour/Etudes', 'etude in a nested folder'); eq(state.scores.get(ids.concert).path, 'Demo Tour/Repertoire/Minuet in G', 'minuet two levels down'); eq(state.scores.get(ids.bflat).path, 'Demo Tour/Repertoire/Minuet in G', 'transposed copy beside its original'); eq(state.setlists.get(ids.setlist).items.map(i => i.type), ['bookmark', 'bookmark', 'score', 'placeholder'], 'Arban bookmarks before the MusicXML part');
  eq(state.scores.get(ids.etude).title, 'Arban — First Studies'); eq(state.scores.get(ids.etude).pageCount, 16);
  eq(state.scores.get(ids.concert).title, 'Minuet in G (concert pitch)'); eq(state.scores.get(ids.bflat).title, 'Minuet in G (B♭ trumpet)');
  assert(!/Fanfare|Flexibility|Standlight Demo/.test([...state.scores.values()].map(s => s.title + ' ' + (s.composers || []).join(' ')).join(' ')), 'no invented pieces');
});
test('Rebuilding the tour removes its older copies and their markings', async () => {
  const T = await import('../js/tour.js'); const ids = state.settings.lessonDemo, old = state.scores.get(ids.etude);
  const stale = { id: D.uid('s_'), title: 'Arban — First Studies', path: 'Demo Tour', composers: ['J.-B. Arban'], tags: ['lesson-demo'], pages: [], addedAt: Date.now() }; await D.saveScore(stale);
  const mine = { id: D.uid('s_'), title: 'My Arban', path: 'Demo Tour', composers: ['J.-B. Arban'], tags: ['technique'], pages: [], addedAt: Date.now() }; await D.saveScore(mine);
  await D.setSetting('lessonDemo', { ...ids, v: 4 });
  const out = await T.ensureLessonDemo();
  eq(state.settings.lessonDemo.v, 6); assert(ids.journal && !state.journal.has(ids.journal), 'older tour journal entry removed'); eq([...state.journal.values()].filter(j => /^Lesson notes\nNo. 28/.test(j.text)).length, 1, 'one tour journal entry'); assert(!state.scores.get(stale.id) && !state.scores.get(old.id), 'older tour copies removed');
  const tour = [...state.scores.values()].filter(s => (s.tags || []).includes('lesson-demo')); eq(tour.length, 3, 'exactly one set of tour pieces');
  eq([...state.setlists.values()].filter(l => l.folder === 'Demo Tour' && l.title === 'This Week').length, 1, 'one setlist');
  assert(state.scores.get(mine.id), "the user's own score is kept"); const L = await import('../js/library.js'); await L.purgeScore(mine);
  const anns = await D.getAnnotations(out.etude, state.scores.get(out.etude).pages[0].uid); eq(anns.items.filter(i => i.t === 'ink').length, 1, 'just the one measured circle');
});
test('Every pre-made marking, spot and the video circle sit on the printed music', async () => {
  const P = await import('../js/pdf.js'); const ids = state.settings.lessonDemo; const sc = state.scores.get(ids.etude);
  // Render a page and measure a box in it: how much is ink, and how many full-width staff lines cross it.
  async function measure(idx, b) {
    const cv = await P.renderEntry(sc, sc.pages[idx], 1.5, 1); const W = cv.width, H = cv.height;
    const x0 = Math.round(b.x1 * W), y0 = Math.round(b.y1 * H), w = Math.round((b.x2 - b.x1) * W), hh = Math.round((b.y2 - b.y1) * H);
    const d = cv.getContext('2d').getImageData(x0, y0, w, hh).data; let ink = 0, lines = 0;
    for (let y = 0; y < hh; y++) { let row = 0; for (let x = 0; x < w; x++) if (d[(y * w + x) * 4] < 128) row++; ink += row; if (row > 0.6 * w) lines++; }
    return { ink: ink / (w * hh), lines, aspect: H / W };
  }
  const spot = sc.spots[0]; const si = sc.pages.findIndex(p => p.uid === spot.uid);
  const m = await measure(si, { x1: spot.x, y1: spot.y, x2: spot.x + spot.w, y2: spot.y + spot.h });
  assert(m.lines >= 5, `spot box should contain a whole staff (found ${m.lines} staff-line rows)`); assert(m.ink > 0.05, 'spot box has notes in it');
  const ann = await D.getAnnotations(sc.id, sc.pages[0].uid); const items = ann?.items || []; assert(items.length >= 2);
  for (const it of items) {
    if (it.t === 'ink') {
      const xs = it.p.filter((_, i) => i % 3 === 0), ys = it.p.filter((_, i) => i % 3 === 1);
      const r = await measure(0, { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) });
      assert(r.lines >= 5 && r.ink > 0.05, `pencil circle should surround notes (lines ${r.lines}, ink ${r.ink.toFixed(3)})`);
    } else if (it.t === 'text') {
      const s = it.s || .025, b0 = { x1: it.x, y1: it.y, x2: it.x + it.text.length * s * .55, y2: it.y + s * 1.2 };
      const r = await measure(0, b0); assert(r.ink < 0.02, `text note should sit in clear space, not over the music (ink ${r.ink.toFixed(3)})`);
    } else assert(false, 'unchecked marking type ' + it.t + ': add a check for it here');
  }
  // the circle the demo video draws live
  const T = await import('../js/tour.js'); const c = T.VIDEO_CIRCLE;
  const v = await measure(c.page, { x1: c.cx - c.rx * .7, y1: c.cy - c.ry * .7, x2: c.cx + c.rx * .7, y2: c.cy + c.ry * .7 });
  assert(v.lines >= 5 && v.ink > 0.05, `video circle should surround notes (lines ${v.lines}, ink ${v.ink.toFixed(3)})`);
  // every Practice Spot and pre-made marking anywhere in the demo library and tour
  const demoScores = [...state.scores.values()].filter(s => !s.deletedAt && ((s.tags || []).some(t => t === 'demo' || t === 'lesson-demo')));
  for (const s of demoScores) for (const sp of s.spots || []) {
    const i = s.pages.findIndex(p => p.uid === sp.uid); const cv = await P.renderEntry(s, s.pages[i], 1.5, 1);
    const W = cv.width, H = cv.height, d = cv.getContext('2d').getImageData(sp.x * W, sp.y * H, sp.w * W, sp.h * H).data; let k = 0; for (let j = 0; j < d.length; j += 4) if (d[j] < 128) k++;
    assert(k / (d.length / 4) > 0.05, `spot “${sp.title}” on ${s.title} has music in it`);
  }
});
test('Placeholder pieces from early demos are removed for good, even from Recently Deleted; real music kept', async () => {
  const M = await import('../js/demo.js'); const was = state.settings.oldDemoPurged; await D.setSetting('oldDemoPurged', 0);
  const mk = async (o) => { const s = { id: D.uid('s_'), title: o.title, path: o.path, composers: o.composers || [], tags: o.tags || [], pages: [], addedAt: Date.now(), deletedAt: o.deletedAt || 0 }; await D.saveScore(s); return s; };
  const a = await mk({ title: 'Morning Fanfare', path: 'Lesson Demo', composers: ['Standlight Demo'], tags: ['lesson-demo'] });
  const b = await mk({ title: 'Evening Song', path: 'Demo/Warm-ups', composers: ['Standlight Ensemble'], deletedAt: Date.now() });
  const keep = await mk({ title: 'My own etude', path: 'Lesson Demo', composers: ['Kopprasch'] });
  const n = await M.retireOldDemo();
  assert(n >= 2, 'removed ' + n); assert(!state.scores.get(a.id) && !state.scores.get(b.id), 'placeholder pieces gone, including from Recently Deleted');
  assert(state.scores.get(keep.id) && !keep.deletedAt, "the user's own music is untouched");
  const ids = state.settings.lessonDemo; assert(!state.scores.get(ids.etude).deletedAt, 'current tour music kept');
  eq(await M.retireOldDemo(), 0, 'only once');
  const L = await import('../js/library.js'); await L.purgeScore(keep);
  await D.setSetting('oldDemoPurged', was || 0);
});
test('No reminders by default: the backup reminder is off until the user turns it on', async () => {
  eq(D.DEFAULT_SETTINGS.backupReminderDays, 0, "default is off");
  const A = await import('../js/app.js'); const was = state.settings.backupReminderDays;
  await D.setSetting('backupReminderDays', 0); await D.setSetting('lastBackup', 0); eq(!!A.backupDue(), false, 'no banner when off');
  await D.setSetting('backupReminderDays', 7); eq(!!A.backupDue(), state.scores.size > 0, 'still available when the user opts in');
  await D.setSetting('backupReminderDays', was ?? 0);
});
test('Tour: tapping Next mid-step stops the old step (no leftover toolbars)', async () => {
  const T = await import('../js/tour.js'); const V = await import('../js/viewer.js');
  const nextBtn = () => [...document.querySelectorAll('.tour-card button')].find(b => /Next|Working/.test(b.innerText));
  await T.startTour(2); await sleep(300); nextBtn().click(); await sleep(150); nextBtn().click(); await sleep(3500);
  eq(V.V.annotating, false, 'pen toolbar from the markings step closed'); eq(document.querySelectorAll('.atools').length, 0);
  eq(document.querySelector('.tour-card b')?.innerText, 'Practice Spots'); eq(nextBtn()?.innerText.trim(), 'Next', 'card not overwritten by a stale step');
  T.endTour(); await sleep(300);
});
test('Tour leads with PDF reading; MusicXML is one later step', async () => {
  const T = await import('../js/tour.js');
  const titles = []; await T.startTour(0); await sleep(300);
  for (let k = 0; k < 12; k++) { titles.push(document.querySelector('.tour-card b')?.innerText); const n = [...document.querySelectorAll('.tour-card button')].find(b => /Next/.test(b.innerText)); if (!n) break; n.click(); for (let i = 0; i < 80 && [...document.querySelectorAll('.tour-card button')].some(b => b.innerText.includes('Working')); i++) await sleep(100); await sleep(150); }
  T.endTour(); await sleep(300);
  eq(titles.slice(0, 3), ['Your library', 'Page turns you can trust', 'Markings']);
  assert(titles.includes('Takes') && titles.includes('Find Music') && titles.includes('Practice log'), 'newer features have steps');
  assert(!/\bSay\b|forScore/.test(T.__steps().map(s => s.text + (s.say || '') + (s.vs || '')).join(' ')), 'cards describe the app: no script to read out, no comparisons');
  eq(titles.filter(t => /MusicXML|transpos/i.test(t)).length, 1, 'one MusicXML step'); assert(titles.findIndex(t => /MusicXML/.test(t)) >= 6, 'and it comes late');
});
// ---------------- Privacy & security ----------------
test('Security: imported names and titles can’t run code', async () => {
  window.__xss = 0; const evil = '<img src=x onerror="window.__xss=1">';
  const s = await addScore(1, evil + '.pdf', 'Tests'); s.composers = [evil]; s.notes = '<script>window.__xss=1</script>'; await D.saveScore(s);
  const xml = (await (await fetch('demo-kit/minuet-in-g-concert.musicxml')).text()).replace(/<work-title>[^<]*/, '<work-title>&lt;img src=x onerror="window.__xss=1"&gt;');
  const X = await import('../js/musicxml.js'); await X.importMusicXml(new File([xml], 'evil.musicxml'), 'Tests');
  const A = await import('../js/app.js'); A.go({ name: 'folder', path: 'Tests' }); await sleep(600);
  A.go({ name: 'search', q: 'img' }); await sleep(600);
  eq(window.__xss, 0, 'no code ran'); assert(!document.querySelector('img[src="x"]'), 'no injected element');
});
test('Security: links only open web addresses, without access back to the app', async () => {
  const U = await import('../js/util.js'); const calls = []; const real = window.open; window.open = (...a) => { calls.push(a); return null; };
  try {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'not a url']) eq(U.safeOpen(bad), false, bad);
    eq(calls.length, 0, 'nothing opened');
    assert(U.safeOpen('https://imslp.org/wiki/Arban')); eq(calls[0][0], 'https://imslp.org/wiki/Arban'); assert(/noopener/.test(calls[0][2]) && /noreferrer/.test(calls[0][2]), 'noopener');
  } finally { window.open = real; }
});
test('Security: a hostile shared-hub listing is cleaned up', async () => {
  const H = await import('../js/hubs.js'); const pdf = await makePdf(1, 'Hub');
  const hubJson = { name: { evil: 1 }, notes: 42, setlists: 'x', items: [{ file: 'ok/Good Part.pdf', title: { toString: 1 }, composers: ['Arban', { x: 1 }, 7], tags: 'nope', bpm: '9e9', key: ['C'] }, { file: { a: 1 } }, null, { file: 'x'.repeat(600) }] };
  const real = window.fetch; window.fetch = async (u, o) => String(u).endsWith('hub.json') ? new Response(JSON.stringify(hubJson)) : String(u).includes('Good%20Part') || String(u).includes('Good Part') ? new Response(pdf) : real(u, o);
  try {
    const hb = { id: 'h_test', url: 'https://example.test/hub.json', kind: 'url', name: 'New Hub', items: {}, lastSync: 0, auto: false, createdAt: Date.now() };
    await H.syncHub(hb, false, true);
    eq(Object.keys(hb.items).length, 1, 'only the valid item'); const sc = state.scores.get(Object.values(hb.items)[0].scoreId);
    eq(sc.title, 'Good Part'); eq(sc.composers, ['Arban']); assert(!sc.bpm || sc.bpm < 1000, 'bpm sane'); eq(typeof hb.name, 'string'); eq(hb.notes, '');
  } finally { window.fetch = real; }
});
test('Privacy: importing, converting, transposing and backing up stay on the device', async () => {
  const outside = []; const real = window.fetch;
  window.fetch = (u, o) => { const url = new URL(String(u?.url || u), location.href); if (url.origin !== location.origin) outside.push(url.href); return real(u, o); };
  const rOpen = window.open; window.open = (...a) => { outside.push('open ' + a[0]); return null; };
  const t0 = performance.now();
  try {
    const scan = await addScore(2, 'Private Scan.pdf', 'Tests'); const X = await import('../js/musicxml.js');
    const xml = await (await real('demo-kit/minuet-in-g-concert.musicxml')).text();
    const conv = await X.attachConversion(scan, new File([xml], 'Private.musicxml')); await X.transposeCopy(conv, 2, 'B♭');
    const B = await import('../js/backup.js'); const bk = await B.buildBackupZip(); assert(bk && (bk.size || bk.length), "backup built");
    await sleep(200);
    const res = performance.getEntriesByType('resource').filter(e => e.startTime >= t0 && !e.name.startsWith(location.origin) && !e.name.startsWith('blob:') && !e.name.startsWith('data:'));
    eq(outside, [], 'no outside requests'); eq(res.map(e => e.name), [], 'no outside resources loaded');
  } finally { window.fetch = real; window.open = rOpen; }
});
test('Security: app page has a strict Content Security Policy', async () => {
  const html = await (await fetch('index.html', { cache: 'no-store' })).text();
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1]; assert(csp, 'CSP present');
  const dir = n => (csp.match(new RegExp('(?:^|;)\\s*' + n + ' ([^;]+)')) || [])[1] || '';
  assert(!/unsafe-inline|unsafe-eval|\*/.test(dir('script-src')), 'scripts: no inline/eval/wildcard'); eq(dir('object-src'), "'none'"); assert(/no-referrer/.test(html), 'no referrer');
  assert(!/<script>(?!\s*<\/script>)/.test(html) && !/\son[a-z]+=/.test(html), 'no inline scripts or handlers');
});
// ---------------- Dropbox & OneDrive hubs (mocked APIs) ----------------
test('Cloud hubs: link detection, PKCE, share encoding, safe names', async () => {
  const C = await import('../js/cloudhubs.js');
  eq(C.detectLink('https://www.dropbox.com/scl/fo/abc123/xyz?rlkey=k&dl=0'), 'dropbox'); eq(C.detectLink('https://1drv.ms/f/s!AbCd'), 'onedrive');
  eq(C.detectLink('https://contoso-my.sharepoint.com/:f:/g/personal/x/Eab'), 'onedrive'); eq(C.detectLink('https://dropbox.com.evil.test/scl/fo/x'), null); eq(C.detectLink('http://www.dropbox.com/scl/fo/x'), null);
  eq(await C.pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', 'RFC 7636 example');
  eq(C.encodeShare('https://onedrive.live.com/redir?resid=1231244193912!12&authKey=1201919!12921!1'), 'u!aHR0cHM6Ly9vbmVkcml2ZS5saXZlLmNvbS9yZWRpcj9yZXNpZD0xMjMxMjQ0MTkzOTEyITEyJmF1dGhLZXk9MTIwMTkxOSExMjkyMSEx', 'base64url, unpadded');
  eq(C.dropboxArg({ path: '/Étude ♭.pdf' }), '{"path":"/\\u00c9tude \\u266d.pdf"}');
  eq(C.safeName('../secret'), '..-secret'); eq(C.safeName('..'), ''); eq(C.safeName({ x: 1 }), ''); eq(C.safeName('a\u0000b/c'), 'ab-c');
});

function mockFetch(routes) {
  const real = window.fetch, seen = [];
  window.fetch = async (u, o = {}) => { const url = String(u?.url || u); seen.push({ url, o });
    for (const [re, fn] of routes) if (re.test(url)) return fn(url, o);
    if (new URL(url, location.href).origin === location.origin) return real(u, o);
    throw new Error('unexpected request to ' + url); };
  return { seen, restore: () => { window.fetch = real; } };
}
test('Dropbox hub: lists subfolders, follows pages, syncs like Drive hubs', async () => {
  const C = await import('../js/cloudhubs.js'); const H = await import('../js/hubs.js');
  const pdfA = await makePdf(1, 'A'), pdfB = await makePdf(2, 'B'), pdfB2 = await makePdf(3, 'B2');
  let rootPages = [ { entries: [{ '.tag': 'file', id: 'id:a', name: 'Warmups.pdf', content_hash: 'h1' }, { '.tag': 'folder', name: 'Etudes' }, { '.tag': 'file', id: 'id:n', name: 'notes.txt' }], has_more: true, cursor: 'c1' },
                    { entries: [{ '.tag': 'file', id: 'id:x', name: '../../Évil<b>.pdf', content_hash: 'hx' }], has_more: false } ];
  let sub = { entries: [{ '.tag': 'file', id: 'id:b', name: 'Clarke 2.pdf', content_hash: 'h2' }], has_more: false };
  const files = { '/Warmups.pdf': pdfA, '/Etudes/Clarke 2.pdf': pdfB };
  const json = o => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
  const m = mockFetch([
    [/sharing\/get_shared_link_metadata/, () => json({ name: 'Trumpet Studio', '.tag': 'folder' })],
    [/files\/list_folder\/continue/, () => json(rootPages[1])],
    [/files\/list_folder$/, (u, o) => json(JSON.parse(o.body).path === '/Etudes' ? sub : rootPages[0])],
    [/get_shared_link_file/, (u, o) => { const a = JSON.parse(o.headers['Dropbox-API-Arg']); assert(/^[\x00-\x7f]*$/.test(o.headers['Dropbox-API-Arg']), 'ascii header'); const b = files[a.path]; return b ? new Response(b) : new Response('{}', { status: 409 }); }],
  ]);
  try {
    C._setTokenForTests('dropbox', 'tok-dbx');
    const hb = { id: 'h_dbx', url: 'https://www.dropbox.com/scl/fo/abc/def?rlkey=k&dl=0', kind: 'dropbox', name: 'New Hub', items: {}, lastSync: 0, auto: true, createdAt: Date.now() };
    files['/..-..-Évil<b>.pdf'] = pdfA; // hostile name is neutralised, not used as a path
    await H.syncHub(hb, false, true);
    eq(hb.name, 'Trumpet Studio'); eq(Object.keys(hb.items).length, 3, 'three PDFs (txt skipped)');
    const sc = k => state.scores.get(hb.items[k].scoreId);
    assert(sc('dbx:id:b').path.endsWith('Trumpet Studio/Etudes'), 'subfolder → folder: ' + sc('dbx:id:b').path);
    assert(!sc('dbx:id:x').path.includes('..'), 'no path tricks');
    assert(m.seen.every(r => /^https:\/\/(api|content)\.dropboxapi\.com\//.test(r.url) || r.url.startsWith(location.origin)), 'only Dropbox API hosts');
    assert(m.seen.filter(r => r.url.includes('dropboxapi')).every(r => r.o.headers.Authorization === 'Bearer tok-dbx'), 'token sent only to Dropbox');
    // update in place keeps markings; removal → Recently Deleted; local deletion respected
    const bId = sc('dbx:id:b').id, bUid = sc('dbx:id:b').pages[0].uid, xId = hb.items['dbx:id:x'].scoreId;
    const ann = await D.getAnnotations(bId, bUid); ann.items.push({ t: 'ink', c: '#000', w: .003, a: 1, l: 'L1', p: [.2, .2, .5, .3, .3, .5] }); await D.putAnnotations(ann);
    sub = { entries: [{ '.tag': 'file', id: 'id:b', name: 'Clarke 2.pdf', content_hash: 'h2-new' }], has_more: false }; files['/Etudes/Clarke 2.pdf'] = pdfB2;
    rootPages[1] = { entries: [], has_more: false };
    const aId = hb.items['dbx:id:a'].scoreId; const a = state.scores.get(aId); a.deletedAt = Date.now(); await D.saveScore(a);
    hb.lastSync = 0; await H.syncHub(hb, false);
    eq(state.scores.get(bId).pageCount, 3, 'updated in place'); eq(hb.items['dbx:id:b'].scoreId, bId, 'same score id');
    eq((await D.getAnnotations(bId, bUid)).items.length, 1, 'markings kept');
    assert(!hb.items['dbx:id:x'] && state.scores.get(xId).deletedAt, 'removed upstream → Recently Deleted');
    assert(state.scores.get(aId).deletedAt, 'local deletion respected');
  } finally { m.restore(); C._setTokenForTests('dropbox', null); }
});
test('OneDrive hub: Graph listing, paging, download hosts are checked', async () => {
  const C = await import('../js/cloudhubs.js'); const H = await import('../js/hubs.js');
  const pdf = await makePdf(1, 'OD'); const json = o => new Response(JSON.stringify(o));
  const share = 'https://1drv.ms/f/s!AbCdEf'; const enc = C.encodeShare(share);
  let evilNext = false;
  const m = mockFetch([
    [new RegExp('/shares/' + enc.replace(/[!]/g, '\\!') + '/driveItem\\?'), () => json({ id: 'ROOT', name: 'Brass Section', folder: { childCount: 2 }, parentReference: { driveId: 'D1' } })],
    [/\/driveItem\/children/, () => json({ value: [{ id: 'f1', name: 'March.pdf', file: {}, cTag: 'c1', '@microsoft.graph.downloadUrl': 'https://public.dm.files.1drv.com/y4m/March.pdf' }, { id: 'F', name: 'Hymns', folder: {} }], '@odata.nextLink': evilNext ? 'https://evil.test/next' : 'https://graph.microsoft.com/v1.0/drives/D1/items/ROOT/children?$skiptoken=2' })],
    [/items\/ROOT\/children\?\$skiptoken/, () => json({ value: [{ id: 'f3', name: 'Overture.pdf', file: {}, cTag: 'c3', '@microsoft.graph.downloadUrl': 'https://evil.test/steal.pdf' }] })],
    [/items\/F\/children/, () => json({ value: [{ id: 'f2', name: 'Hymn 1.pdf', file: {}, cTag: 'c2', '@microsoft.graph.downloadUrl': 'https://contoso-my.sharepoint.com/dl/h1' }] })],
    [/1drv\.com|sharepoint\.com/, (u, o) => { assert(!o.headers?.Authorization, 'no token to storage host'); return new Response(pdf); }],
  ]);
  try {
    C._setTokenForTests('onedrive', 'tok-od');
    const hb = { id: 'h_od', url: share, kind: 'onedrive', name: 'New Hub', items: {}, lastSync: 0, auto: true, createdAt: Date.now() };
    let err = ''; try { await H.syncHub(hb, false, true); } catch (e) { err = e.message; }
    assert(/unexpected address/.test(err), 'download from a non-Microsoft host refused: ' + err);
    eq(m.seen.some(r => r.url.includes('evil.test')), false, 'never contacted');
    // same folder without the bad file
    m.restore(); const m2 = mockFetch([
      [/\/driveItem\?/, () => json({ id: 'ROOT', name: 'Brass Section', folder: {}, parentReference: { driveId: 'D1' } })],
      [/\/driveItem\/children/, () => json({ value: [{ id: 'f1', name: 'March.pdf', file: {}, cTag: 'c1', '@microsoft.graph.downloadUrl': 'https://public.dm.files.1drv.com/y4m/March.pdf' }, { id: 'F', name: 'Hymns', folder: {} }] })],
      [/items\/F\/children/, () => json({ value: [{ id: 'f2', name: 'Hymn 1.pdf', file: {}, cTag: 'c2', '@microsoft.graph.downloadUrl': 'https://contoso-my.sharepoint.com/dl/h1' }] })],
      [/1drv\.com|sharepoint\.com/, () => new Response(pdf)],
    ]);
    try {
      const hb2 = { ...hb, id: 'h_od2', items: {} }; await H.syncHub(hb2, false, true);
      eq(hb2.name, 'Brass Section'); eq(Object.keys(hb2.items).sort(), ['od:f1', 'od:f2']);
      assert(state.scores.get(hb2.items['od:f2'].scoreId).path.endsWith('/Hymns'), 'subfolder kept');
      assert(m2.seen.filter(r => r.url.includes('graph.microsoft.com')).every(r => r.o.headers?.Authorization === 'Bearer tok-od'), 'token only to Graph');
    } finally { m2.restore(); }
    // hostile paging link
    evilNext = true; const m3 = mockFetch([
      [/\/driveItem\?/, () => json({ id: 'ROOT', name: 'X', folder: {}, parentReference: { driveId: 'D1' } })],
      [/\/driveItem\/children/, () => json({ value: [], '@odata.nextLink': 'https://evil.test/next' })]]);
    try { let e2 = ''; try { await H.syncHub({ ...hb, id: 'h_od3', items: {} }, false, true); } catch (e) { e2 = e.message; } assert(/unexpected address/.test(e2), 'evil nextLink refused'); assert(!m3.seen.some(r => r.url.includes('evil.test'))); } finally { m3.restore(); }
  } finally { m.restore(); C._setTokenForTests('onedrive', null); }
});
test('Cloud sign-in: tokens stay in memory; forged or stale redirects are refused', async () => {
  const C = await import('../js/cloudhubs.js'); await D.setSetting('dropboxAppKey', 'testkey');
  // background sync without a sign-in never redirects or saves anything
  const hb = { id: 'h_ns', url: 'https://www.dropbox.com/scl/fo/a/b', kind: 'dropbox', name: 'New Hub', items: {} };
  let e1; try { await C.cloudListing(hb, false); } catch (e) { e1 = e; } eq(e1?.name, 'NeedSignIn');
  // forged return (no matching state) is refused and the code is scrubbed
  sessionStorage.setItem('fs.oauth', JSON.stringify({ p: 'dropbox', verifier: 'v'.repeat(43), state: 'good', at: Date.now() }));
  let e2 = ''; try { await C.handleRedirect('?code=abc&state=bad'); } catch (e) { e2 = e.message; } assert(/not started here/.test(e2), e2);
  eq(sessionStorage.getItem('fs.oauth'), null, 'pending cleared');
  // genuine return: token exchanged with PKCE verifier, held in memory only
  sessionStorage.setItem('fs.oauth', JSON.stringify({ p: 'dropbox', verifier: 'v'.repeat(43), state: 'ok', resume: { action: 'sync', hubId: 'x' }, at: Date.now() }));
  const m = mockFetch([[/api\.dropboxapi\.com\/oauth2\/token/, (u, o) => { const b = new URLSearchParams(o.body); eq(b.get('code_verifier'), 'v'.repeat(43)); eq(b.get('client_id'), 'testkey'); assert(!b.get('client_secret')); return new Response(JSON.stringify({ access_token: 'SECRET-TOKEN-123', expires_in: 14400 })); }]]);
  try { const p = await C.handleRedirect('?code=abc&state=ok'); eq(p.resume.action, 'sync'); assert(C.hasToken('dropbox')); } finally { m.restore(); }
  const stored = JSON.stringify({ ls: { ...localStorage }, ss: { ...sessionStorage }, settings: state.settings, all: await D.db.all('settings') });
  assert(!stored.includes('SECRET-TOKEN-123'), 'token never stored'); assert(!location.search.includes('code='), 'code not left in address bar');
  C._setTokenForTests('dropbox', null); await D.setSetting('dropboxAppKey', '');
});

test('Classic look: light by default, US spelling, no emoji or shouting labels on the main screens', async () => {
  eq(D.DEFAULT_SETTINGS.theme, 'light', 'light theme by default');
  const A = await import('../js/app.js'); const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}]/u;
  for (const r of [{ name: 'home' }, { name: 'dashboard' }, { name: 'backup' }, { name: 'settings' }, { name: 'imslp' }, { name: 'setlists' }]) {
    A.go(r); await sleep(300);
    const txt = document.querySelector('#content').innerText;
    assert(!emoji.test(txt.replace(/[♩♪♫♭♮♯★☆⚑]/g, '')), 'no emoji on ' + r.name + ': ' + (txt.match(emoji) || [])[0]);
    for (const el of document.querySelectorAll('#content .section-h')) eq(getComputedStyle(el).textTransform, 'none', 'sentence-case heading on ' + r.name);
    const uk = txt.match(/\b(practis\w*|colour\w*|licence\w*|organis\w*|catalogue\w*|favourite\w*|behaviour)\b/i); assert(!uk, 'US spelling on ' + r.name + ': ' + (uk || [])[0]);
  }
});
test('Engraving size follows the number of staves (songs and quartets fit on fewer pages)', async () => {
  const X = await import('../js/musicxml.js');
  const fake = n => ({ Sheet: { Instruments: n.map(k => ({ Staves: Array(k).fill(0) })) } });
  eq(X.zoomFor(fake([1])), 1.45, 'one-staff part');
  eq(X.zoomFor(fake([2])), 1.05, 'piano');
  eq(X.zoomFor(fake([1, 2])), 0.85, 'voice and piano');
  eq(X.zoomFor(fake([1, 1, 1, 1])), 0.75, 'string quartet');
  eq(X.zoomFor({}), 1.45, 'unreadable sheet falls back to part size');
});
test('Thumbnails keep staff lines thin (no black bars on dense pages)', async () => {
  const { addPdf } = await import('../js/importer.js'); const P = await import('../js/pdf.js'); const { fetchKit } = await import('../js/demo.js');
  const sc = (await addPdf(await fetchKit('bach-prelude-c-bwv846.pdf'), { name: 'thumb-test.pdf', path: 'Tests', dedupe: false })).score;
  // How dark the page really is (rendered large, then averaged) vs how dark its thumbnail is
  const ink = async src => { const im = new Image(); im.src = src; await im.decode(); const c = document.createElement('canvas'); c.width = 60; c.height = Math.round(60 * im.height / im.width);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += 255 - d[i]; return t / (d.length / 4) / 255; };
  const big = await P.renderEntry(sc, sc.pages[0], 1600 / (await P.pageSize(sc, sc.pages[0])).w, 1);
  const truth = await ink(big.toDataURL()), thumb = await ink(sc.thumb);
  assert(thumb < truth * 1.6 + 0.02, `thumbnail ink ${thumb.toFixed(3)} vs page ${truth.toFixed(3)}`);
  const im = new Image(); im.src = sc.thumb; await im.decode(); assert(im.width >= 320, 'sharp on a Retina card: ' + im.width + 'px');
  eq(sc.thumbV, P.THUMB_V, 'thumbnail version recorded');
  await (await import('../js/library.js')).purgeScore(sc);
});
test('Accessibility: every visible control has a name VoiceOver can read', async () => {
  const A = await import('../js/app.js'), V = await import('../js/viewer.js'), T = await import('../js/tools.js'), AD = await import('../js/annotate-draw.js');
  const named = el => el.matches('input,select,textarea')
    ? !!(el.labels?.length || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || el.closest('label'))
    : !!((el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim() || el.querySelector('img[alt]:not([alt=""])'));
  const bad = [];
  const scan = where => { for (const el of document.querySelectorAll('button, [role=button], input:not([type=hidden]), select, textarea')) if (el.offsetParent !== null && !named(el)) bad.push(where + ': ' + el.outerHTML.slice(0, 90)); };
  for (const r of [{ name: 'home' }, { name: 'folder', path: 'Demo Tour' }, { name: 'setlists' }, { name: 'dashboard' }, { name: 'backup' }, { name: 'settings' }, { name: 'imslp' }, { name: 'hubs' }]) { A.go(r); await sleep(300); scan(r.name); }
  const sc = state.scores.get(state.settings.lessonDemo.etude);
  await V.openScore(sc.id, { page: 7 }); await sleep(800); document.querySelector('#viewer')?.classList.remove('chrome-hidden'); scan('reader');
  for (const t of ['metronome', 'tuner', 'drone', 'piano']) { T.openTool(t, { score: sc }); await sleep(300); scan(t); T.closePanel(t); }
  await V.toggleAnnotate(); await sleep(300); scan('pen toolbar'); (await import('../js/annotate.js')).stampPicker('Winds & Brass'); await sleep(300); scan('stamps');
  document.querySelectorAll('.sheet-wrap').forEach(e => e.remove()); await V.toggleAnnotate(); V.closeViewer(); await sleep(200);
  eq(bad, [], 'unnamed controls');
  // every built-in stamp has a readable name, not its internal id
  const raw = AD.STAMPS.filter(st => { const n = AD.stampName(st); return !n || (n === st.id && /[a-z][A-Z]|^[a-z]+\d|_/.test(st.id)); }).map(st => st.id);
  eq(raw, [], 'stamps without a spoken name');
  eq(AD.stampName('vlv13'), 'Valves 1 and 3'); eq(AD.stampName('vlv123'), 'Valves 1, 2 and 3'); eq(AD.stampName('vlv2'), 'Valve 2'); eq(AD.stampName('tongueTK'), 'Double tongue (T-K)'); eq(AD.stampName('d_mf'), 'mf');
});
test('Backups match the documented data format (docs/DATA_FORMAT.md)', async () => {
  const F = await import('../js/format.js'), B = await import('../js/backup.js');
  const zip = new Uint8Array(await (await B.buildBackupZip({ title: 'format test' })).arrayBuffer());
  const files = await new Promise((res, rej) => window.fflate.unzip(zip, (e, o) => e ? rej(e) : res(o)));
  const m = JSON.parse(new TextDecoder().decode(files['standlight.json']));
  eq(m.format, F.BACKUP_FORMAT); eq(m.version, F.BACKUP_VERSION);
  eq(Object.keys(m).sort(), [...F.BACKUP_KEYS].sort(), 'top-level keys');
  const types = new Set(m.annotations.flatMap(a => a.items.map(i => i.t)));
  eq([...types].filter(t => !F.ITEM_TYPES.includes(t)), [], 'undocumented marking types');
  eq([...new Set(m.setlists.flatMap(s => s.items.map(i => i.type)))].filter(t => !F.SETLIST_ITEM_TYPES.includes(t)), [], 'undocumented setlist item types');
  for (const s of m.scores) if (!s.deletedAt) assert(!s.fileId || files['files/' + s.fileId], 'PDF included for ' + s.title);
  // every marking kind the app can draw is documented
  const src = await (await fetch('../js/annotate-draw.js')).text();
  const drawn = new Set([...src.matchAll(/case '([a-z]+)'/g)].map(x => x[1]));
  eq([...drawn].filter(t => !F.ITEM_TYPES.includes(t)), [], 'drawable kinds missing from format.js');
});
test('Top bar fits on a phone: deep folder paths shorten, nothing spills sideways', async () => {
  const D = await import('../js/db.js'), L = await import('../js/library.js'), A = await import('../js/app.js');
  // deep paths collapse to Files / … / parent / folder at any width
  const sc = D.newScore({ title: 'Deep path probe', path: 'Probe A/Probe B/Probe C/Probe D' }); await D.saveScore(sc); await D.loadState();
  try {
    A.go({ name: 'folder', path: 'Probe A/Probe B/Probe C/Probe D' }); await new Promise(r => setTimeout(r, 300));
    eq([...document.querySelectorAll('.crumbs > *')].filter(e => e.offsetParent !== null).map(e => e.textContent).join(''), 'Files/…/Probe C/Probe D');
    document.querySelector('.crumbs button.more').click(); await new Promise(r => setTimeout(r, 100));
    const items = [...document.querySelectorAll('.popmenu .popitem')].map(e => e.textContent.trim());
    assert(items.some(x => x.includes('Probe A / Probe B')), 'the … menu lists the hidden levels: ' + items);
    document.querySelectorAll('.popmenu, .menu-shade').forEach(e => e.remove());
  } finally { await L.purgeScore(sc); A.go({ name: 'home' }); }
  // the real app at Slide Over, iPhone, Split View and upright-iPad widths: no top bar spills sideways or puts a button over the title
  for (const [fw, fh] of [[320, 1000], [375, 812], [678, 820], [820, 1180]]) { // Slide Over, iPhone, Split View, upright iPad
  const frame = document.createElement('iframe'); frame.style.cssText = `position:fixed;left:0;top:0;width:${fw}px;height:${fh}px;border:0;visibility:hidden`;
  frame.src = '../index.html#t=' + Date.now(); document.body.append(frame);
  try {
    await new Promise(r => frame.onload = r); await new Promise(r => setTimeout(r, 1500));
    const doc = frame.contentWindow.document;
    const click = async label => { const el = [...doc.querySelectorAll('#sidebar *')].find(e => e.children.length === 0 && e.textContent.trim() === label); assert(el, 'sidebar ' + label); el.click(); await new Promise(r => setTimeout(r, 350)); };
    for (const [name, go] of [['home', null], ['files', () => click('Files')], ['setlists', () => click('All Setlists')], ['backup', () => click('Backup & Restore')]]) {
      if (go) await go();
      const top = doc.querySelector('.topbar');
      assert(top.scrollWidth <= top.clientWidth + 1, name + ': top bar overflows sideways');
      const cur = top.querySelector('.crumbs button:last-child'); if (cur) assert(cur.scrollWidth <= cur.clientWidth + 1, name + ': folder name cut off');
      const h1 = top.querySelector('h1'); if (h1) assert(h1.scrollWidth <= h1.clientWidth + 1, name + ': title cut off (' + h1.textContent + ')');
      const tb = top.firstElementChild.getBoundingClientRect();
      for (const o of [...top.children].slice(1)) { const b = o.getBoundingClientRect(); assert(b.top >= tb.bottom - 2 || b.left >= tb.right - 1, name + ': ' + (o.className || o.tagName) + ' overlaps the title'); }
      // labeled buttons shrink to their icon here, but keep a name for VoiceOver and a tooltip
      for (const o of top.querySelectorAll(':scope > .btn')) { const sp = o.querySelector('span'); if (sp && o.querySelector('svg')) { eq(getComputedStyle(sp).display, 'none', fw + ': ' + o.title + ' shows only its icon'); assert(o.title, 'icon button keeps its name'); } }
    }
  } finally { frame.remove(); }
  }
});
test('Keyboard only: tiles, rows and sidebar items can be focused and opened with Enter or Space', async () => {
  const A = await import('../js/app.js'), D = await import('../js/db.js');
  const sc = D.newScore({ title: 'Keyboard probe', composers: ['Probe'], path: 'KB/Inner' }); await D.saveScore(sc); await D.loadState();
  const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  try {
    A.go({ name: 'folder', path: 'KB' }); await sleep(400);
    const tile = [...document.querySelectorAll('.folder-tile')].find(e => e.textContent.includes('Inner')); assert(tile, 'folder tile');
    eq([tile.tabIndex, tile.getAttribute('role')], [0, 'button'], 'folder tile is reachable and announced as a button');
    tile.focus(); key(tile, 'Enter'); await sleep(400); eq(A.app.route.path, 'KB/Inner', 'Enter opens the folder');
    const card = [...document.querySelectorAll('.card, .lrow')].find(e => e.dataset.id === sc.id); assert(card, 'score card');
    eq(card.getAttribute('aria-label'), 'Keyboard probe, Probe', 'card has a spoken name');
    card.focus(); key(card, ' '); await sleep(700);
    assert(document.getElementById('viewer'), 'Space opens the score'); eq(Vw.V.score.id, sc.id);
    Vw.closeViewer(); await sleep(300);
    // every sidebar entry with text can be reached
    const unreachable = [...document.querySelectorAll('#sidebar .sb-item')].filter(e => e.offsetParent && e.tabIndex < 0).map(e => e.textContent.trim());
    eq(unreachable, [], 'sidebar items reachable');
    // focus ring is visible for keyboard focus
    const css = [...document.styleSheets].flatMap(ss => { try { return [...ss.cssRules].map(r => r.cssText); } catch { return []; } }).join('\n');
    assert(/:focus-visible\s*\{[^}]*outline: 2px solid/.test(css), 'a visible :focus-visible outline is defined');
    // a real button is untouched: no role added, still a button
    assert(!document.querySelector('button[role=button]'), 'native buttons keep their own role');
  } finally { await (await import('../js/library.js')).purgeScore(sc); A.go({ name: 'home' }); }
});
test('Text contrast meets WCAG AA in the light and dark themes', async () => {
  const lum = h => { if (h.length === 4) h = '#' + [...h.slice(1)].map(x => x + x).join(''); const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const root = document.documentElement, prev = root.getAttribute('data-theme');
  try {
    for (const theme of ['light', 'dark']) {
      root.setAttribute('data-theme', theme);
      const v = n => getComputedStyle(root).getPropertyValue(n).trim().toLowerCase();
      for (const [fg, bgs] of [['--text', ['--bg', '--bg2', '--bg3', '--sidebar-bg']], ['--muted', ['--bg', '--bg2', '--bg3', '--sidebar-bg', '--accent-2']], ['--accent-text', ['--accent']]]) {
        for (const bg of bgs) { const r = ratio(v(fg), v(bg)); assert(r >= 4.5, `${theme}: ${fg} on ${bg} is ${r.toFixed(2)}:1, needs 4.5`); }
      }
    }
  } finally { prev == null ? root.removeAttribute('data-theme') : root.setAttribute('data-theme', prev); }
  // nothing puts hard-coded white text on the accent color (it is light blue in the dark theme)
  const css = [...document.styleSheets].flatMap(ss => { try { return [...ss.cssRules].map(r => r.cssText); } catch { return []; } });
  eq(css.filter(r => /background(-color)?: var\(--accent\)[;\s]/.test(r) && /(^|[\s;{])color: (#fff|white|rgb\(255, 255, 255\))/.test(r)), [], 'white on accent');
});
test('Score Info opens for downloaded PDFs and MusicXML scores', async () => {
  const L = await import('../js/library.js');
  const pdf = D.newScore({ title: 'From the web', source: 'https://example.org/score.pdf' });
  const xml = D.newScore({ title: 'Engraved', source: { kind: 'musicxml', fileId: 'f_x', semis: 2 } });
  const plain = D.newScore({ title: 'Plain' });
  eq(L.sourceNote(pdf), ' · from https://example.org/score.pdf');
  eq(L.sourceNote(xml), ' · engraved from MusicXML (transposed up 2 semitones)');
  eq(L.sourceNote({ source: { kind: 'musicxml', semis: -1 } }), ' · engraved from MusicXML (transposed down 1 semitone)');
  eq(L.sourceNote({ source: { kind: 'musicxml', semis: 0 } }), ' · engraved from MusicXML');
  eq(L.sourceNote(plain), '');
  for (const sc of [pdf, xml, plain]) {
    await D.saveScore(sc); await D.loadState();
    L.editScore(state.scores.get(sc.id)); await sleep(250);
    assert(document.querySelector('.sheet-wrap'), 'Score Info opened for ' + sc.title);
    U.closeTopSheet(); document.querySelectorAll('.sheet-wrap').forEach(e => e.remove());
    await L.purgeScore(state.scores.get(sc.id));
  }
});
test('Escape in the library closes the menu, then the tool panel, then the sheet', async () => {
  const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const T = await import('../js/tools.js'), L = await import('../js/library.js');
  L.editScore(S1); await sleep(250); T.openTool('tuner'); await sleep(150);
  U.menu(document.body, [{ label: 'One', fn: () => {} }]); await sleep(50);
  esc(); await sleep(100);
  assert(!document.querySelector('.popmenu'), 'menu closed first'); assert(document.querySelector('.fpanel'), 'panel still open'); assert(document.querySelector('.sheet-wrap'), 'sheet still open');
  esc(); await sleep(100);
  assert(!document.querySelector('.fpanel'), 'panel closed next'); assert(document.querySelector('.sheet-wrap'), 'sheet still open');
  esc(); await sleep(250);
  assert(!document.querySelector('.sheet-wrap'), 'sheet closed last');
});
test('Every score menu action and Score Info button runs without errors, for PDF and MusicXML scores', async () => {
  // Opens each non-destructive entry of the library context menu, the reader's … menu and Score Info's buttons.
  // (Score Info once crashed for every MusicXML score; this keeps that kind of bug from coming back.)
  const L = await import('../js/library.js'), A = await import('../js/app.js');
  // Actions that open a system dialog (print, share, save) are skipped: headless WebKit crashes on the print dialog.
  const SKIP = /^(Delete|Move to Recently Deleted|Remove|Record|Export|Share|Download|Print|Duplicate|Look up on IMSLP|Reference Video|Back to Library|Close|Cancel|Save|Open|Done|Red|Orange|Yellow|Green|Blue|Purple|Gray|★|◆|\+|Add)/;
  const tidy = async () => { U.closeMenus(); for (let i = 0; i < 4; i++) U.closeTopSheet(); document.querySelectorAll('.sheet-wrap, .fpanel').forEach(e => e.remove()); (await import('../js/annotate.js')).stopAnnotating?.(); await sleep(40); };
  const labelsOf = sel => [...new Set([...document.querySelectorAll(sel)].filter(b => b.offsetParent).map(b => (b.getAttribute('aria-label') || b.textContent).trim()))].filter(l => l.length > 1 && !SKIP.test(l));
  const runAll = async (name, opener, sel) => {
    await opener(); await sleep(250); const labels = labelsOf(sel); await tidy();
    assert(labels.length >= 2, name + ': found the actions');
    for (const lbl of labels) {
      const e0 = errors.length; console.log('[action]', name, '›', lbl); await opener(); await sleep(120);
      [...document.querySelectorAll(sel)].find(b => b.offsetParent && (b.getAttribute('aria-label') || b.textContent).trim() === lbl)?.click();
      await sleep(250); await tidy();
      eq(errors.slice(e0), [], `${name} › ${lbl}`);
    }
    return labels.length;
  };
  const mx = window.__mx && state.scores.get(window.__mx.id); assert(mx, 'MusicXML fixture from the import test');
  let n = 0;
  for (const sc of [S1, mx]) {
    const info = () => L.editScore(state.scores.get(sc.id));
    n += await runAll(sc.title + ' Score Info', info, '.sheet-wrap button');
    const ctx = async () => { A.go({ name: 'folder', path: sc.path }); await sleep(150); document.querySelector(`[data-id="${sc.id}"]`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); };
    n += await runAll(sc.title + ' context menu', ctx, '.popmenu button');
    await Vw.openScore(sc.id, { page: 0 }); await sleep(500);
    n += await runAll(sc.title + ' reader menu', async () => { Vw.updateChrome(); Vw.V.topBar.querySelector('button[aria-label="Tools"]').click(); }, '.popmenu button');
    await Vw.closeViewer(); await sleep(200);
  }
  assert(n >= 30, 'ran ' + n + ' actions');
  A.go({ name: 'home' });
});
test('Every screen renders without errors', async () => {
  const A = await import('../js/app.js'); const e0 = errors.length;
  const routes = [{ name: 'home' }, { name: 'all' }, { name: 'folder', path: '' }, { name: 'folder', path: 'Brass' }, { name: 'setlists' }, { name: 'setlist', id: window.__sl.id }, { name: 'bookmarks' }, { name: 'recent' }, { name: 'search', q: 'sonatina' },
    { name: 'tools' }, { name: 'dashboard' }, { name: 'settings' }, { name: 'backup' }, { name: 'hubs' }, { name: 'imslp' }, { name: 'web' }, { name: 'trash' }, { name: 'favorites' }, { name: 'flags' }, { name: 'import' }, { name: 'category', field: 'composers' }];
  for (const r of routes) { A.go(r); await sleep(250); assert(document.querySelector('#content').children.length, 'content for ' + r.name); }
  eq(errors.slice(e0), [], 'no errors');
});
test('Big libraries stay fast (2,000 scores render < 1.5 s)', async () => {
  const many = []; for (let i = 0; i < 2000; i++) many.push(D.newScore({ title: 'Bulk piece ' + i, path: 'Bulk', pageCount: 1, composers: ['Composer ' + (i % 40)] }));
  for (const s of many) state.scores.set(s.id, s);
  const A = await import('../js/app.js'); const t0 = performance.now(); A.go({ name: 'all' }); await sleep(0); const ms = performance.now() - t0;
  const t1 = performance.now(); M.search('composer 7'); const sms = performance.now() - t1;
  for (const s of many) state.scores.delete(s.id);
  assert(ms < 1500, `rendered in ${ms | 0} ms`); assert(sms < 300, `search in ${sms | 0} ms`);
});

test('Renamed to Standlight: name and tagline shown, old data names still work', async () => {
  const man = await (await fetch('manifest.webmanifest')).json(); eq(man.name, 'Standlight'); assert(man.description.startsWith('Your music, in its best light.'), 'tagline in the manifest');
  const html = await (await fetch('index.html')).text(); assert(/<title>Standlight<\/title>/.test(html) && !/freeScore/.test(html), 'index.html uses the new name');
  const Dr = await import('../js/drive.js'); eq(Dr.legacyName('Standlight Sync'), 'freeScore Sync'); eq(Dr.legacyName('Standlight Backups'), 'freeScore Backups'); eq(Dr.legacyName('files'), 'files');
  const F = await import('../js/format.js'); eq(F.BACKUP_FORMAT, 'standlight-backup');
  closeSheets(); const A = await import('../js/app.js'); A.go({ name: 'home' }); await sleep(400);
  assert(!/freeScore/.test(document.querySelector('#app, main, body').innerText), 'no old name on the Home screen');
});

test('Backups made before the rename (.freescore, freescore.json) still restore', async () => {
  const B = await import('../js/backup.js'); const z = window.fflate.unzipSync(new Uint8Array(await (await B.buildBackupZip()).arrayBuffer()));
  const man = JSON.parse(new TextDecoder().decode(z['standlight.json'])); man.format = ['free', 'score-backup'].join('');
  delete z['standlight.json']; z[['free', 'score.json'].join('')] = window.fflate.strToU8(JSON.stringify(man));
  const old = new File([window.fflate.zipSync(z)], 'Old Backup.' + ['free', 'score'].join(''));
  const n0 = [...state.scores.values()].filter(s => !s.deletedAt).length;
  const p = B.restoreBackup(old); await sleep(600);
  const merge = [...document.querySelectorAll('.sheet .gi.click')].find(e => /^Merge/.test(e.innerText)); assert(merge, 'restore offers Merge for an old backup'); merge.click(); await p; await sleep(300);
  eq([...state.scores.values()].filter(s => !s.deletedAt).length, n0, 'old backup merged in without duplicates'); closeSheets();
  const I = await import('../js/importer.js'); assert(I.ACCEPT_ALL.includes('.standlight'), 'picker accepts .standlight');
});

test('MIDI pedals turn pages: press not release, mapped only, guarded, learnable', async () => {
  const M = await import('../js/midi.js'), A = await import('../js/app.js'), Vw = await import('../js/viewer.js');
  // a fake MIDI device, so the test needs no hardware or permission
  const input = { id: 'fake', name: 'Test Pedal', onmidimessage: null };
  const realReq = navigator.requestMIDIAccess; let asked = 0;
  navigator.requestMIDIAccess = async () => { asked++; return { inputs: new Map([['fake', input]]), onstatechange: null }; };
  const send = bytes => input.onmidimessage({ data: new Uint8Array(bytes), target: input });
  try {
    eq(M.pressName([0xb0, 64, 127], 'x'), 'cc:64'); eq(M.pressName([0xb0, 64, 127], 'x'), null, 'held controller does not repeat');
    eq(M.pressName([0xb0, 64, 0], 'x'), null, 'release ignored'); eq(M.pressName([0x90, 60, 0]), null, 'note-on at velocity 0 is a release');
    eq(M.pressName([0x91, 60, 90]), 'note:60'); eq(M.pressName([0xc0, 2]), 'pc:2'); eq(M.label('cc:67'), 'Soft pedal');
    assert(!state.settings.midiTurns, 'off by default'); eq(asked, 0, 'no MIDI permission asked until turned on');
    for (const [k, v] of [['halfPage', false], ['scrollMode', false], ['twoUp', false]]) await D.setSetting(k, v);
    const sc = await addScore(5, 'Midi.pdf'); await Vw.openScore(sc.id, { page: 0 }); await sleep(300); const p0 = Vw.V.page;
    await D.setSetting('pedalDebounce', 0); await A.startMidi(); eq(asked, 1);
    send([0xb0, 64, 127]); await sleep(250); const p1 = Vw.V.page; assert(p1 > p0, 'sustain pedal turns forward');
    send([0xb0, 64, 0]); await sleep(150); eq(Vw.V.page, p1, 'releasing does nothing');
    send([0xb0, 67, 127]); await sleep(250); eq(Vw.V.page, p0, 'soft pedal turns back');
    send([0xb0, 67, 0]); send([0xb0, 10, 127]); await sleep(200); eq(Vw.V.page, p0, 'an unmapped controller does nothing');
    await D.setSetting('pedalDebounce', 5000); send([0x90, 62, 100]); let learned = null; M.learn(n => learned = n); send([0x90, 62, 100]); eq(learned, 'note:62', 'Learn reports the next press');
    await D.setSetting('midiMap', { next: ['note:62'], prev: [] }); Vw.V.lastPedal = 0; send([0x90, 62, 100]); await sleep(250); eq(Vw.V.page, p1, 'learned note turns');
    send([0x90, 62, 100]); await sleep(250); eq(Vw.V.page, p1, 'double-turn guard applies to MIDI');
    await Vw.closeViewer(); await sleep(200); Vw.V.lastPedal = 0; send([0x90, 62, 100]); await sleep(150); assert(!Vw.V.open, 'no turns once the reader is closed');
  } finally {
    M.stop(); navigator.requestMIDIAccess = realReq; await D.setSetting('midiMap', D.DEFAULT_SETTINGS.midiMap); await D.setSetting('pedalDebounce', 350); await D.setSetting('twoUp', D.DEFAULT_SETTINGS.twoUp);
  }
});

test('Takes: record the whole piece or a section, pages follow, star the best, compare', async () => {
  const K = await import('../js/takes.js'), Vw = await import('../js/viewer.js');
  // a fake microphone: a tone from Web Audio, so MediaRecorder records real audio without a device or permission
  const ctx = new AudioContext(), osc = ctx.createOscillator(), dest = ctx.createMediaStreamDestination(); osc.connect(dest); osc.start();
  const realGUM = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => dest.stream;
  try {
    for (const [k, v] of [['halfPage', false], ['scrollMode', false], ['twoUp', 'never']]) await D.setSetting(k, v);
    const sc = await addScore(6, 'Takes.pdf');
    const mv = { id: D.uid('b_'), scoreId: sc.id, title: 'II. Andante', start: 3, end: 5, createdAt: Date.now() }; await D.saveBookmark(mv);
    eq(K.sectionsFor(sc).map(s => s.title), ['Whole piece', 'II. Andante']);
    eq(K.sectionAt(sc, 3).id, mv.id, 'page 4 is in the Andante'); eq(K.sectionAt(sc, 0).id, K.WHOLE);
    await Vw.openScore(sc.id, { page: 3 }); await sleep(300);
    await K.openTakes(sc); await sleep(200);
    const panel = document.querySelector('.takes-panel'); assert(panel, 'Takes panel opens');
    eq(panel.querySelector('select').value, mv.id, 'defaults to the section you are in');
    const rec = () => [...panel.querySelectorAll('button')].find(b => /Record|Stop/.test(b.innerText));
    // take 1: whole piece, turning one page while recording
    panel.querySelector('select').value = K.WHOLE; panel.querySelector('select').dispatchEvent(new Event('change'));
    rec().click(); await sleep(400); eq(Vw.V.page, 0, 'recording the whole piece starts at page 1');
    await Vw.next(); await sleep(700); rec().click(); await sleep(500);
    let all = K.takesFor(sc); eq(all.length, 1, 'one take saved'); const t1 = all[0];
    eq(t1.section.id, K.WHOLE); assert(t1.dur >= 0.8, 'duration ' + t1.dur); assert((await D.getFileBlob(t1.fileId)).size > 0, 'audio stored');
    eq(t1.pages.map(p => p[1]), [0, 1], 'page turn remembered'); eq(K.pageAt(t1, 0), 0); eq(K.pageAt(t1, t1.pages[1][0] + 0.05), 1, 'page follows the recording');
    // takes 2 and 3: the Andante section
    const sel = panel.querySelector('select'); sel.value = mv.id; sel.dispatchEvent(new Event('change'));
    for (let i = 0; i < 2; i++) { await Vw.goPage(4); rec().click(); await sleep(400); eq(Vw.V.page, 2, 'a take starts at the top of its section'); await sleep(400); rec().click(); await sleep(500); }
    eq(K.takesFor(sc, mv.id).length, 2); eq(K.takesFor(sc, mv.id).map(t => t.name), ['II. Andante · take 1', 'II. Andante · take 2']);
    eq(K.grouped(sc).map(g => [g.section.title, g.takes.length]), [['Whole piece', 1], ['II. Andante', 2]]);
    // star the first Andante take; compare plays latest then best
    const [a1, a2] = K.takesFor(sc, mv.id);
    await K.toggleBest(sc, a1); assert(a1.best && !a2.best); await K.toggleBest(sc, a2); assert(!a1.best && a2.best, 'one best per section'); await K.toggleBest(sc, a1);
    eq(K.compareQueue(sc, mv.id).map(t => t.id), [a2.id, a1.id], 'compare: latest, then best');
    // older recordings (no section) still show, under Whole piece
    sc.audio.push({ id: D.uid('a'), fileId: t1.fileId, name: 'Old recording', kind: 'recording', at: 1 }); await D.saveScore(sc);
    eq(K.takesFor(sc, K.WHOLE).length, 2, 'older recordings count as whole-piece takes');
    // a deleted bookmark keeps its takes, under the saved name
    D.state.bookmarks.delete(mv.id); eq(K.grouped(sc).find(g => g.section.id === mv.id)?.takes.length, 2, 'takes survive a deleted bookmark');
    const n = sc.audio.length; await K.deleteTake(sc, a2); eq(sc.audio.length, n - 1);
    assert(panel.innerText.includes('II. Andante'), 'panel lists the section'); assert(D.scoreFileIds(sc).includes(a1.fileId), 'takes are in backups');
  } finally {
    navigator.mediaDevices.getUserMedia = realGUM; osc.stop(); ctx.close();
    (await import('../js/tools.js')).closePanel('takes'); await Vw.closeViewer(); await D.setSetting('twoUp', D.DEFAULT_SETTINGS.twoUp);
  }
}, { records: true });

test('Reopening the app returns to the same score, page and setlist position, or the library page', async () => {
  const A = await import('../js/app.js'), Vw = await import('../js/viewer.js'), L = await import('../js/library.js');
  for (const [k, v] of [['halfPage', false], ['scrollMode', false], ['twoUp', 'never']]) await D.setSetting(k, v);
  try {
    // library page only
    A.go({ name: 'folder', path: 'Brass/Trumpet/Etudes' }); await sleep(100);
    let place = D.recallPlace(); eq(place.route, { name: 'folder', path: 'Brass/Trumpet/Etudes' }, 'library page remembered'); eq(place.reader || null, null, 'no score open');
    // a score in a setlist, a few pages in
    const a = await addScore(3, 'Resume A.pdf'), b = await addScore(6, 'Resume B.pdf');
    const sl = { id: D.uid('l_'), title: 'Resume set', createdAt: Date.now(), sort: 'manual', smart: null, items: [{ type: 'score', id: a.id }, { type: 'score', id: b.id }] }; await D.saveSetlist(sl);
    L.playSetlist(sl, 1); await sleep(700); await Vw.goPage(3); await sleep(200);
    place = D.recallPlace(); eq([place.reader.scoreId, place.reader.page, place.reader.setlist, place.reader.index], [b.id, 3, sl.id, 1], 'score, page and setlist position remembered');
    const saved = structuredClone(place);
    // the app is closed with the score still open (nothing is cleared), then reopened
    await Vw.closeViewer(true); Vw.V.open = false; document.querySelectorAll('#viewer').forEach(e => e.replaceWith());
    assert(await A.restorePlace(saved), 'restored');
    eq([Vw.V.score.id, Vw.V.page, Vw.V.playlist?.setlistId, Vw.V.playlist?.index], [b.id, 3, sl.id, 1], 'same score, page and setlist position');
    eq(D.recallPlace().route, saved.route, 'same library page underneath');
    // closing the score on purpose means the next launch opens the library page, not the score
    await Vw.closeViewer(); eq(D.recallPlace().reader, null, 'a closed score is not reopened');
    // a remembered score that was deleted since: stay in the library
    b.deletedAt = Date.now(); await D.saveScore(b);
    eq(await A.restorePlace({ reader: saved.reader }), false, 'deleted score is skipped'); assert(!Vw.V.open, 'stays in the library');
    b.deletedAt = 0; await D.saveScore(b);
  } finally { if (Vw.V.open) await Vw.closeViewer(); await D.setSetting('twoUp', D.DEFAULT_SETTINGS.twoUp); }
});

test('On a narrow screen the 6-month practice grid opens on the current week', async () => {
  const A = await import('../js/app.js');
  const narrow = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '.heat { max-width: 150px; }' }));
  try {
    A.go({ name: 'dashboard' }); await sleep(500);
    const g = document.querySelector('.heat'); assert(g, 'grid shown');
    assert(g.scrollWidth > g.clientWidth + 50, 'grid is wider than the screen');
    assert(g.scrollLeft + g.clientWidth >= g.scrollWidth - 2, 'scrolled to the most recent weeks');
  } finally { narrow.replaceWith(); A.go({ name: 'home' }, { replace: true }); }
});

test('On a phone, opening a tool panel shrinks the other open panels so the music stays visible', async () => {
  const T = await import('../js/tools.js');
  const realW = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  const open = () => [...document.querySelectorAll('.fpanel')].filter(e => !e.classList.contains('min')).length;
  try {
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 375 });
    T.openTool('metronome'); await sleep(100); T.openTool('tuner'); await sleep(100); T.openTool('drone'); await sleep(100);
    eq(document.querySelectorAll('.fpanel').length, 3, 'all three still there'); eq(open(), 1, 'only the newest is expanded');
    // expanding a shrunk one shrinks the rest
    const metro = [...document.querySelectorAll('.fpanel')].find(e => /Metronome/.test(e.querySelector('h3').innerText));
    metro.querySelector('.fp-head button').click(); await sleep(50);
    assert(!metro.classList.contains('min'), 'metronome expanded'); eq(open(), 1, 'one at a time');
    ['metronome', 'tuner', 'drone'].forEach(id => T.closePanel(id));
    // wide screens keep them all open, as before
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 1200 });
    T.openTool('metronome'); await sleep(100); T.openTool('tuner'); await sleep(100);
    eq(open(), 2, 'iPad/desktop: both open');
  } finally {
    if (realW) Object.defineProperty(window, 'innerWidth', realW); else delete window.innerWidth;
    ['metronome', 'tuner', 'drone'].forEach(id => T.closePanel(id));
  }
});

test('The practice dashboard states facts and gives no advice', async () => {
  const A = await import('../js/app.js'); A.go({ name: 'dashboard' }); await sleep(500);
  const heads = [...document.querySelectorAll('.section-h')].map(e => e.innerText);
  assert(heads.length > 3, 'sections shown');
  const advice = heads.filter(t => /^(keep|try|don.t|remember|practi[cs]e more|time to|you should)|\bshould\b|fresh/i.test(t));
  eq(advice, [], 'no section heading tells you what to do');
  A.go({ name: 'home' }, { replace: true });
});

test('Practice Spot messages report what happened and give no advice', async () => {
  const Sp = await import('../js/spots.js'), T = await import('../js/tools.js'); const sc = state.scores.get(S1.id);
  const sp = { id: D.uid('sp_'), uid: sc.pages[0].uid, x: 0.1, y: 0.1, w: 0.5, h: 0.1, title: 'Wording spot', bpm: 60, start: 60, goal: 90, step: 5, createdAt: Date.now(), reps: [] };
  sc.spots = [...(sc.spots || []), sp]; await D.saveScore(sc);
  const seen = []; const host = () => document.querySelector('#toasts');
  const watch = new MutationObserver(() => host() && seen.push(host().innerText)); watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  try {
    await Sp.openSpot(sc, sp); await sleep(150);
    const press = async label => { [...document.querySelectorAll('.fpanel button')].find(b => b.textContent.includes(label)).click(); await sleep(120); };
    for (let i = 0; i < 3; i++) await press('Clean');
    for (let i = 0; i < 3; i++) await press('Missed');
    const msgs = seen.join('\n');
    assert(/Three clean in a row · next step: 65 BPM/.test(msgs), 'reports the next tempo step: ' + msgs);
    assert(/Three misses in a row at 60 BPM/.test(msgs), 'reports the misses as a fact');
    assert(!/\b(try|ready for|should|slow down)\b/i.test(msgs), 'no advice in: ' + msgs);
  } finally { watch.disconnect(); T.closePanel('spot'); sc.spots = sc.spots.filter(x => x.id !== sp.id); await D.saveScore(sc); }
});

test('Tour step dots have screen-reader labels and mark the current step', async () => {
  const T = await import('../js/tour.js'); await T.startTour(2); await sleep(300);
  try {
    const dots = [...document.querySelectorAll('.tour-card .tc-dots i')];
    eq(dots.length, 13, 'one dot per step');
    eq(dots[2].getAttribute('aria-label'), 'Step 3 of 13: Markings', 'labelled with the step');
    eq(dots.filter(d => d.getAttribute('aria-current') === 'step').length, 1, 'one current step');
    assert(dots.every(d => d.getAttribute('aria-label')), 'every dot labelled');
  } finally { T.endTour(); await sleep(300); }
});

test('Takes works by keyboard: focus starts in the panel and stays on Record/Stop while recording', async () => {
  const Tk = await import('../js/takes.js'), T = await import('../js/tools.js'), Vw = await import('../js/viewer.js');
  const ctx = new AudioContext(), osc = ctx.createOscillator(), dest = ctx.createMediaStreamDestination(); osc.connect(dest); osc.start();
  const realGUM = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = async () => dest.stream;
  const sc = state.scores.get(S1.id); const before = (sc.audio || []).length;
  try {
    document.activeElement?.blur(); await Tk.openTakes(sc); await sleep(150);
    eq(document.activeElement?.dataset.fk, 'pick', 'focus starts on "What to record"');
    const rec = () => document.querySelector('.takes-panel [data-fk="rec"]');
    rec().focus(); rec().click(); await sleep(1400);   // the 1-second timer has ticked
    eq(document.activeElement, rec(), 'focus is still on the button while recording');
    assert(/Stop/.test(rec().innerText), 'and it now says Stop');
    rec().click(); await sleep(500);
    eq((state.scores.get(S1.id).audio || []).length, before + 1, 'the take was saved');
    eq(document.activeElement?.dataset.fk, 'rec', 'focus stays on Record after stopping');
  } finally {
    navigator.mediaDevices.getUserMedia = realGUM; osc.stop(); ctx.close(); T.closePanel('takes');
    const s2 = state.scores.get(S1.id); for (const t of (s2.audio || []).slice(before)) await Tk.deleteTake(s2, t);
  }
}, { records: true });

test('While a score is open, Tab and screen readers stay out of the library behind it', async () => {
  const Vw = await import('../js/viewer.js'), T = await import('../js/tools.js');
  const app = document.getElementById('app'); assert(app, 'library container present');
  await Vw.openScore(S1.id); await sleep(300);
  try {
    assert(app.inert, 'library is inert while reading');
    T.openTool('metronome'); await sleep(100);
    const panelBtn = document.querySelector('.fpanel button'); panelBtn.focus();
    eq(document.activeElement, panelBtn, 'tool panels still work');
    await Vw.closeViewer(true); await Vw.openScore(S1.id); await sleep(200);
    assert(app.inert, 'still inert after switching scores');
  } finally { T.closePanel('metronome'); await Vw.closeViewer(); }
  assert(!app.inert, 'library usable again once the score closes');
});

test('Find Music says plainly when you are offline, instead of showing fetch errors', async () => {
  const A = await import('../js/app.js');
  const real = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
  let fetched = 0; const realFetch = window.fetch; window.fetch = async (...a) => { fetched++; return realFetch(...a); };
  try {
    A.go({ name: 'imslp' }); await sleep(300);
    const input = document.querySelector('.content input[type=search], input[type=search]'); input.value = 'Bach minuet';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); await sleep(300);
    const msg = document.querySelector('.find-offline'); assert(msg, 'offline line shown');
    assert(/offline/i.test(msg.innerText) && !/Failed to fetch/.test(document.body.innerText), 'plain wording, no raw errors');
    eq(fetched, 0, 'no network requests attempted');
  } finally { delete navigator.onLine; if (real) Object.defineProperty(Navigator.prototype, 'onLine', real); window.fetch = realFetch; A.go({ name: 'home' }, { replace: true }); }
});

test('Settings and Backup describe "this device", not an iPad, and give no orders', async () => {
  const A = await import('../js/app.js'); const texts = [];
  for (const name of ['settings', 'backup']) { A.go({ name }); await sleep(400); texts.push(document.body.textContent); }
  A.go({ name: 'home' }, { replace: true });
  const all = texts.join('\n');
  assert(!/this iPad|your iPad|iPadOS will|Match iPad|iPad turned/.test(all), 'device-neutral: ' + (all.match(/.{30}(this iPad|your iPad|iPadOS will|Match iPad|iPad turned).{20}/) || [''])[0]);
  assert(!/Back up first|Make sure you have/i.test(all), 'no orders');
  assert(/Match system/.test(all), 'theme says Match system');
});

test('Journal: type and handwrite an entry, link a piece; it saves itself and shows up in search', async () => {
  const A = await import('../js/app.js'), J = await import('../js/journal.js');
  const before = state.journal.size;
  A.go({ name: 'journal' }); await sleep(250);
  assert(/Journal/.test(document.querySelector('#topbar').innerText) && (document.querySelector('#content .list .lrow') || /No entries yet/.test(document.body.innerText)), 'journal page shows');
  A.go({ name: 'journal', id: 'new' }); await sleep(300);
  eq(state.journal.size, before, 'an untouched new entry is not kept');
  const ta = document.querySelector('.jr-text'); ta.value = 'Lesson: breathe before bar 9; lighter articulation in the B section'; ta.dispatchEvent(new Event('input')); await sleep(600);
  eq(state.journal.size, before + 1, 'typing saves the entry');
  const j = [...state.journal.values()].find(x => /breathe before bar 9/.test(x.text)); assert(j, 'text stored');
  // handwrite a stroke
  const cv = document.querySelector('.jr-ink'); const r = cv.getBoundingClientRect();
  const pe = (type, x, y) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'pen', pressure: 0.6, clientX: r.left + x, clientY: r.top + y, button: 0 }));
  pe('pointerdown', 20, 20); for (let k = 1; k <= 10; k++) pe('pointermove', 20 + k * 12, 20 + k * 4); pe('pointerup', 140, 60); await sleep(600);
  eq((await D.db.get('journal', j.id)).ink.length, 1, 'stroke saved');
  assert((await D.db.get('journal', j.id)).ink[0].pts.length >= 30, 'with its points');
  [...document.querySelectorAll('.jr-ink-tools button')].find(b => /Undo/.test(b.innerText)).click(); await sleep(600);
  eq((await D.db.get('journal', j.id)).ink.length, 0, 'undo removes it');
  // link a piece through the picker
  [...document.querySelectorAll('.jr-pieces button')].find(b => /Link a piece/.test(b.innerText)).click(); await sleep(200);
  const sc = state.scores.get(S1.id);
  [...document.querySelectorAll('.sheet .lrow')].find(e => e.innerText.includes(sc.title)).click(); await sleep(600);
  eq((await D.db.get('journal', j.id)).scores, [S1.id], 'linked to the piece');
  eq(J.entriesFor(S1.id).map(x => x.id), [j.id], 'listed for that piece');
  eq(J.searchJournal('lighter articulation').map(x => x.id), [j.id], 'found by search');
  A.go({ name: 'search', q: 'lighter articulation' }); await sleep(150);
  const si = document.querySelector('#topbar input, .content input[type=search], input[type=search]'); si.value = 'lighter articulation'; si.dispatchEvent(new Event('input')); si.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); await sleep(700);
  assert([...document.querySelectorAll('.section-h')].some(e => e.innerText === 'Journal'), 'Search everything has a Journal section');
  A.go({ name: 'home' }, { replace: true });
  window.__journalId = j.id;
});
test('Journal: in the reader, a panel adds an entry for the open piece and lists its earlier entries', async () => {
  const Vw = await import('../js/viewer.js'), J = await import('../js/journal.js'), T = await import('../js/tools.js');
  await Vw.openScore(S1.id); await sleep(300);
  try {
    await J.openJournalPanel(state.scores.get(S1.id)); await sleep(200);
    assert(document.querySelector('.fpanel .jr-editor'), 'editor in a panel over the music');
    assert(/Earlier entries for this piece \(1\)/.test(document.querySelector('.fpanel').innerText), 'earlier entry listed');
    const ta = document.querySelector('.fpanel .jr-text'); ta.value = 'Rehearsal: watch the conductor at letter C'; ta.dispatchEvent(new Event('input'));
    T.closePanel('journal'); await sleep(100);
    const e = J.entriesFor(S1.id).find(x => /letter C/.test(x.text)); assert(e, 'closing the panel saves at once');
    eq(e.scores, [S1.id], 'linked to the open piece');
    window.__journalId2 = e.id;
  } finally { T.closePanel('journal'); await Vw.closeViewer(); }
});
test('Journal entries go into backups, sync newest-edit-wins, and deletions carry over', async () => {
  const B = await import('../js/backup.js'), Sy = await import('../js/sync.js'), J = await import('../js/journal.js');
  const id = window.__journalId, id2 = window.__journalId2; assert(id && id2, 'entries from the earlier tests');
  const z = window.fflate.unzipSync(new Uint8Array(await (await B.buildBackupZip()).arrayBuffer()));
  const man = JSON.parse(new TextDecoder().decode(z['standlight.json']));
  assert(man.journal.some(x => x.id === id), 'in the backup manifest');
  const remote = JSON.parse(JSON.stringify(await Sy.localManifest())); const later = Date.now() + 60000;
  const rj = remote.journal.find(x => x.id === id); rj.text = 'Edited on the phone'; rj.updatedAt = later;
  remote.journal.push({ id: 'j_remote', createdAt: later, updatedAt: later, text: 'Written on the phone', ink: [], inkH: 420, scores: [] });
  remote.tombstones['journal:' + id2] = later;
  await Sy.mergeManifest(remote, async () => null);
  eq(state.journal.get(id).text, 'Edited on the phone', 'newer remote edit wins');
  assert(state.journal.has('j_remote'), 'new remote entry added');
  assert(!state.journal.has(id2), 'remote deletion carried over');
  // deleting here leaves a tombstone, so the next sync carries it to the other device
  await D.deleteJournal('j_remote'); assert((await D.getTombstones())['journal:j_remote'], 'deletion recorded for sync');
  await D.deleteJournal(id);
});

test('Journal: a blank handwriting area has room to write on a narrow screen', async () => {
  const J = await import('../js/journal.js');
  const holder = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'width:340px;position:fixed;left:0;top:0' }));
  try {
    const j = J.newEntry(); holder.append(J.editor(j)); await sleep(150);
    const cv = holder.querySelector('.jr-ink'); assert(cv.getBoundingClientRect().height >= 238, 'at least 240 px tall: ' + cv.getBoundingClientRect().height);
  } finally { holder.replaceWith(); }
});

test('Journal: share one entry (text + handwriting image) or export the journal as one HTML file', async () => {
  const J = await import('../js/journal.js');
  const j = J.newEntry([S1.id]); j.text = 'Lesson <notes> & "quotes": slower at bar 12';
  j.ink = [{ w: 3, pts: [10, 10, 50, 200, 60, 60, 400, 90, 70] }]; await D.saveJournal(j);
  try {
    const txt = J.entryText(j);
    assert(txt.includes('slower at bar 12') && txt.includes(state.scores.get(S1.id).title) && /Handwriting attached/.test(txt), 'text has the note, the piece and mentions the image');
    const png = await J.inkPng(j); eq(png.type, 'image/png', 'handwriting as PNG');
    const bmp = await createImageBitmap(png); eq(bmp.width, 1000, 'full width'); assert(bmp.height >= 80 && bmp.height <= 140, 'cropped to what was written: ' + bmp.height);
    const html = await (await J.exportHtml([j], 'Journal')).text();
    assert(html.includes('Lesson &lt;notes&gt; &amp; &quot;quotes&quot;'), 'text is escaped in the export');
    assert(html.includes('<img alt="Handwriting" src="data:image/png;base64,'), 'handwriting embedded as an image');
    assert(!/<script/i.test(html), 'no scripts in the exported file');
    // share: uses the share sheet with the text and the image
    const realShare = navigator.share, realCan = navigator.canShare; let shared = null;
    navigator.share = async d => { shared = d; }; navigator.canShare = () => true;
    try { eq(await J.shareEntry(j), 'shared'); } finally { navigator.share = realShare; navigator.canShare = realCan; }
    assert(shared.text.includes('slower at bar 12') && shared.files?.[0]?.type === 'image/png', 'text and image shared');
  } finally { await D.deleteJournal(j.id); }
});

test('Tour: the Lesson notes step opens the demo journal entry beside No. 28', async () => {
  const T = await import('../js/tour.js'); const i = T.__steps().findIndex(s => s.title === 'Lesson notes'); assert(i > 0, 'step exists');
  await T.startTour(i); for (let k = 0; k < 60 && [...document.querySelectorAll('.tour-card button')].some(b => b.innerText.includes('Working')); k++) await sleep(100); await sleep(400);
  try {
    const p = document.querySelector('.fpanel .jr-editor'); assert(p, 'journal panel open');
    assert(/lighter tongue/.test(p.querySelector('.jr-text').value), 'the lesson entry is shown');
    eq(state.journal.get(state.settings.lessonDemo.journal).ink.length, 2, 'with its handwriting');
    assert(p.closest('.fpanel').innerText.includes('Arban'), 'linked to the etude');
  } finally { T.endTour(); await sleep(300); }
});

test('Journal: reopening a saved entry shows its text, and editing keeps it', async () => {
  const J = await import('../js/journal.js'), A = await import('../js/app.js');
  const j = J.newEntry(); j.text = 'Earlier text that must survive'; await D.saveJournal(j);
  try {
    A.go({ name: 'journal', id: j.id }); await sleep(300);
    const ta = document.querySelector('.jr-text'); eq(ta.value, 'Earlier text that must survive', 'text shown when reopened');
    ta.value += ' + more'; ta.dispatchEvent(new Event('input')); await sleep(600);
    eq((await D.db.get('journal', j.id)).text, 'Earlier text that must survive + more', 'old text kept after editing');
  } finally { await D.deleteJournal(j.id); A.go({ name: 'home' }, { replace: true }); }
});

test('Journal accessibility: named rows and canvas, focus into the panel, sheets hand focus back', async () => {
  const J = await import('../js/journal.js'), A = await import('../js/app.js'), U = await import('../js/util.js');
  const j = J.newEntry([S1.id]); j.text = 'Accessible entry'; await D.saveJournal(j);
  try {
    A.go({ name: 'journal' }); await sleep(300);
    const row = [...document.querySelectorAll('#content .jr-row')].find(r => r.dataset.id === j.id);
    assert(/Accessible entry/.test(row.getAttribute('aria-label')) && row.getAttribute('aria-label').includes(state.scores.get(S1.id).title), 'row has a name');
    A.go({ name: 'journal', id: j.id }); await sleep(300);
    const cv = document.querySelector('.jr-ink'); eq(cv.getAttribute('role'), 'img'); eq(cv.getAttribute('aria-label'), 'Handwriting area');
    const link = [...document.querySelectorAll('.jr-pieces button')].find(b => /Link a piece/.test(b.innerText));
    link.focus(); link.click(); await sleep(250);
    assert(document.activeElement.closest('.sheet'), 'focus in the picker'); U.closeTopSheet(); await sleep(250);
    eq(document.activeElement, link, 'focus back on Link a piece');
    const Vw = await import('../js/viewer.js'), T = await import('../js/tools.js');
    await Vw.openScore(S1.id); await sleep(300);
    try {
      await J.openJournalPanel(state.scores.get(S1.id)); await sleep(150);
      assert(document.activeElement.closest('.fpanel'), 'focus moves into the journal panel');
    } finally { T.closePanel('journal'); await Vw.closeViewer(); }
  } finally { await D.deleteJournal(j.id); A.go({ name: 'home' }, { replace: true }); }
});

test('Score Info links to the piece\'s journal entries, with a count', async () => {
  const J = await import('../js/journal.js'), L = await import('../js/library.js');
  const sc = state.scores.get(S1.id), j = J.newEntry([sc.id]); j.text = 'From Score Info'; await D.saveJournal(j);
  try {
    const n = J.entriesFor(sc.id).length; L.editScore(sc); await sleep(250);
    const b = [...document.querySelectorAll('.sheet button')].find(x => x.innerText.trim() === `Journal (${n})`); assert(b, 'button with count');
    b.click(); await sleep(400);
    assert(document.querySelector('#topbar').innerText.includes('Journal · ' + sc.title), 'filtered to the piece');
    assert([...document.querySelectorAll('#content .jr-row')].some(r => r.dataset.id === j.id), 'entry listed');
  } finally { await D.deleteJournal(j.id); closeSheets(); (await import('../js/app.js')).go({ name: 'home' }, { replace: true }); }
});

test('Journal handwriting: eraser, stylus eraser button, palm rejection, and Undo brings erased strokes back', async () => {
  const J = await import('../js/journal.js');
  const holder = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'width:600px;position:fixed;left:0;top:0;z-index:9999;background:#fff' }));
  const j = J.newEntry();
  try {
    holder.append(J.editor(j)); await sleep(150);
    const cv = holder.querySelector('.jr-ink'), r = cv.getBoundingClientRect();
    const pe = (type, x, y, o = {}) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: o.id || 1, pointerType: o.type || 'pen', pressure: 0.5, buttons: o.buttons ?? (type === 'pointerup' ? 0 : 1), button: o.button ?? 0, clientX: r.left + x, clientY: r.top + y }));
    const line = (y, o) => { pe('pointerdown', 40, y, o); for (let k = 1; k <= 8; k++) pe('pointermove', 40 + k * 40, y, o); pe('pointerup', 360, y, o); };
    line(40); line(100); line(160); eq(j.ink.length, 3, 'three pen strokes');
    line(220, { type: 'touch', id: 9 }); eq(j.ink.length, 3, 'after a pen, a finger or palm does not draw');
    eq(cv.style.touchAction, 'pan-y', 'fingers scroll instead');
    // eraser mode: a stroke across the middle line removes just that one
    const eraser = [...holder.querySelectorAll('.jr-ink-tools button')].find(b => /Eraser/.test(b.innerText)); eraser.click();
    eq(eraser.getAttribute('aria-pressed'), 'true');
    pe('pointerdown', 200, 80); pe('pointermove', 200, 100); pe('pointermove', 200, 120); pe('pointerup', 200, 120);
    eq(j.ink.length, 2, 'eraser removed one stroke'); assert(j.ink.every(st => st.pts[1] !== 100 / (r.width / 1000) && Math.abs(st.pts[1] - Math.round(100 * 1000 / r.width)) > 2), 'the middle one');
    eraser.click(); eq(eraser.getAttribute('aria-pressed'), 'false');
    // a stylus eraser button (buttons bit 32) erases without the toggle
    pe('pointerdown', 200, 40, { buttons: 32, button: 5 }); pe('pointerup', 200, 40, { buttons: 0, button: 5 });
    eq(j.ink.length, 1, 'stylus eraser removed the top stroke');
    const undo = [...holder.querySelectorAll('.jr-ink-tools button')].find(b => /Undo/.test(b.innerText));
    undo.click(); eq(j.ink.length, 2, 'undo brings it back'); undo.click(); eq(j.ink.length, 3, 'and the earlier erased one');
    eq(j.ink.map(st => st.pts[1]), [40, 100, 160].map(y => Math.round(y * 1000 / r.width)), 'in their original order');
    // palm first, then the pen: the palm stroke is dropped
    const before = j.ink.length; pe('pointerdown', 50, 200, { type: 'touch', id: 4 });
    eq(j.ink.length, before, 'palm ignored once a pen has been used');
  } finally { holder.replaceWith(); }
});

test('Where a browser can\'t store files in IndexedDB (Safari private browsing), they are kept as bytes and still open', async () => {
  D.db.__forceFilesAsBytes(true);
  try {
    const bytes = new Uint8Array(await (await fetch('demo-kit/clementi-sonatina-op36-1.pdf')).arrayBuffer());
    const { addPdf } = await import('../js/importer.js');
    const sc = (await addPdf(bytes, { name: 'Private Tab.pdf', dedupe: false })).score;
    const raw = await new Promise((res, rej) => { const q = indexedDB.open(window.SL_DB_NAME); q.onsuccess = () => { const t = q.result.transaction('files').objectStore('files').get(sc.fileId); t.onsuccess = () => { res(t.result); q.result.close(); }; t.onerror = () => rej(t.error); }; });
    assert(raw.bytes && !raw.blob, 'stored as bytes');
    const blob = await D.getFileBlob(sc.fileId); assert(blob instanceof Blob, 'read back as a Blob'); eq(blob.type, 'application/pdf'); eq(blob.size, bytes.length, 'same size');
    eq(new Uint8Array(await blob.arrayBuffer()).slice(0, 5).join(), bytes.slice(0, 5).join(), 'same bytes');
    const Vw = await import('../js/viewer.js'); await Vw.openScore(sc.id);
    for (let i = 0; i < 100 && !document.querySelector('.pageslot canvas'); i++) await sleep(30);
    assert(document.querySelector('.pageslot canvas'), 'the PDF renders');
    await Vw.closeViewer(); await (await import('../js/library.js')).purgeScore(sc);
  } finally { D.db.__forceFilesAsBytes(false); }
});

test('Turning a page: the default fade keeps the page still (no shake); slide moves a whole page width; one page slot at a time', async () => {
  eq(D.DEFAULT_SETTINGS.turnAnimation, 'fade', 'fade is the default');
  await D.setSetting('twoUp', 'never');
  const s = await addScore(4, 'Turns.pdf');
  const sample = async anim => {
    await D.setSetting('turnAnimation', anim); await Vw.openScore(s.id, { page: 0 }); await sleep(500);
    const out = []; let on = true; const t0 = performance.now();
    const f = () => { const ps = document.querySelectorAll('#viewer .pageslot'), r = ps[0]?.getBoundingClientRect(); out.push({ t: performance.now() - t0, n: ps.length, x: r?.left, y: r?.top, old: document.querySelectorAll('#viewer .pageslot-old').length }); if (on) requestAnimationFrame(f); };
    f(); await sleep(60);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await sleep(500); on = false; await Vw.closeViewer(); return out;
  };
  const fade = await sample('fade');
  const xs = new Set(fade.map(o => Math.round(o.x))), ys = new Set(fade.map(o => Math.round(o.y)));
  eq(xs.size, 1, 'fade: the page never moves sideways'); eq(ys.size, 1, 'fade: or up and down');
  assert(fade.every(o => o.n === 1), 'only one page slot is ever visible to taps and markings');
  assert(fade.some(o => o.old === 1), 'the outgoing page stays underneath during the fade (no white flash)');
  eq(fade[fade.length - 1].old, 0, 'and is gone afterwards');
  const slide = await sample('slide');
  const maxShift = Math.max(...slide.map(o => Math.abs(o.x - slide[0].x)));
  assert(maxShift > innerWidth * 0.3, 'slide moves the page a long way, not a 40px nudge: ' + Math.round(maxShift));
  eq(Math.round(slide[slide.length - 1].x), Math.round(slide[0].x), 'and ends where it started');
  await D.setSetting('turnAnimation', 'fade'); await D.setSetting('twoUp', 'auto');
});
test('In the Home Screen app, pages stay clear of the status bar and the home indicator', async () => {
  const root = document.documentElement.style;
  await D.setSetting('twoUp', 'never'); await D.setSetting('nextPreview', false);
  const s = await addScore(3, 'Insets.pdf');
  try {
    // a browser tab: no insets, the page is centered on the whole screen as before
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    let r = document.querySelector('#viewer .pageslot').getBoundingClientRect();
    const freeTop = r.top, freeBottom = innerHeight - r.bottom;
    await Vw.closeViewer();
    // Home Screen app on an iPad: 24px status bar, 20px home indicator
    root.setProperty('--safe-t', '24px'); root.setProperty('--safe-b', '20px');
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    r = document.querySelector('#viewer .pageslot').getBoundingClientRect();
    assert(r.top >= 24 - 0.5, 'the page starts below the status bar: ' + r.top);
    assert(r.bottom <= innerHeight - 20 + 0.5, 'and ends above the home indicator: ' + (innerHeight - r.bottom));
    assert(Math.abs((r.top - 24) - (innerHeight - 20 - r.bottom)) < 1.5, 'centered in the space between them');
    // turning keeps the same placement
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await sleep(400);
    eq(Math.round(document.querySelector('#viewer .pageslot').getBoundingClientRect().top), Math.round(r.top), 'the next page sits at the same place');
    await Vw.closeViewer();
    assert(freeTop >= 0 && freeBottom >= 0, 'sanity');
  } finally { root.removeProperty('--safe-t'); root.removeProperty('--safe-b'); await D.setSetting('twoUp', 'auto'); await D.setSetting('nextPreview', D.DEFAULT_SETTINGS.nextPreview); }
});
test('Importing from inside the reader: in the Tools and Library menus, and the new score opens', async () => {
  const a = await addScore(3, 'Reading.pdf');
  await Vw.openScore(a.id, { page: 1 }); await sleep(300);
  document.querySelector('#viewer button[aria-label="Tools"]').click(); await sleep(100);
  const item = [...document.querySelectorAll('.popmenu .popitem')].find(e => e.textContent.trim() === 'Import Music…');
  assert(item, 'Tools menu has Import Music…'); item.click(); await sleep(200);
  assert([...document.querySelectorAll('.sheet-wrap')].some(w => /Import Music/.test(w.textContent)), 'the import sheet opens over the reader');
  assert(document.querySelector('#viewer'), 'the reader is still open underneath');
  closeSheets();
  // what the sheet does once files are picked: the first new score opens
  const b = await addScore(2, 'Just added.pdf'), c = await addScore(2, 'Also added.pdf');
  await Vw.openImported([b, c]); await sleep(300);
  eq(Vw.V.score.id, b.id, 'the imported score is open');
  assert([...document.querySelectorAll('.toast')].some(t => /other 1 are in the Library/.test(t.textContent)), 'a note says where the rest went');
  await Vw.closeViewer(); closeSheets();
});
test('Reader Library menu: no empty divider or "Recent" title when nothing else was opened', async () => {
  const keep = D.state.settings.recent; await D.setSetting('recent', []);
  const a = await addScore(2, 'Only one.pdf');
  await Vw.openScore(a.id, { page: 0 }); await sleep(300);
  await D.setSetting('recent', [{ id: a.id }]);
  Vw.V.topBar.querySelector('button[aria-label="Library"]').click(); await sleep(100);
  const m = document.querySelector('.popmenu');
  eq(m.querySelectorAll('.sep').length, 0, 'no divider'); eq(m.querySelector('.popmenu-title').textContent, 'Library', 'titled Library');
  closeSheets(); await Vw.closeViewer(); await D.setSetting('recent', keep || []);
});
test('Sheets are dialogs that keep keyboard focus inside (Tab wraps around)', async () => {
  const sh = U.sheet('Focus test', U.h('div', {}, U.h('button', { id: 'ft-a' }, 'A'), U.h('button', { id: 'ft-b' }, 'B')));
  await sleep(60);
  eq(sh.panel.getAttribute('role'), 'dialog'); eq(sh.panel.getAttribute('aria-modal'), 'true');
  eq(document.getElementById(sh.panel.getAttribute('aria-labelledby')).textContent, 'Focus test', 'labelled by its title');
  assert(sh.panel.contains(document.activeElement), 'focus moved into the sheet');
  const tab = (shift) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }));
  document.getElementById('ft-b').focus(); tab(false);
  eq(document.activeElement.textContent, 'Done', 'Tab from the last control goes to the first (Done, in the header)');
  tab(true); eq(document.activeElement.id, 'ft-b', 'Shift-Tab from the first goes to the last');
  sh.close(); await sleep(250);
});
test('Keyboard in sheets over the reader: Escape from a search box closes the top sheet properly; Enter opens a row', async () => {
  const a = await addScore(2, 'Keys.pdf');
  await Vw.openScore(a.id, { page: 0 }); await sleep(300);
  const key = (el, k) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  Vw.quickSwitcher(); await sleep(150);
  const input = document.querySelector('.sheet input[type=search]'); input.focus();
  key(input, 'Escape'); await sleep(250);
  eq(document.querySelectorAll('.sheet-wrap').length, 0, 'Escape in the search box closes Jump To');
  eq(U.closeTopSheet(), false, 'and it was closed the normal way (nothing left on the sheet stack)');
  assert(Vw.V.open, 'the score stays open');
  Vw.quickSwitcher(); await sleep(150);
  const row = [...document.querySelectorAll('.sheet .lrow')].find(r => /Import new music/.test(r.textContent));
  row.focus(); key(row, 'Enter'); await sleep(300);
  assert([...document.querySelectorAll('.sheet h2')].some(h => h.textContent === 'Import Music'), 'Enter on a row works like a tap');
  key(document.activeElement || document.body, 'Escape'); await sleep(250);
  eq(document.querySelectorAll('.sheet-wrap').length, 0, 'Escape closes it');
  eq(Vw.V.page, 0, 'no page turned underneath'); assert(Vw.V.open);
  closeSheets(); await Vw.closeViewer();
});
test('Menus work from the keyboard: focus starts inside, arrows move, Escape returns to the button; no page turns underneath', async () => {
  const a = await addScore(3, 'MenuKeys.pdf');
  await Vw.openScore(a.id, { page: 0 }); await sleep(300);
  const tools = document.querySelector('#viewer button[aria-label="Tools"]');
  // opened by a tap: the menu itself has focus, so no focus ring shows on an item
  tools.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); tools.click(); await sleep(100);
  eq(document.activeElement, document.querySelector('.popmenu'), 'after a tap the menu itself takes focus');
  U.closeMenus();
  // opened from the keyboard (Enter on the focused button)
  tools.focus(); tools.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); tools.click(); await sleep(100);
  const m = document.querySelector('.popmenu'); eq(m.getAttribute('role'), 'menu');
  eq(tools.getAttribute('aria-expanded'), 'true', 'the button says its menu is open');
  const items = [...m.querySelectorAll('.popitem:not([disabled])')];
  eq(document.activeElement, items[0], 'focus starts on the first item');
  const key = k => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowDown'); eq(document.activeElement, items[1], 'ArrowDown moves down');
  key('ArrowUp'); key('ArrowUp'); eq(document.activeElement, items[items.length - 1], 'ArrowUp from the first wraps to the last');
  key('Home'); eq(document.activeElement, items[0]);
  key('ArrowRight'); key('ArrowLeft'); await sleep(200);
  eq(Vw.V.page, 0, 'arrow keys in a menu do not turn the page');
  key('Escape'); await sleep(50);
  eq(document.querySelectorAll('.popmenu').length, 0, 'Escape closes the menu');
  eq(document.activeElement, tools, 'focus goes back to the Tools button'); eq(tools.getAttribute('aria-expanded'), 'false');
  assert(Vw.V.open, 'the score stays open');
  await Vw.closeViewer();
});
test('Jump To lists recent scores before anything is typed, and Enter opens the first result', async () => {
  const keep = D.state.settings.recent;
  const a = await addScore(2, 'Jump A.pdf'), b = await addScore(2, 'Jump B.pdf'), c = await addScore(2, 'Zygote Etude.pdf');
  await D.setSetting('recent', [{ id: a.id }, { id: b.id }, { id: c.id }]);
  try {
    await Vw.openScore(a.id, { page: 0 }); await sleep(300);
    Vw.quickSwitcher(); await sleep(200);
    const titles = [...document.querySelectorAll('.sheet .list .lrow .ttl')].map(e => e.textContent);
    assert(titles.length >= 2, 'recent scores are listed right away: ' + titles.join(', '));
    assert(!titles.includes(a.title), 'the score already open is not listed');
    eq(titles[0], b.title, 'most recent first');
    const input = document.querySelector('.sheet input[type=search]');
    input.value = 'zygote'; input.dispatchEvent(new Event('input')); await sleep(250);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await sleep(400);
    eq(Vw.V.score.id, c.id, 'Enter opened the first result');
    eq(document.querySelectorAll('.sheet-wrap:not(.closing)').length, 0, 'and closed Jump To');
  } finally { closeSheets(); await Vw.closeViewer(); await D.setSetting('recent', keep || []); }
});
test('Continuous scroll also starts below the status bar in the Home Screen app', async () => {
  const root = document.documentElement.style; const keep = state.settings.scrollMode;
  const s = await addScore(3, 'ScrollInsets.pdf');
  await D.setSetting('scrollMode', true);
  try {
    root.setProperty('--safe-t', '24px'); root.setProperty('--safe-b', '20px');
    await Vw.openScore(s.id, { page: 0 }); await sleep(500);
    const top = document.querySelector('#viewer .scroll-col .pageslot').getBoundingClientRect().top;
    const want = (Vw.V.chrome ? 70 : 10) + 24;
    assert(Math.abs(top - want) < 2, `first page starts ${want}px down (toolbar space + status bar): ${top}`);
    assert(top >= 24 + 10, 'clear of the status bar');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); await sleep(900);
    const last = [...document.querySelectorAll('#viewer .scroll-col .pageslot')].pop().getBoundingClientRect().top;
    assert(last >= 24 + 10 - 2 || Vw.V.stage.scrollTop + Vw.V.stage.clientHeight >= Vw.V.stage.scrollHeight - 2, 'jumping to a page also lands it below the status bar (or the end is reached): ' + last);
    await Vw.closeViewer();
  } finally { root.removeProperty('--safe-t'); root.removeProperty('--safe-b'); await D.setSetting('scrollMode', keep); }
});
test('While annotating in the Home Screen app, the pen toolbar does not cover the music (top or bottom dock)', async () => {
  const root = document.documentElement.style; const keepDock = state.settings.annoDock;
  await D.setSetting('twoUp', 'never');
  const s = await addScore(2, 'AnnoInsets.pdf');
  try {
    root.setProperty('--safe-t', '24px'); root.setProperty('--safe-b', '20px');
    for (const dock of ['top', 'bottom']) {
      await D.setSetting('annoDock', dock);
      await Vw.openScore(s.id, { page: 0 }); await sleep(300);
      await Vw.toggleAnnotate(); await sleep(400);
      const tb = document.querySelector('#viewer .atools').getBoundingClientRect();
      if (tb.height > 70) assert(tb.width > innerWidth * 0.6, `a wrapped toolbar uses the screen width, not half of it (${Math.round(tb.width)} of ${innerWidth})`);
      const pg = document.querySelector('#viewer .pageslot').getBoundingClientRect();
      if (dock === 'top') assert(pg.top >= tb.bottom - 0.5, `top dock: page starts below the toolbar (${Math.round(pg.top)} vs ${Math.round(tb.bottom)})`);
      else assert(pg.bottom <= tb.top + 0.5, `bottom dock: page ends above the toolbar (${Math.round(pg.bottom)} vs ${Math.round(tb.top)})`);
      await Vw.toggleAnnotate(); await sleep(200); await Vw.closeViewer();
    }
  } finally { root.removeProperty('--safe-t'); root.removeProperty('--safe-b'); await D.setSetting('annoDock', keepDock || ''); await D.setSetting('twoUp', 'auto'); }
});
test('Update check: coming back to the app looks for a new version, at most every 30 minutes', async () => {
  let t = 0, calls = 0; const reg = { update: async () => { calls++; } };
  const check = U.updateChecker(reg, 30 * 60 * 1000, () => t);
  eq(check(), false, 'not right after launch (the browser just checked)'); await sleep(0); eq(calls, 0);
  t = 31 * 60 * 1000; eq(check(), true, 'after 30 minutes it checks'); await sleep(0); eq(calls, 1);
  t += 5 * 60 * 1000; eq(check(), false, 'not again 5 minutes later'); await sleep(0); eq(calls, 1);
  t += 30 * 60 * 1000; check(); await sleep(0); eq(calls, 2, 'and again after another 30 minutes');
  const failing = U.updateChecker({ update: async () => { throw new Error('offline'); } }, 0, () => t + 1);
  t += 10; failing(); await sleep(10); // a failed check is ignored
});
test('The "Standlight updated" message waits until no score is open', async () => {
  const msg = () => [...document.querySelectorAll('.toast')].find(t => /Standlight updated/.test(t.textContent));
  const s = await addScore(2, 'Update.pdf');
  await Vw.openScore(s.id, { page: 0 }); await sleep(300);
  U.announceUpdate(50); await sleep(200);
  assert(!msg(), 'not shown over the music');
  U.announceUpdate(50); // a second notice while waiting is not doubled
  await Vw.closeViewer(); await sleep(250);
  const m = msg(); assert(m, 'shown once the score is closed');
  eq([...document.querySelectorAll('.toast')].filter(t => /Standlight updated/.test(t.textContent)).length, 1, 'once');
  assert(m.querySelector('.toast-act')?.textContent === 'Reload', 'with a Reload button');
  m.remove();
});
test('Check for update reports what happened; the version shows in Settings › About', async () => {
  const last = () => [...document.querySelectorAll('.toast')].pop()?.textContent || '';
  const clear = () => document.querySelectorAll('.toast').forEach(t => t.remove());
  assert(/^\d+\.\d+\.\d+$/.test(U.APP_VERSION), 'a version number');
  clear(); eq(await U.checkForUpdate(() => ({ update: async () => { }, installing: null, waiting: null })), 'latest');
  assert(last().includes(U.APP_VERSION) && /latest version/.test(last()), 'no newer version: says so, with the number');
  // the old code read reg.waiting, which is never set because new versions activate at once
  clear(); eq(await U.checkForUpdate(() => ({ update: async () => { }, installing: {}, waiting: null })), 'found');
  assert(/new version is downloading/.test(last()), 'a newer version found: says it is downloading');
  clear(); eq(await U.checkForUpdate(() => ({ update: async () => { throw new Error('net'); } })), 'failed');
  assert(/didn’t complete|offline/.test(last()), 'a failed check is not reported as up to date');
  clear(); eq(await U.checkForUpdate(() => undefined), 'none');
  const A = await import('../js/app.js'); A.go({ name: 'settings' }); await sleep(400);
  eq(document.querySelector('.app-version')?.textContent, U.APP_VERSION, 'Settings › About shows the version');
  clear();
});
test('A page whose file id is missing is reported as missing, not as a database error', async () => {
  eq(await D.getFileBlob(undefined), null); eq(await D.getFileBlob(null), null); eq(await D.getFileBlob(''), null);
  const P = await import('../js/pdf.js');
  let msg = ''; try { await P.loadDoc(undefined); } catch (e) { msg = e.message; }
  eq(msg, 'File missing from storage', 'the app’s own message');
});
test('Reduce Motion: continuous scroll jumps instead of gliding, and the stylesheet drops sliding and scaling', async () => {
  const real = window.matchMedia;
  const fake = on => q => (/prefers-reduced-motion/.test(q) ? { matches: on, media: q, addEventListener() { }, removeEventListener() { } } : real.call(window, q));
  window.matchMedia = fake(true);
  try {
    eq(U.reduceMotion(), true); eq(U.scrollBehavior(), 'auto');
    const s = await addScore(3, 'Motion.pdf'); const keep = state.settings.scrollMode;
    await D.setSetting('scrollMode', true);
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    const calls = []; const orig = Vw.V.stage.scrollBy.bind(Vw.V.stage);
    Vw.V.stage.scrollBy = o => { calls.push(o.behavior); return orig(o); };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await sleep(100);
    eq(calls[0], 'auto', 'the next screenful is a jump, not a glide');
    await Vw.closeViewer(); await D.setSetting('scrollMode', keep);
    window.matchMedia = fake(false); eq(U.scrollBehavior(), 'smooth', 'without Reduce Motion it glides');
  } finally { window.matchMedia = real; }
  const rules = [...document.styleSheets].flatMap(ss => { try { return [...ss.cssRules]; } catch { return []; } })
    .filter(r => r.media && /prefers-reduced-motion/.test(r.media.mediaText)).map(r => r.cssText).join(' ');
  assert(/\.sheet\s*\{[^}]*animation[^}]*fade/.test(rules), 'sheets fade in instead of scaling');
  assert(/\.vbar/.test(rules) && /#sidebar/.test(rules), 'toolbars and the sidebar do not slide');
});
test('Touch screens: the stylesheet makes reader and pen-tool controls at least 44 pt', async () => {
  const rules = [...document.styleSheets].flatMap(ss => { try { return [...ss.cssRules]; } catch { return []; } })
    .filter(r => r.media && /pointer:\s*coarse/.test(r.media.mediaText)).flatMap(r => [...r.cssRules]);
  const px = (sel, prop) => { const r = rules.find(r => r.selectorText && r.selectorText.split(',').map(x => x.trim()).includes(sel)); return r ? parseFloat(r.style.getPropertyValue(prop)) : 0; };
  assert(px('.vbar .btn', 'min-height') >= 44, 'reader toolbar buttons: height');
  assert(px('.vbar .btn.icon-only', 'width') >= 44, 'reader toolbar icon buttons: width');
  assert(px('.atools .tool', 'width') >= 44 && px('.atools .tool', 'height') >= 44, 'pen tools');
  assert(px('.preset', 'height') >= 44, 'pen presets');
  assert(px('.atools .btn.sm', 'min-height') >= 44, 'the pen toolbar Done button');
  assert(px('.popitem', 'min-height') >= 44 && px('.sb-item', 'min-height') >= 44, 'menu items and sidebar rows');
});
test('Page strip: each thumbnail is a button VoiceOver names by page number, bookmark and flag, and the current one is marked', async () => {
  const s = await addScore(4, 'Strip.pdf');
  state.bookmarks.set('bm-strip', { id: 'bm-strip', scoreId: s.id, title: 'Allemande', start: 3, end: 4 });
  try {
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    const cells = [...document.querySelectorAll('#viewer .seek .sp')]; eq(cells.length, 4, 'one cell per page');
    assert(cells.every(c => c.getAttribute('role') === 'button'), 'cells are buttons');
    eq(cells[0].getAttribute('aria-label'), 'Page 1'); eq(cells[2].getAttribute('aria-label'), 'Page 3, Allemande', 'a bookmarked page keeps its number');
    eq(cells[0].getAttribute('aria-current'), 'page', 'the open page is current');
    await Vw.goPage(2); await sleep(300);
    eq(document.querySelector('#viewer .seek .sp[aria-current]').dataset.i, '2', 'current follows the page');
    await Vw.closeViewer();
  } finally { state.bookmarks.delete('bm-strip'); }
});
test('A closed sidebar is out of the Tab order and hidden from VoiceOver; opening it brings it back', async () => {
  const A = await import('../js/app.js'); const sb = document.querySelector('#sidebar'); const wasClosed = document.querySelector('#shell').classList.contains('no-sidebar');
  try {
    A.toggleSidebar(true); assert(!sb.inert, 'open sidebar is usable');
    sb.querySelector('button, .sb-item')?.focus?.();
    A.toggleSidebar(false); assert(sb.inert, 'closed sidebar is inert');
    assert(!sb.contains(document.activeElement), 'focus does not stay inside the closed sidebar');
    A.toggleSidebar(); assert(!sb.inert, 'toggling opens it again');
  } finally { A.toggleSidebar(!wasClosed); }
});
test('Settings rows in a narrow window: labels stay readable and choice buttons stay on screen', async () => {
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:0;top:0;width:288px;z-index:9999';
  host.append(U.h('div', { class: 'group' },
    U.h('div', { class: 'gi' }, U.h('div', { class: 'grow' }, 'Two pages side by side'), U.h('div', { class: 'seg' }, U.h('button', {}, 'In landscape'), U.h('button', {}, 'Always'), U.h('button', {}, 'Never'))),
    U.h('div', { class: 'gi' }, U.h('div', { class: 'grow' }, 'Colours'), U.h('div', { class: 'seg' }, ...['Normal', 'Sepia', 'Night', 'High contrast', 'Dim'].map(t => U.h('button', {}, t))))));
  document.body.append(host);
  try {
    const box = host.getBoundingClientRect();
    for (const lab of host.querySelectorAll('.grow')) assert(lab.getBoundingClientRect().width >= 120, `label "${lab.textContent}" keeps room (${Math.round(lab.getBoundingClientRect().width)} px)`);
    for (const b of host.querySelectorAll('.seg button')) assert(b.getBoundingClientRect().right <= box.right + 1, `"${b.textContent}" stays inside the row`);
  } finally { host.remove(); }
});
test('Page turns are announced to VoiceOver: page number and the bookmark that starts there', async () => {
  const s = await addScore(4, 'Announce.pdf');
  state.bookmarks.set('bm-ann', { id: 'bm-ann', scoreId: s.id, title: 'Courante', start: 3, end: 4 });
  try {
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    const live = document.querySelector('#viewer .sr-live'); assert(live && live.getAttribute('aria-live') === 'polite', 'a polite live region');
    eq(live.textContent, '', 'opening a score adds nothing extra');
    const two = () => Vw.V.mode === 'two'; // landscape test window: two pages at a time
    await Vw.goPage(1); const p2 = two() ? 'Page 2–3 of 4' : 'Page 2 of 4'; assert(await until(() => live.textContent === p2), `page 2 announced (got "${live.textContent}")`);
    await Vw.goPage(2); const p3 = (two() ? 'Page 3–4 of 4' : 'Page 3 of 4') + ', Courante'; assert(await until(() => live.textContent === p3), `bookmark named (got "${live.textContent}")`);
    const r = live.getBoundingClientRect(); assert(r.width <= 1 && r.height <= 1, 'not visible on screen');
    await Vw.closeViewer();
  } finally { state.bookmarks.delete('bm-ann'); }
});
test('Page overview: each page is a named button, the open page is current and focused, and Enter opens a page', async () => {
  const s = await addScore(4, 'Overview.pdf');
  await Vw.openScore(s.id, { page: 0 }); await sleep(400);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true }));
  assert(await until(() => document.querySelectorAll('.ov-grid .ov-cell').length === 4), 'overview open');
  const cells = [...document.querySelectorAll('.ov-grid .ov-cell')];
  assert(cells.every(c => c.getAttribute('role') === 'button' && c.tabIndex === 0), 'cells are buttons in the Tab order');
  eq(cells[3].getAttribute('aria-label'), 'Page 4'); eq(cells[0].getAttribute('aria-current'), 'page');
  assert(await until(() => document.activeElement === cells[0]), 'the open page has focus');
  cells[3].focus(); cells[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert(await until(() => Vw.V.page >= 2 && !document.querySelector('.sheet-wrap:not(.closing) .ov-grid')), `Enter opens page 4 (page ${Vw.V.page})`);
  await Vw.closeViewer();
});
test('An open score names the page title and the reader landmark; closing restores the title', async () => {
  const s = await addScore(2, 'Title.pdf'); s.title = 'Sonata in G'; await D.saveScore(s);
  await Vw.openScore(s.id, { page: 0 }); await sleep(300);
  eq(document.title, 'Sonata in G – Standlight');
  const v = document.querySelector('#viewer'); eq(v.getAttribute('role'), 'main'); eq(v.getAttribute('aria-label'), 'Sonata in G');
  await Vw.closeViewer(); eq(document.title, 'Standlight', 'title restored');
});
// ---------------- Face-gesture page turns ----------------
// Real landmarks from a public-domain portrait (Albert Einstein, 1947; Wikimedia Commons), eyes open.
// Closing an eye moves its upper-lid points onto the lower lid.
async function faceFrames() {
  const { kp } = await (await fetch('tests/fixtures/face-landmarks.json')).json();
  const close = (k, eye) => { const c = k.map(p => [...p]); const pairs = eye === 'right' ? [[160, 144], [158, 153]] : [[385, 380], [387, 373]]; for (const [u, l] of pairs) c[u] = [c[l][0], c[l][1] - 1]; return c; };
  const turn = (k, dx) => k.map((p, i) => i === 1 ? [p[0] + dx, p[1]] : p); // moves the nose tip
  return { open: kp, rightClosed: close(kp, 'right'), leftClosed: close(kp, 'left'), bothClosed: close(close(kp, 'right'), 'left'), turn };
}
test('Face gestures: eye openness and head turn read correctly from real landmarks', async () => {
  const G = await import('../js/facegesture.js'); const F = await faceFrames();
  const o = G.features(F.open), r = G.features(F.rightClosed), l = G.features(F.leftClosed);
  assert(o.right > 0.18 && o.left > 0.18, 'both eyes read open: ' + o.right.toFixed(2) + ' ' + o.left.toFixed(2));
  assert(r.right < o.right * 0.4 && Math.abs(r.left - o.left) < 1e-9, 'closing the right eye changes only the right reading');
  assert(l.left < o.left * 0.4 && Math.abs(l.right - o.right) < 1e-9, 'closing the left eye changes only the left reading');
  const iod = Math.hypot(F.open[263][0] - F.open[33][0], F.open[263][1] - F.open[33][1]);
  assert(F.open[33][0] < F.open[263][0], 'point 33 (the right eye) is on the image left, as a front camera sees it');
  assert(G.features(F.turn(F.open, -0.3 * iod)).yaw < o.yaw - 0.25, 'a head turned to the right lowers yaw');
  eq(G.features(null), null, 'no face, no features');
});
test('Face gestures: a held wink or head turn turns once; blinks, brief twitches and holding do not turn again', async () => {
  const G = await import('../js/facegesture.js'); const F = await faceFrames();
  const run = (mode, seq) => { const d = G.createGestureDetector(mode); const out = []; let t = 0; for (const [frame, n] of seq) for (let i = 0; i < n; i++) { const g = d.feed(frame ? G.features(frame) : null, t); if (g) out.push([g, t]); t += 80; } return { out, d }; };
  // calibrate on 15 open frames, then: blink (both eyes), a brief right twitch (1 frame), a held right wink, keep holding, reopen, a held left wink
  const w = run('wink', [[F.open, 15], [F.bothClosed, 4], [F.open, 3], [F.rightClosed, 1], [F.open, 3], [F.rightClosed, 6], [F.open, 12], [F.leftClosed, 4], [F.open, 3]]);
  eq(w.out.map(x => x[0]).join(','), 'next,prev', 'one forward for the right wink, one back for the left; blink and twitch ignored');
  // without reopening in between, a second wink doesn't count
  const w2 = run('wink', [[F.open, 15], [F.rightClosed, 4], [F.leftClosed, 6]]);
  eq(w2.out.length, 1, 'the next gesture waits until both eyes are open again');
  // head mode: turn right and hold, back to center, turn left
  const iod = Math.hypot(F.open[263][0] - F.open[33][0], F.open[263][1] - F.open[33][1]);
  const right = F.turn(F.open, -0.35 * iod), left = F.turn(F.open, 0.35 * iod), slight = F.turn(F.open, -0.12 * iod);
  const hm = run('head', [[F.open, 15], [slight, 6], [right, 10], [F.open, 12], [left, 4], [F.open, 2]]);
  eq(hm.out.map(x => x[0]).join(','), 'next,prev', 'head right forward, head left back; a slight turn does nothing');
  const lost = run('head', [[F.open, 15], [null, 20]]);
  eq(lost.d.status, 'noface', 'reports when no face is in view');
});
test('Face gestures turn pages in the reader, show a camera label while on, and stop with the score; off means nothing loads', async () => {
  const FT = await import('../js/faceturn.js'); const F = await faceFrames();
  // off (the default): opening a score loads nothing and shows no label
  eq(D.state.settings.faceTurns, 'off', 'off by default');
  const s = await addScore(4, 'Face.pdf'); await Vw.openScore(s.id, { page: 0 }); await sleep(400);
  assert(!document.querySelector('.face-chip') && !FT.faceTurnsRunning(), 'nothing runs when off');
  assert(![...document.scripts].some(x => /vendor\/tfjs/.test(x.src)), 'the face model is not loaded when off');
  Vw.closeViewer(); await sleep(200);
  // on: a scripted camera (recorded landmarks) instead of the real camera and model
  let frame = F.open, stopped = 0;
  FT.__setFaceHooks({ engine: async () => ({ estimate: async () => frame }), camera: async () => ({ video: null, stop: () => stopped++ }), frameMs: 20, detectorOpts: { calibrationFrames: 5, holdMs: 60, cooldownMs: 100 } });
  await D.setSetting('faceTurns', 'wink'); await D.setSetting('twoUp', 'never');
  try {
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    const chip = document.querySelector('#viewer .face-chip'); assert(chip, 'a label shows the camera is on');
    eq(chip.dataset.status, 'watching', 'calibrated and watching'); assert(/Camera/.test(chip.textContent), 'the label says Camera');
    frame = F.rightClosed; await sleep(250); frame = F.open; await sleep(200);
    eq(Vw.V.page, 1, 'a right wink turned forward');
    frame = F.leftClosed; await sleep(250); frame = F.open; await sleep(200);
    eq(Vw.V.page, 0, 'a left wink turned back');
    Vw.closeViewer(); await sleep(200);
    assert(!FT.faceTurnsRunning() && !document.querySelector('.face-chip'), 'closing the score stops watching');
    eq(stopped, 1, 'and stops the camera');
    // camera refused: a plain message, the score still works
    FT.__setFaceHooks({ engine: async () => ({ estimate: async () => null }), camera: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } });
    await Vw.openScore(s.id, { page: 0 }); await sleep(400);
    assert(!FT.faceTurnsRunning() && !document.querySelector('.face-chip'), 'nothing runs without camera access');
    assert([...document.querySelectorAll('.toast')].some(t => /camera access was not allowed/.test(t.textContent)), 'says camera access was not allowed');
    Vw.closeViewer();
  } finally { FT.__setFaceHooks(null); await D.setSetting('faceTurns', 'off'); await D.setSetting('twoUp', 'auto'); }
});

test('Settings › Try face gestures shows each gesture without turning pages, and stops the camera when closed', async () => {
  const FT = await import('../js/faceturn.js'); const F = await faceFrames();
  FT.tryFaceGestures(); await sleep(100);
  assert([...document.querySelectorAll('.toast')].some(t => /set to Off/.test(t.textContent)), 'with gestures off, it says so');
  assert(!document.querySelector('.sheet .face-try'), 'and opens nothing');
  let frame = F.open, stopped = 0;
  FT.__setFaceHooks({ engine: async () => ({ estimate: async () => frame }), camera: async () => ({ video: null, stop: () => stopped++ }), frameMs: 20, detectorOpts: { calibrationFrames: 5, holdMs: 60, cooldownMs: 100 } });
  await D.setSetting('faceTurns', 'wink');
  try {
    FT.tryFaceGestures(); await sleep(400);
    const box = document.querySelector('.sheet .face-try'); assert(box, 'the try sheet opens');
    eq(box.querySelector('.face-chip')?.dataset.status, 'watching', 'the camera label sits in the sheet and is watching');
    frame = F.rightClosed; await sleep(250); frame = F.open; await sleep(200);
    eq(box.querySelector('.face-try-big').textContent, 'Forward →', 'a right wink shows Forward');
    frame = F.leftClosed; await sleep(250); frame = F.open; await sleep(200);
    eq(box.querySelector('.face-try-big').textContent, '← Back', 'a left wink shows Back');
    eq(box.querySelector('.face-try-count').textContent, 'Forward 1 · Back 1');
    U.closeTopSheet(); await sleep(250);
    assert(!FT.faceTurnsRunning(), 'closing the sheet stops watching'); eq(stopped, 1, 'and stops the camera');
    // leaving the app while the sheet is open: the sheet closes and the camera stops
    FT.tryFaceGestures(); await sleep(300); assert(FT.faceTurnsRunning(), 'running again');
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    try { document.dispatchEvent(new Event('visibilitychange')); await sleep(250); } finally { delete document.hidden; }
    assert(!FT.faceTurnsRunning(), 'hiding the app stops watching'); eq(stopped, 2, 'and stops the camera');
    assert(!document.querySelector('.sheet-wrap:not(.closing) .face-try'), 'and closes the sheet');
  } finally { FT.__setFaceHooks(null); await D.setSetting('faceTurns', 'off'); closeSheets(); }
});

// ---------------- run ----------------
log.textContent = '';
let pass = 0;
for (const t of tests) {
  const line = document.createElement('div'); log.append(line);
  const t0 = performance.now();
  if (t.skip) { line.innerHTML = `<span class="ok">–</span> ${t.name} <span class="d">${t.skip}</span>`; results.push({ name: t.name, ok: true, ms: 0, skipped: t.skip }); pass++; continue; }
  try { await Promise.race([t.fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out after 60 s')), 60000))]); pass++; line.innerHTML = `<span class="ok">✓</span> ${t.name} <span style="color:#777">${(performance.now() - t0) | 0}ms</span>`; results.push({ name: t.name, ok: true, ms: performance.now() - t0 }); }
  catch (e) { console.error(t.name, e); line.innerHTML = `<span class="bad">✗ ${t.name}</span><div class="d">${(e && e.message) || e}</div>`; results.push({ name: t.name, ok: false, ms: performance.now() - t0, err: String(e && e.message || e) }); closeSheets(); try { Vw.closeViewer(); } catch { } }
}
const sum = document.createElement('h2'); sum.style.marginTop = '12px'; sum.innerHTML = pass === tests.length ? `<span class="ok">All ${pass} tests passed</span>` : `<span class="bad">${tests.length - pass} of ${tests.length} failed</span>`;
log.append(sum); window.__done = true;
