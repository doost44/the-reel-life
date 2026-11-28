import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../js/bus.js';
import { Visit } from '../js/visit.js';
import { VISITORS } from '../js/visitors.js';

function rig() {
  let t = 0;
  const bus = new Bus();
  const visit = new Visit(bus, () => t);
  const stages = [];
  bus.on('stage', (s) => stages.push(s.stage));
  const wait = (secs) => { for (let i = 0; i < secs * 4; i++) { t += 0.25; visit.tick(); } };
  return { bus, visit, stages, wait };
}

test('a full visit runs idle to idle and sorts the visitor', () => {
  const { bus, visit, stages, wait } = rig();
  bus.emit('person.seen');
  wait(5);
  assert.equal(visit.stage, 'consent');
  bus.emit('phone.placed');
  assert.equal(visit.stage, 'you');
  for (const r of VISITORS.Gamma) bus.emit('reel.ended', r);
  assert.equal(visit.stage, 'sorted');
  assert.equal(visit.verdict.caste, 'Gamma');
  wait(6);
  assert.equal(visit.stage, 'task');
  bus.emit('task.done', { reactions: 4 });
  wait(3 + 8 + 5 + 3 + 1);
  assert.equal(visit.stage, 'idle');
  assert.deepEqual(stages, ['seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'return', 'receipt', 'wipe', 'reset', 'idle']);
});

test('the wipe forgets everything', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5); bus.emit('phone.placed');
  for (const r of VISITORS.Beta.slice(0, 10)) bus.emit('reel.ended', r);
  bus.emit('stop');
  assert.equal(visit.stage, 'wipe');
  wait(9);
  assert.equal(visit.reels.length, 0);
  assert.equal(visit.verdict, null);
  assert.equal(visit.stage, 'idle');
});

test('STOP works from every visiting stage', () => {
  for (const at of ['seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'return', 'receipt']) {
    const { bus, visit } = rig();
    bus.emit('force', { stage: at });
    bus.emit('stop');
    assert.equal(visit.stage, 'wipe', at);
  }
});

test('lifting the phone for 10 s ends the visit early', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5); bus.emit('phone.placed');
  bus.emit('reel.ended', { watched: 5 });
  bus.emit('phone.lifted');
  wait(11);
  assert.equal(visit.endedBy, 'left');
});

test('a task that runs out of time moves on', () => {
  const { bus, visit, wait } = rig();
  bus.emit('force', { stage: 'task' });
  wait(31);
  assert.ok(['return', 'receipt'].includes(visit.stage));
});

test('leaving before the phone goes down returns to idle', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5);
  bus.emit('person.gone'); wait(11);
  assert.equal(visit.stage, 'idle');
});
