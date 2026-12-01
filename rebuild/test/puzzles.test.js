import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePuzzle, solve } from '../js/tests.js';

test('the machine solves every puzzle it writes', () => {
  for (let i = 0; i < 2000; i++) {
    const pz = makePuzzle();
    assert.equal(solve(pz), 'answer', JSON.stringify(pz));
    assert.notDeepEqual(pz.answer, pz.wrong);
  }
});
