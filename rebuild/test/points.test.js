import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMesh, liveFrame, pointRand, featureShift, frontalShift, turnShift, keptShape, FEATURES, EYE_D, EYE_Y } from '../js/points.js';
import { N } from '../js/offspring.js';

// A flat stand-in face: points on a grid, eye corners placed by hand.
function flat(vw = 640, vh = 480) {
  const p = new Float32Array(478 * 3);
  for (let i = 0; i < 478; i++) p.set([0.3 + (i % 22) * 0.02, 0.2 + Math.floor(i / 22) * 0.02, 0], i * 3);
  const set = (i, x, y, z = 0) => p.set([x / vw, y / vh, z / vw], i * 3);
  set(33, 260, 200); set(133, 300, 200); set(362, 340, 200); set(263, 380, 200);
  return p;
}

test('the live face lands in the shared frame: eyes centred, EYE_D apart', () => {
  const { world } = liveFrame(flat(), 640, 480);
  const x = (i) => world[i * 3], y = (i) => world[i * 3 + 1];
  const L = [(x(33) + x(133)) / 2, (y(33) + y(133)) / 2], R = [(x(362) + x(263)) / 2, (y(362) + y(263)) / 2];
  assert.ok(Math.abs(Math.hypot(L[0] - R[0], L[1] - R[1]) - EYE_D) < 1e-5);
  assert.ok(Math.abs((L[0] + R[0]) / 2) < 1e-5 && Math.abs((L[1] + R[1]) / 2 - EYE_Y) < 1e-5);
});

test('turning the head reads as yaw', () => {
  const p = flat(); p[263 * 3 + 2] = 60 / 640; // the far eye corner further away
  assert.ok(Math.abs(liveFrame(flat(), 640, 480).yaw) < 1e-6);
  assert.ok(liveFrame(p, 640, 480).yaw < -5);
});

test('the sample is the same every time, and every point sits inside a triangle', () => {
  const tris = [0, 1, 2, 2, 1, 3];
  const shape = new Float32Array(N * 2); shape.set([0, 0, 10, 0, 0, 10, 10, 10]);
  const a = sampleMesh(tris, [shape], 500), b = sampleMesh(tris, [shape], 500);
  assert.deepEqual(a.bary, b.bary);
  for (let i = 0; i < 500; i++) {
    const w = a.bary.slice(i * 3, i * 3 + 3);
    assert.ok(w.every((v) => v >= -1e-6) && Math.abs(w[0] + w[1] + w[2] - 1) < 1e-5);
  }
  const r = pointRand(a, shape);
  assert.ok(r.every((v) => Number.isFinite(v)));
});

// A stand-in face: a seeded scatter (only the features' own points matter to the shift).
const rnd = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function face(seed = 7) {
  const r = rnd(seed), P = Float32Array.from({ length: N * 3 }, () => (r() - 0.5) * 0.1);
  for (const j of FEATURES.leftEye) P[j * 3] -= 0.28;   // eyes where eyes are
  for (const j of FEATURES.rightEye) P[j * 3] += 0.28;
  return P;
}
const centre = (P, idx) => [0, 1, 2].map((k) => idx.reduce((s, j) => s + P[j * 3 + k], 0) / idx.length);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
// the visitor: the caste face with eyes set wider and the mouth widened, so the shift is known
function visitor(T) {
  const M = T.slice();
  for (const j of FEATURES.leftEye) M[j * 3] -= 0.05;
  for (const j of FEATURES.rightEye) M[j * 3] += 0.05;
  const m = centre(T, FEATURES.mouth);
  for (const j of FEATURES.mouth) M[j * 3] = m[0] + (T[j * 3] - m[0]) * 1.2;
  return M;
}

test('the same face, moved and turned, has nothing to shift', () => {
  const T = face(), a = (20 * Math.PI) / 180, L = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [T[i * 3], T[i * 3 + 1], T[i * 3 + 2]];
    L.set([x * Math.cos(a) + z * Math.sin(a) + 0.3, y - 0.1, -x * Math.sin(a) + z * Math.cos(a)], i * 3);
  }
  assert.ok(featureShift(L, T).every((v) => Math.abs(v) < 1e-3));
});

test('the full shift gives the features the other face\'s measurements, each keeping its own shape', () => {
  const T = face(), M = visitor(T), s = featureShift(M, T), out = M.map((v, i) => v + s[i]);
  const eyes = (P) => dist(centre(P, FEATURES.leftEye), centre(P, FEATURES.rightEye));
  assert.ok(Math.abs(eyes(M) - eyes(T)) > 0.02);           // different before
  assert.ok(Math.abs(eyes(out) - eyes(T)) < 0.01, `eyes ${eyes(out)} vs ${eyes(T)}`);
  const width = (P) => { const c = centre(P, FEATURES.mouth); return Math.sqrt(FEATURES.mouth.reduce((a, j) => a + (P[j * 3] - c[0]) ** 2, 0) / FEATURES.mouth.length); };
  assert.ok(Math.abs(width(out) - width(T)) < 0.01, `mouth ${width(out)} vs ${width(T)}`);
  // a feature moves as a whole: its points keep their arrangement (here, the eye only slides)
  const e = FEATURES.leftEye, before = e.map((j) => M[j * 3 + 1] - M[e[0] * 3 + 1]), after = e.map((j) => out[j * 3 + 1] - out[e[0] * 3 + 1]);
  before.forEach((v, k) => assert.ok(Math.abs(v - after[k]) < 0.01));
});

test('a shift measured once rides on the live face: a smile still moves', () => {
  const T = face(), M = visitor(T), { D } = frontalShift(M, T);
  const smile = M.slice(); smile[61 * 3] -= 0.04; smile[291 * 3] += 0.04; smile[61 * 3 + 1] += 0.02; smile[291 * 3 + 1] += 0.02;
  const a = M.map((v, i) => v + turnShift(M, T, D)[i]), b = smile.map((v, i) => v + turnShift(smile, T, D)[i]);
  // the corners move by the smile, on top of the same shift
  assert.ok(Math.abs((b[61 * 3] - a[61 * 3]) - -0.04) < 0.005);
  assert.ok(Math.abs((b[291 * 3 + 1] - a[291 * 3 + 1]) - 0.02) < 0.005);
});

test('the kept face is straight on and in place at share 0, and shifted at share 1', () => {
  const marks = face(9), a = (25 * Math.PI) / 180, world = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [marks[i * 3], marks[i * 3 + 1], marks[i * 3 + 2]];
    world.set([Math.cos(a) * x + Math.sin(a) * z + 0.3, y - 0.1, -Math.sin(a) * x + Math.cos(a) * z], i * 3);
  }
  const k = keptShape(world, marks, 0);
  let err = 0; for (let i = 0; i < N * 3; i++) err = Math.max(err, Math.abs(k[i] - marks[i]));
  assert.ok(err < 1e-4, `share 0: ${err}`);
  const M = visitor(marks), eyes = (P) => dist(centre(P, FEATURES.leftEye), centre(P, FEATURES.rightEye));
  assert.ok(Math.abs(eyes(keptShape(M, marks, 1)) - eyes(marks)) < 0.01);
  assert.ok(Math.abs(eyes(keptShape(M, marks, 0)) - eyes(M)) < 1e-4);
});