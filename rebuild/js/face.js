// Reads the face tracker's output (MediaPipe Face Landmarker: 478 points and 52
// expression scores per picture) into what the visit and the tests need:
// someone sat down or left, a head turn, an expression on cue, a body that
// moved, a reading of the resting face, and how "interested" a face looks.
// Pure: no camera, no DOM, so it runs under node --test. eye.js feeds it.
//
// Every threshold is a first guess, to tune on the group.

export const FACE = {
  seenAfter: 0.8,    // s of face before "person.seen"
  goneAfter: 2.0,    // s without a face before "person.gone"
  turnAt: 0.28,      // yaw (-1..1) that counts as a turn
  turnBack: 0.12,    // ...and back to facing the screen
  expressAt: 0.5,    // score an expression needs to count
  expressEvery: 0.3, // s between repeats of the same expression
  moveAt: 0.3,       // nose travel, in face widths, that counts as moving
  moveYaw: 0.3,      // ...or this much turn
  moveScale: 0.2,    // ...or leaning in or out by this share
  moveCooldown: 0.8, // s
};

const X = (points, i) => points[i * 3], Y = (points, i) => points[i * 3 + 1];
const NOSE = 1, CHEEK_A = 234, CHEEK_B = 454;

// How far the head is turned: 0 facing the camera, toward +1 when the nose
// moves to the right of the picture (the visitor turning to their own left).
export function yaw(points) {
  const a = X(points, CHEEK_A), b = X(points, CHEEK_B);
  const l = Math.min(a, b), r = Math.max(a, b);
  if (r - l < 1e-6) return 0;
  return ((X(points, NOSE) - l) / (r - l) - 0.5) * 2;
}

// The face's box in picture coordinates (0-1), for the tracker outline.
export function box(points) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (let i = 0; i < points.length; i += 3) {
    x0 = Math.min(x0, points[i]); x1 = Math.max(x1, points[i]);
    y0 = Math.min(y0, points[i + 1]); y1 = Math.max(y1, points[i + 1]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const g = (s, k) => s?.[k] ?? 0;
const pair = (s, k) => (g(s, `${k}Left`) + g(s, `${k}Right`)) / 2;
const clamp = (v) => Math.max(0, Math.min(1, v));

// The three cues of the Gamma test, from the expression scores.
export function expressions(s) {
  return {
    SMILE: clamp(pair(s, 'mouthSmile')),
    SURPRISE: clamp((g(s, 'browInnerUp') + pair(s, 'browOuterUp') + g(s, 'jawOpen')) / 2),
    DISGUST: clamp((pair(s, 'noseSneer') + pair(s, 'mouthUpperUp')) * 1.2),
  };
}

// What the machine says your resting face shows: the strongest of four
// readings, with its share of the four as the confidence.
export function restingRead(s) {
  const reads = {
    sad: 0.7 * pair(s, 'mouthFrown') + 0.3 * g(s, 'browInnerUp'),
    angry: pair(s, 'browDown'),
    tired: 0.6 * pair(s, 'eyeBlink') + 0.4 * pair(s, 'eyeLookDown'),
    afraid: 0.6 * pair(s, 'eyeWide') + 0.4 * g(s, 'browInnerUp'),
  };
  const total = Object.values(reads).reduce((a, b) => a + b, 0);
  const [label, v] = Object.entries(reads).sort((a, b) => b[1] - a[1])[0];
  return { label, pct: total > 0 ? Math.round((100 * v) / total) : 25 };
}

// How interested a face looks, to the machine: eyes open, facing the screen, brows up.
export function interest(s, turn = 0) {
  return clamp(0.5 * (1 - pair(s, 'eyeBlink')) + 0.2 * pair(s, 'eyeWide') + 0.15 * g(s, 'browInnerUp') + 0.15 * (1 - Math.min(1, Math.abs(turn))));
}

// The Beta test's answer key: the frames the machine calls interested.
// Those above the average, two to four of them.
export function machinePicks(frames) {
  if (!frames.length) return new Set();
  const mean = frames.reduce((a, f) => a + f.interest, 0) / frames.length;
  const ranked = frames.map((f, i) => [i, f.interest]).sort((a, b) => b[1] - a[1]);
  const n = Math.max(2, Math.min(4, ranked.filter(([, v]) => v > mean).length));
  return new Set(ranked.slice(0, n).map(([i]) => i));
}

// Turns a stream of faces (or no face) into bus events. feed() returns the
// events for one picture; the caller emits them.
export class FaceReader {
  constructor({ mirrored = false, ...opts } = {}) {
    this.o = { ...FACE, ...opts };
    this.flip = mirrored ? -1 : 1; // a camera that already mirrors its picture turns the other way
    this.present = false; this.runFrom = null; this.lastSeen = -Infinity;
    this.zone = 'centre';
    this.lastExpress = {};
    this.anchor = null; this.movedAt = -Infinity;
  }

  reanchor() { this.anchor = null; }

  feed(face, t) {
    const out = [], o = this.o, emit = (type, data = {}) => out.push({ type, data });
    if (!face) {
      this.runFrom = null;
      if (this.present && t - this.lastSeen >= o.goneAfter) { this.present = false; this.zone = 'centre'; this.anchor = null; emit('person.gone'); }
      return out;
    }
    this.lastSeen = t;
    if (this.runFrom === null) this.runFrom = t;
    if (!this.present && t - this.runFrom >= o.seenAfter) { this.present = true; emit('person.seen'); }
    if (!this.present) return out;

    const { points, shapes } = face;
    const turn = yaw(points) * this.flip;

    // Head turns, with a dead zone so a wobble doesn't flip the answer.
    const side = turn > o.turnAt ? 'left' : turn < -o.turnAt ? 'right' : null;
    if (side && side !== this.zone) { this.zone = side; emit('head.turn', { dir: side }); }
    else if (!side && Math.abs(turn) < o.turnBack) this.zone = 'centre';

    for (const [name, score] of Object.entries(expressions(shapes))) {
      if (score >= o.expressAt && t - (this.lastExpress[name] ?? -Infinity) >= o.expressEvery) {
        this.lastExpress[name] = t;
        emit('face.expression', { name, score: +score.toFixed(2) });
      }
    }

    // Moving: the nose travels, the head turns, or the face leans in or out.
    const b = box(points), here = { x: X(points, NOSE), y: Y(points, NOSE), w: b.w, turn };
    if (!this.anchor) this.anchor = here;
    const a = this.anchor;
    const travel = Math.hypot(here.x - a.x, here.y - a.y) / Math.max(a.w, 1e-6);
    const moved = travel > o.moveAt || Math.abs(here.turn - a.turn) > o.moveYaw || Math.abs(here.w / a.w - 1) > o.moveScale;
    if (moved && t - this.movedAt >= o.moveCooldown) { this.movedAt = t; this.anchor = here; emit('face.moved', { travel: +travel.toFixed(2) }); }
    return out;
  }
}
