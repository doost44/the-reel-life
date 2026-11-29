import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleMesh, liveFrame, pointRand, EYE_D, EYE_Y } from '../js/points.js';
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
