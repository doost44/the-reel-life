import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FaceReader, yaw, expressions, restingRead, machinePicks, interest } from '../js/face.js';

// A flat stand-in face: cheeks at 0.4 and 0.6 across, nose between them.
function face({ nose = 0.5, dx = 0, scale = 1, shapes = {} } = {}) {
  const points = new Float32Array(478 * 3);
  for (let i = 0; i < 478; i++) { points[i * 3] = 0.5 + dx; points[i * 3 + 1] = 0.5; }
  const set = (i, x, y) => { points[i * 3] = x; points[i * 3 + 1] = y; };
  set(234, 0.5 + dx - 0.1 * scale, 0.5); set(454, 0.5 + dx + 0.1 * scale, 0.5);
  set(10, 0.5 + dx, 0.5 - 0.13 * scale); set(152, 0.5 + dx, 0.5 + 0.13 * scale);
  set(1, 0.5 + dx + (nose - 0.5) * 0.2 * scale, 0.5);
  return { points, shapes };
}
const run = (r, frames) => frames.flatMap(([f, t]) => r.feed(f, t).map((e) => e.type + (e.data.dir ? `:${e.data.dir}` : e.data.name ? `:${e.data.name}` : '')));

test('yaw reads the nose against the cheeks', () => {
  assert.ok(Math.abs(yaw(face().points)) < 1e-4);
  assert.ok(yaw(face({ nose: 0.8 }).points) > 0.5);
  assert.ok(yaw(face({ nose: 0.2 }).points) < -0.5);
});

test('a face must stay a moment before it counts, and be gone a while before it leaves', () => {
  const r = new FaceReader();
  assert.deepEqual(run(r, [[face(), 0], [face(), 0.5], [face(), 0.9]]), ['person.seen']);
  assert.deepEqual(run(r, [[null, 1.0], [null, 2.5]]), []);
  assert.deepEqual(run(r, [[null, 3.0]]), ['person.gone']);
});

test('head turns fire once per side, with a dead zone', () => {
  const r = new FaceReader({ moveYaw: 9 });
  run(r, [[face(), 0], [face(), 1]]);
  assert.deepEqual(run(r, [[face({ nose: 0.7 }), 1.1], [face({ nose: 0.72 }), 1.2], [face({ nose: 0.6 }), 1.3]]), ['head.turn:left']);
  assert.deepEqual(run(r, [[face({ nose: 0.3 }), 1.4]]), ['head.turn:right']);
  assert.deepEqual(run(r, [[face(), 1.5], [face({ nose: 0.3 }), 1.6]]), ['head.turn:right']);
});

test('a mirrored camera swaps the sides', () => {
  const r = new FaceReader({ mirrored: true, moveYaw: 9 });
  run(r, [[face(), 0], [face(), 1]]);
  assert.deepEqual(run(r, [[face({ nose: 0.7 }), 1.1]]), ['head.turn:right']);
});

test('expressions fire above the threshold, not every frame', () => {
  const r = new FaceReader();
  run(r, [[face(), 0], [face(), 1]]);
  const smile = face({ shapes: { mouthSmileLeft: 0.8, mouthSmileRight: 0.7 } });
  assert.deepEqual(run(r, [[smile, 1.1], [smile, 1.2], [smile, 1.5]]), ['face.expression:SMILE', 'face.expression:SMILE']);
  assert.equal(expressions({}).SMILE, 0);
});

test('moving: travel, leaning in, or turning counts; a wobble does not', () => {
  const r = new FaceReader();
  run(r, [[face(), 0], [face(), 1]]);
  assert.deepEqual(run(r, [[face({ dx: 0.02 }), 1.2]]), []);
  assert.deepEqual(run(r, [[face({ dx: 0.08 }), 1.4]]), ['face.moved']);
  assert.deepEqual(run(r, [[face({ dx: 0.08, scale: 1.4 }), 1.6]]), []); // cooldown
  assert.deepEqual(run(r, [[face({ dx: 0.08, scale: 1.4 }), 2.5]]), ['face.moved']);
});

test('the resting face gets one label and a share', () => {
  const read = restingRead({ browDownLeft: 0.6, browDownRight: 0.6, eyeBlinkLeft: 0.1, eyeBlinkRight: 0.1 });
  assert.equal(read.label, 'angry');
  assert.ok(read.pct > 50 && read.pct <= 100);
});

test('the machine picks two to four interested frames', () => {
  const frames = [0.2, 0.9, 0.3, 0.8, 0.25, 0.3, 0.85, 0.2, 0.3].map((v) => ({ interest: v }));
  assert.deepEqual([...machinePicks(frames)].sort(), [1, 3, 6]);
  assert.equal(machinePicks(Array(9).fill({ interest: 0.5 })).size, 2);
  assert.ok(interest({ eyeBlinkLeft: 1, eyeBlinkRight: 1 }) < interest({}));
});
