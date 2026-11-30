import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMesh, liveFrame, pointRand, featureShift, keptShape, EYE_D, EYE_Y } from '../js/points.js';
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

test('the feature shift moves a face onto the other face\'s shape, but keeps its place and turn', () => {
  const T = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) T[i] = Math.sin(i * 12.9898) * 0.5;
  // the same face, moved and turned 20 degrees: nothing to shift
  const a = (20 * Math.PI) / 180, L = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [T[i * 3], T[i * 3 + 1], T[i * 3 + 2]];
    L.set([x * Math.cos(a) + z * Math.sin(a) + 0.3, y - 0.1, -x * Math.sin(a) + z * Math.cos(a)], i * 3);
  }
  assert.ok(featureShift(L, T).every((v) => Math.abs(v) < 1e-3));
  // a different face: after the full shift, its points keep the other face's distances
  const M = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) M[i] = Math.cos(i * 4.1) * 0.4;
  const s = featureShift(M, T), out = M.map((v, i) => v + s[i]);
  const d = (P, i, j) => Math.hypot(P[i * 3] - P[j * 3], P[i * 3 + 1] - P[j * 3 + 1], P[i * 3 + 2] - P[j * 3 + 2]);
  for (const [i, j] of [[1, 2], [33, 263], [10, 152]]) assert.ok(Math.abs(d(out, i, j) - d(T, i, j)) < 1e-3);
});

test('the kept face is straight on, and takes the caste face at share 1', () => {
  const r = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const marks = Float32Array.from({ length: N * 3 }, () => r() - 0.5);
  // the same face, turned 25 degrees and moved: share 0 gives it back straight on, in place
  const a = (25 * Math.PI) / 180, world = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [marks[i * 3], marks[i * 3 + 1], marks[i * 3 + 2]];
    world.set([Math.cos(a) * x + Math.sin(a) * z + 0.3, y - 0.1, -Math.sin(a) * x + Math.cos(a) * z], i * 3);
  }
  for (const share of [0, 1]) {
    const k = keptShape(world, marks, share);
    let err = 0; for (let i = 0; i < N * 3; i++) err = Math.max(err, Math.abs(k[i] - marks[i]));
    assert.ok(err < 1e-4, `share ${share}: ${err}`);
  }
});
