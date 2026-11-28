# The Reel Life: A3 rebuild (grey boxes)

The function first, the look last. Everything here is grey on purpose.

## Run it

- `exhibit.html?sim` in a browser served from this folder (any static server) runs a whole visit with a sim panel standing in for the cameras, the phone and the arcade buttons.
- `node tools/bundle.mjs --sim > dist/preview.html` builds one file you can open without a server.
- `npm test` runs the caste and visit tests (Node 22+, no installs).

Keys: **L** is LIKE, **S** is STOP, **space** swipes the sim phone.

## How it fits together

Everything talks through one event bus (`js/bus.js`), so any real input can be swapped for a simulated one.

| File | What it does |
|---|---|
| `js/castes.js` | Pure sorter: reels in, caste out, with the reason. Thresholds in `RULES`. |
| `js/stages.js` | The 11 stages, their lines and holds. |
| `js/visit.js` | The visit state machine. Draws nothing, keeps nothing after the wipe. |
| `js/screen.js` | The grey screen: face pane and blend, running guess, task slot, receipt. |
| `js/tasks.js` | The five caste tasks as stubs. |
| `js/sim.js` | The sim panel and five scripted fake visitors (`js/visitors.js`). |

## Still to wire

The real camera eye (person, phone, face) from `web/js`, the face mesh morph, the arcade encoder, real task content, and the look. Thresholds get tuned on the group's scrolling recordings.
