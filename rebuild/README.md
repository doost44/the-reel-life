# The Reel Life: A3 rebuild (grey boxes)

The function first, the look last. Everything here is grey on purpose.

The visit runs in three acts: **Engage** (scroll reels), **Result** (the machine names your caste and its claim about you), **Proof** (a test of that claim), then the **wipe**, where a QR code hands you your profile and the exhibit forgets you.

## Run it

- `exhibit.html?sim` in a browser served from this folder (any static server) runs a whole visit with the wall inline and a sim panel standing in for the cameras, the phone, the face tracker and the arcade buttons.
- `exhibit.html` on the visitor's screen and `wall.html` on the second monitor or projector, in the same browser (or the Electron app): the wall follows the visit over a BroadcastChannel.
- `profile.html` is the take-home page the QR code opens. It reads the profile from the link itself (after the `#`), so there is no server and nothing is stored. It goes on GitHub Pages; the address is `profileBase` in `js/config.js`.
- `node tools/bundle.mjs --sim > dist/preview.html` builds one file you can open without a server, and copies `profile.html` beside it.
- `npm test` runs the caste, visit and puzzle tests (Node 22+, no installs).

Keys: **L** is LIKE, **S** is STOP, **space** swipes the sim phone, **left/right arrows** stand in for a head turn in the Alpha test.

## How it fits together

Everything talks through one event bus (`js/bus.js`), so any real input can be swapped for a simulated one.

| File | What it does |
|---|---|
| `js/castes.js` | Pure sorter: reels in, caste out, with the reason. Thresholds in `RULES`. `demote()` moves a failed caste down one (Alpha and Epsilon fall to Invalid). |
| `js/stages.js` | The stages, their lines and holds, the machine's claim per caste and each test's instruction. |
| `js/visit.js` | The visit state machine. Draws nothing, keeps nothing after the wipe. |
| `js/tests.js` | The five caste tests. Alpha: puzzles the machine writes and marks. Beta: a CAPTCHA of your own face. Gamma: expressions on cue. Delta: one reel now or two later. Epsilon: hold still and be averaged. |
| `js/screen.js` | The mirror: face pane and tracker box, blend, running guess, test slot, proof, take-home QR. |
| `js/wall.js` | The wall: 48 faces in caste columns. Your tile drops in at the verdict, moves at the proof, leaves at the wipe. |
| `js/qr.js` | Packs the profile into the link and draws the QR (`js/vendor/qrcode.js`, qrcode-generator 1.4.4, MIT). |
| `js/config.js` | Profile page address, wall size, channel name. |
| `js/sim.js` | The sim panel and five scripted fake visitors (`js/visitors.js`). |

Test inputs on the bus: `reel.liked`, `head.turn {dir}`, `face.expression {name, score}`, `face.moved`. Buttons marked "Sim:" stand in for them until the camera is wired, and only show with the sim panel.

## Still to wire

The real camera eye (person, phone, face, head turn, expressions, movement) from `web/js`, real face frames for the Beta test, the face mesh morph, synthetic faces for the wall, the arcade encoder, and the look. Thresholds get tuned on the group's scrolling recordings.
