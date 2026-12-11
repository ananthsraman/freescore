# Third-party notices

Standlight includes these unmodified, minified third-party libraries in `app/vendor/`:

| Library | Version | License | Used for |
|---|---|---|---|
| [PDF.js](https://github.com/mozilla/pdf.js) (`pdf.min.mjs`, `pdf.worker.min.mjs`) | 4.10.38 | Apache-2.0 | Rendering PDF pages |
| [pdf-lib](https://github.com/Hopding/pdf-lib) (`pdf-lib.min.js`) | see project | MIT | Building and exporting PDFs |
| [fflate](https://github.com/101arrowz/fflate) (`fflate.min.js`) | see project | MIT | Zip backups, `.mxl` files, folder imports |
| [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) (`osmd.min.js`) | see file | BSD-3-Clause | Engraving MusicXML (license text: `app/vendor/osmd.LICENSE.txt`) |
| [TensorFlow.js](https://github.com/tensorflow/tfjs) (`vendor/tfjs/tf-core.min.js`, `tf-backend-webgl.min.js`, `tf-converter.min.js`) | 4.22.0 | Apache-2.0 | Running the face model on the device (face gestures, opt-in; loaded only when turned on) |
| [TensorFlow.js models](https://github.com/tensorflow/tfjs-models): face-detection, face-landmarks-detection (`vendor/tfjs/face-detection.min.js`, `face-landmarks-detection.min.js`) | 1.0.3, 1.0.6 | Apache-2.0 | Finding the face and its landmarks |
| [MediaPipe](https://github.com/google-ai-edge/mediapipe) Face Detection (short range) and Face Mesh models, TensorFlow.js format (`models/face/`) | TF Hub version 1 | Apache-2.0 (license text in `models/face/LICENSE`) | The face model's weights |

Each library's copyright notice is kept in its file header. Their licenses apply to those files. The rest of the
repository is under the MIT License in [LICENSE](LICENSE).

## Demo music

All music in the demo library, the Demo Tour, the screenshots and the demo video is real, public-domain repertoire.
None of it was composed or generated for this project. Every score comes from the [Mutopia Project](https://www.mutopiaproject.org),
whose typesetters placed these editions in the public domain. The Mutopia footer and reference number are kept on each PDF.

| File in `app/demo-kit/` | Work | Edition (Mutopia ID) | License |
|---|---|---|---|
| `arban-first-studies.pdf` | J.-B. Arban, *Method for the Cornet: First Studies* | Fischer, 1893; typeset by Michael Firbank ([Mutopia-2013/06/16-1842](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1842)) | Public Domain |
| `brandenburg-2-score.pdf`, `brandenburg-2-trumpet.pdf` | J. S. Bach, *Brandenburg Concerto No. 2*, BWV 1047: full score and trumpet part | Bach-Gesellschaft (Rust, 1871); typeset by Andy Vaught (Mutopia-2009/06/13-1680) | Public Domain |
| `bach-cello-suite-1.pdf` | J. S. Bach, *Cello Suite No. 1*, BWV 1007 | Schirmer, 1916; typeset by Andreas Scherer ([Mutopia-2018/01/19-517](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=517)) | Public Domain |
| `bach-prelude-c-bwv846.pdf` | J. S. Bach, *Prelude in C major*, BWV 846 (*Well-Tempered Clavier* I) | [Mutopia piece 5](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5) | Public Domain |
| `clementi-sonatina-op36-1.pdf` | Muzio Clementi, *Sonatina in C*, Op. 36 No. 1 (pages 3–5 of the edition; cover and adverts removed) | Scan of a G. Schirmer printing, New York, plate 10420 (first issued 1893), from the Sibley Music Library, Eastman School of Music, via [IMSLP #73600](https://imslp.org/wiki/Special:ImagefromIndex/73600), marked Public Domain there | Public Domain |
| `arban-first-studies-fischer-1893.pdf` | J.-B. Arban, *Method for the Cornet: First Studies*, Nos. 1–14 (pages 11–13 of the edition; the later title page, preface and diagram are not included) | Scan of Carl Fischer's edition, New York, plate 3654-290 on every page, the first page marked "Copyright 1893 by Carl Fischer, New York"; scanned by archive.org, via [IMSLP #372829](https://imslp.org/wiki/Special:ImagefromIndex/372829), marked Public Domain there | Public Domain |
| `tallis-o-nata-lux.pdf` | Thomas Tallis, *O nata lux de lumine* (SATB) | *Cantiones sacrae*, 1575 ([Mutopia-2007/04/03-949](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=949)) | Public Domain |
| `minuet-in-g-concert.musicxml` | *Minuet in G*, BWV Anh. 114 (attributed to Christian Petzold; long credited to J. S. Bach): melody line | Encoded for Standlight from the LilyPond source of Bach-Gesellschaft-based [Mutopia-2017/01/19-75](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=75), typeset by Allen Garvin. The bass line and nothing else was left out; no notes were added or changed. | Public Domain |

### Demo video soundtrack

The demo video plays a real recording, faded in and out under the picture. It was not generated or synthesized.

| File in `scripts/media/` | Recording | Source | License |
|---|---|---|---|
| `bwv846-ishizaka.ogg` | J. S. Bach, *Prelude No. 1 in C major*, BWV 846 (*Well-Tempered Clavier* I), performed by Kimiko Ishizaka on piano, from the *Open Well-Tempered Clavier* (welltemperedclavier.org) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Kimiko_Ishizaka_-_Bach_-_Well-Tempered_Clavier,_Book_1_-_01_Prelude_No._1_in_C_major,_BWV_846.ogg) (SHA-1 `520967d5e00d780e1e9ff6344dbbf0bf414530c1`) | CC0 |

Tests only use tiny label-only PDFs, which contain no music, and the public-domain Minuet above.
`scripts/check_demo_kit.py` fails CI if a file in `app/demo-kit/` or `scripts/media/` isn't listed in these tables.
