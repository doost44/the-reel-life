// The wall: a Training Humans-style grid of faces filed under the five castes, for
// the room. It follows the visit's stage snapshots: your tile drops into your
// caste's column at the verdict, moves down (or is struck as Invalid) at the proof,
// and stays after the wipe as the machine's drawing of you (Charlie, Nov 28), taking
// the place of one stand-in (the offspring faces made from the thinkers, tools/faces).
// The wall builds as people visit (Charlie, Nov 30): kept faces are saved on this computer
// (localStorage, the wall screen only) and come back after a reload or a restart; once a
// column has no stand-ins left, the newest visitor takes the oldest one's place. During the
// wipe the visitor can still press STOP to erase their face: it leaves and the face it had
// replaced comes back. A visit ended by STOP, or left before the test, keeps nothing.
// wall.html?clearwall empties the saved wall (the end of the show).
import { CASTES } from './castes.js';
import { CONFIG } from './config.js';

// A picture that isn't a dot cloud sways on its own clock (greybox.css face-drift): 13-21 s,
// already part way through, so the wall never moves in step.
const rnd = (a, b) => (a + Math.random() * (b - a)).toFixed(2);
function clock(tile) {
  const s = tile.style;
  s.setProperty('--dur', `${rnd(13, 21)}s`); s.setProperty('--delay', `-${rnd(0, 21)}s`);
}

export class Wall {
  constructor(root, bus, { persist = false } = {}) {
    this.root = root;
    root.classList.add('wall');
    root.innerHTML = `<div class="wall-cols">${CASTES.map((c) => `
      <section class="wall-col" data-c="${c}"><h4>${c.toUpperCase()}</h4><div class="tiles">${
        Array.from({ length: CONFIG.wallColumns[c] }, (_, i) => `<div class="tile pic" data-face="${c}-${String(i + 1).padStart(2, '0')}"><b style="background-image:url(${CONFIG.faces}/wall/${c}-${String(i + 1).padStart(2, '0')}.png)"></b><span>${c[0]}-${String(i + 1).padStart(2, '0')}</span></div>`).join('')
      }</div></section>`).join('')}</div>
      <div class="wall-invalid"><h4>INVALID</h4><div class="tiles"></div></div>`;
    root.querySelectorAll('.tile').forEach(clock);
    this.you = null; this.sketch = null; this.shape = null; this.outcome = null; this.count = 0; this.yous = 0;
    this.pending = null; // the face just kept, until the wipe ends: { tile, displaced }
    this.persist = persist;
    if (persist) this.restore();
    bus.on('stage', (s) => this.onStage(s));
    bus.on('face.kept', ({ url, shape = null }) => { this.sketch = url; this.shape = shape; this.show(); });
  }

  place(caste, invalid = false) {
    if (!this.you) {
      this.you = document.createElement('div');
      this.you.className = 'tile you';
      this.you.innerHTML = '<b></b><span>YOU</span>';
      clock(this.you);
    }
    const target = invalid ? this.root.querySelector('.wall-invalid .tiles') : this.root.querySelector(`.wall-col[data-c="${caste}"] .tiles`);
    target.prepend(this.you);
    this.show();
    this.you.classList.toggle('struck', invalid);
    this.you.querySelector('span').textContent = invalid ? 'INVALID' : 'YOU';
  }

  // Your tile shows the machine's picture of you as soon as there is one.
  show() {
    if (!this.you || !this.sketch) return;
    this.you.classList.add('pic');
    this.you.querySelector('b').style.backgroundImage = `url(${this.sketch})`;
    faceData(this.you, `you-${++this.yous}`, this.sketch, this.shape); // drawn as dots with the rest
  }

  remove() {
    if (!this.you) return;
    const t = this.you; this.you = null;
    t.classList.add('leaving');
    setTimeout(() => t.remove(), 1200);
  }

  // A column's (or the Invalid strip's) size: it never grows past it.
  cap(tiles) {
    const c = tiles.closest('.wall-col')?.dataset.c;
    return c ? CONFIG.wallColumns[c] : 20;
  }

  // Adds a kept face to the top of its column, hiding the face it displaces (the last
  // stand-in, or once there are none the oldest visitor). Returns what was hidden.
  file(t, tiles) {
    tiles.prepend(t);
    const shown = [...tiles.querySelectorAll('.tile:not(.gone)')];
    if (shown.length <= this.cap(tiles)) return null;
    const out = shown.filter((x) => !x.classList.contains('kept')).pop() ?? shown.filter((x) => x !== t).pop();
    out.classList.add('gone');
    return out;
  }

  keptTile(n, to, url, shape = null) {
    const t = document.createElement('div');
    t.className = 'tile pic kept'; t.dataset.n = n; t.dataset.to = to;
    t.classList.toggle('struck', to === 'Invalid');
    t.innerHTML = `<b></b><span>V-${String(n).padStart(2, '0')}</span>`;
    if (url) { t.querySelector('b').style.backgroundImage = `url(${url})`; t.url = url; }
    faceData(t, `visitor-${n}`, url, shape);
    clock(t);
    return t;
  }

  column(to) {
    return to === 'Invalid' ? this.root.querySelector('.wall-invalid .tiles') : this.root.querySelector(`.wall-col[data-c="${to}"] .tiles`);
  }

  // The visitor stays, as the machine drew them, in place of a synthetic face. Held as
  // pending through the wipe, so they can still erase it.
  keep() {
    const y = this.you; this.you = null;
    const tiles = y.parentNode, to = this.outcome.to;
    const t = this.keptTile(++this.count, to, this.sketch, this.shape);
    y.remove();
    this.pending = { tile: t, displaced: this.file(t, tiles) };
  }

  // STOP during the wipe: the face goes, and whatever it pushed out comes back.
  erase() {
    const p = this.pending; if (!p) return;
    this.pending = null; this.count--;
    p.displaced?.classList.remove('gone');
    p.tile.classList.add('leaving');
    setTimeout(() => p.tile.remove(), 1200);
  }

  // The wipe is over and they didn't erase: the face is on the wall for good.
  commit() {
    const p = this.pending; if (!p) return;
    this.pending = null;
    p.displaced?.remove();
    this.save();
  }

  save() {
    if (!this.persist) return;
    const faces = [...this.root.querySelectorAll('.tile.kept:not(.gone):not(.leaving)')]
      .map((t) => ({ n: Number(t.dataset.n), to: t.dataset.to, url: t.url ?? null, shape: t.face?.shape ?? null })).sort((a, b) => a.n - b.n);
    // a full browser store drops the oldest faces until the rest fit
    while (faces.length) {
      try { localStorage.setItem(STORE, JSON.stringify({ count: this.count, faces })); return; } catch { faces.shift(); }
    }
  }

  restore() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch { saved = null; }
    if (!saved?.faces) return;
    for (const f of saved.faces) {
      const tiles = this.column(f.to);
      if (tiles) this.file(this.keptTile(f.n, f.to, f.url, f.shape), tiles)?.remove();
    }
    this.count = saved.count ?? saved.faces.reduce((m, f) => Math.max(m, f.n), 0);
  }

  onStage(s) {
    if (s.stage === 'sorted') { this.outcome = null; this.place(s.verdict.caste); }
    if (s.stage === 'proof' && s.outcome) { this.outcome = s.outcome; this.place(s.outcome.to, s.outcome.to === 'Invalid'); }
    if (s.stage === 'wipe' && this.you) (this.outcome && s.endedBy !== 'stop' ? this.keep() : this.remove());
    if (s.stage === 'wipe' && s.endedBy === 'erase') this.erase();
    if (['reset', 'idle'].includes(s.stage)) this.commit();
    if (s.stage === 'idle' && this.you) this.remove();
    if (['reset', 'idle'].includes(s.stage)) { this.sketch = null; this.shape = null; }
  }
}

// A visitor's tile carries their face (picture and shape), so the dot layer (wallcloud.js)
// draws them as one of the wall's faces. Without a shape it stays a flat picture.
function faceData(tile, key, url, shape) {
  if (!shape || !url) return;
  tile.dataset.face = key; tile.face = { url, shape };
}

export const STORE = 'reel-life.wall.v1';
export function clearWall() { localStorage.removeItem(STORE); }