import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sort, signals } from '../js/castes.js';
import { VISITORS } from '../js/visitors.js';

for (const [expected, reels] of Object.entries(VISITORS)) {
  test(`the ${expected} profile is sorted ${expected}`, () => {
    const v = sort(reels);
    assert.equal(v.caste, expected, `${v.why}; ${JSON.stringify(v.signals)}`);
  });
}

test('liking only money reels does not make a skimmer Alpha', () => {
  const reels = Array.from({ length: 30 }, (_, i) => ({ watched: i % 2 ? 1 : 4, liked: i % 3 === 0, category: 'Money / luxury' }));
  assert.notEqual(sort(reels).caste, 'Alpha');
});

test('too few reels is Epsilon', () => {
  assert.equal(sort(VISITORS.Alpha.slice(0, 5)).caste, 'Epsilon');
});

test('high-value categories nudge a Beta up to... still not Alpha', () => {
  const reels = VISITORS.Beta.map((r) => ({ ...r, category: 'Money / luxury' }));
  const v = sort(reels);
  assert.equal(v.nudged, 0, 'Beta cannot be nudged into Alpha');
});

test('low-value categories nudge a Beta down to Gamma', () => {
  const reels = VISITORS.Beta.map((r) => ({ ...r, category: 'Pets / cute' }));
  assert.equal(sort(reels).caste, 'Gamma');
});

test('signals are measured', () => {
  const s = signals([{ watched: 10, liked: true, category: 'Food' }, { watched: 1, liked: false, category: 'Food' }]);
  assert.equal(s.dwell, 4.5); // capped at 8 s for a full watch, median of 8 and 1
  assert.equal(s.likeRate, 0.5);
  assert.equal(s.skipRate, 0.5);
});

test('liking without watching is Epsilon', () => {
  const reels = Array.from({ length: 30 }, (_, i) => ({ watched: i % 2 ? 1 : 3, liked: i % 2 === 1, category: 'Food' }));
  assert.equal(sort(reels).caste, 'Epsilon');
});

test('demotion: one caste down, Alpha and Epsilon to Invalid', async () => {
  const { demote } = await import('../js/castes.js');
  assert.deepEqual(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map(demote), ['Invalid', 'Gamma', 'Delta', 'Epsilon', 'Invalid']);
});
