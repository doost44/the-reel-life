// The five caste tests (Proof). Each one mounts into a slot, listens to the bus
// and calls done({ passed, proof }) once. Grey boxes: real face frames, the face
// tracker's readings and head turns arrive when the camera is wired; until then
// the sim buttons (class sim-only) stand in for them.
//
// Inputs on the bus: reel.liked (LIKE), head.turn {dir}, face.expression {name, score},
// face.moved. See the Five Tests doc for the reasoning behind each test.

import { machinePicks } from './face.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const secs = (ms) => (ms / 1000).toFixed(0);

function simButtons(slot, buttons) {
  const row = h('div', 'row sim-only');
  for (const [label, fn] of buttons) { const b = h('button', '', label); b.onclick = fn; row.append(b); }
  slot.append(row);
}

// ---- Alpha: the machine writes pattern puzzles, then sets and marks them.
// Each puzzle is three 3x3 frames and two candidates for the fourth.
export function makePuzzle() {
  const cells = (on) => Array.from({ length: 9 }, (_, i) => on(i));
  if (Math.random() < 0.5) {
    const k = 1 + Math.floor(Math.random() * 2), s = 1 + Math.floor(Math.random() * 2);
    const frame = (n) => cells((i) => i < n);
    const answer = k + 3 * s, wrong = answer + (answer < 9 && Math.random() < 0.5 ? 1 : -1);
    return { frames: [frame(k), frame(k + s), frame(k + 2 * s)], answer: frame(answer), wrong: frame(wrong), rule: 'count' };
  }
  const p = Math.floor(Math.random() * 9), s = 1 + Math.floor(Math.random() * 3);
  const frame = (q) => cells((i) => i === ((q % 9) + 9) % 9);
  return { frames: [frame(p), frame(p + s), frame(p + 2 * s)], answer: frame(p + 3 * s), wrong: frame(p + 3 * s + 1), rule: 'move' };
}

// The machine's own solver: continue the rule it can see in the three frames.
export function solve(pz) {
  const count = (f) => f.filter(Boolean).length, at = (f) => f.indexOf(true);
  const [a, b] = pz.frames;
  const guess = count(a) !== count(b)
    ? (f) => count(f) === count(pz.frames[2]) + (count(b) - count(a))
    : (f) => at(f) === (at(pz.frames[2]) + ((at(b) - at(a) + 9) % 9)) % 9;
  return guess(pz.answer) ? 'answer' : 'wrong';
}

function gridEl(f, cls = '') {
  const g = h('div', `mini-grid ${cls}`);
  for (const on of f) g.append(h('i', on ? 'on' : ''));
  return g;
}

const ALPHA_PUZZLES = 6;

export const TESTS_UI = {
  Alpha(slot, bus, done) {
    const puzzles = Array.from({ length: ALPHA_PUZZLES }, makePuzzle);
    const t0 = performance.now();
    puzzles.forEach(solve);
    const machineMs = Math.max(0.1, performance.now() - t0);
    let i = 0, right = 0, side = 'left', layout = null, finished = false;
    const started = performance.now();
    const board = h('div', 'puzzle'), note = h('p', 'note', `Puzzle 1 of ${ALPHA_PUZZLES}. Written by the machine for you.`);
    slot.append(board, note);
    const show = () => {
      const pz = puzzles[i];
      layout = Math.random() < 0.5 ? ['answer', 'wrong'] : ['wrong', 'answer'];
      board.innerHTML = '';
      const seq = h('div', 'seq');
      pz.frames.forEach((f) => seq.append(gridEl(f)));
      seq.append(h('div', 'q', '?'));
      const opts = h('div', 'opts');
      layout.forEach((k, j) => opts.append(gridEl(pz[k], `opt ${j === 0 ? 'left' : 'right'}`)));
      board.append(seq, opts);
      mark();
    };
    const mark = () => board.querySelectorAll('.opt').forEach((o) => o.classList.toggle('on', o.classList.contains(side)));
    const end = () => {
      if (finished) return; finished = true;
      const t = secs(performance.now() - started);
      done({ passed: right >= ALPHA_PUZZLES / 2, right, proof: `You: ${right} of ${ALPHA_PUZZLES} in ${t} s. Machine: ${ALPHA_PUZZLES} of ${ALPHA_PUZZLES} in ${machineMs.toFixed(1)} ms.` });
    };
    const confirm = () => {
      if (finished) return;
      if (layout[side === 'left' ? 0 : 1] === 'answer') right++;
      i++;
      if (i >= ALPHA_PUZZLES) return end();
      note.textContent = `Puzzle ${i + 1} of ${ALPHA_PUZZLES}.`;
      show();
    };
    const turn = (dir) => { side = dir; mark(); };
    show();
    simButtons(slot, [['Sim: look left', () => turn('left')], ['Sim: look right', () => turn('right')]]);
    const key = (e) => { if (e.key === 'ArrowLeft') turn('left'); if (e.key === 'ArrowRight') turn('right'); };
    addEventListener('keydown', key);
    const offs = [bus.on('reel.liked', confirm), bus.on('head.turn', (d) => turn(d.dir))];
    const deadline = setTimeout(end, 27000);
    return () => { clearTimeout(deadline); removeEventListener('keydown', key); offs.forEach((f) => f()); };
  },

  // ---- Beta: a CAPTCHA made of your own face, compared with the machine's picks.
  // The frames were taken while you scrolled; the machine marks the ones where you
  // look interested (eyes open, facing it). Without a camera: blank frames, random picks.
  Beta(slot, bus, done, ctx) {
    const frames = ctx.frames ?? [];
    const machine = frames.length === 9 ? machinePicks(frames) : new Set();
    while (machine.size < 2 + Math.floor(Math.random() * 3)) machine.add(Math.floor(Math.random() * 9));
    const chosen = new Set();
    let cursor = 0, finished = false;
    const grid = h('div', 'captcha');
    const tiles = Array.from({ length: 9 }, (_, j) => {
      const t = h('div', 'box frame', frames[j] ? null : `frame ${String(j + 1).padStart(2, '0')}`);
      if (frames[j]) { const img = h('img'); img.src = frames[j].url; img.alt = ''; t.append(img); }
      t.onclick = () => toggle(j);
      grid.append(t);
      return t;
    });
    const note = h('p', 'note', 'Your face, captured while you scrolled. Held in memory only.');
    slot.append(grid, note);
    const draw = () => tiles.forEach((t, j) => { t.classList.toggle('cursor', j === cursor); t.classList.toggle('picked', chosen.has(j)); });
    const toggle = (j) => { if (finished) return; chosen.has(j) ? chosen.delete(j) : chosen.add(j); draw(); };
    const verify = () => {
      if (finished) return; finished = true; clearInterval(timer);
      let agreed = 0;
      for (let j = 0; j < 9; j++) if (chosen.has(j) === machine.has(j)) agreed++;
      tiles.forEach((t, j) => t.classList.toggle('machine', machine.has(j)));
      note.textContent = 'Outlined: the frames the machine chose.';
      setTimeout(() => done({
        passed: 9 - agreed < 5, agreed,
        proof: `You chose ${chosen.size}. The machine chose ${machine.size}. You agreed on ${agreed} of 9.`,
      }), 2000);
    };
    // The cursor walks the grid once; LIKE picks the frame under it.
    const timer = setInterval(() => { cursor++; if (cursor >= 9) return verify(); draw(); }, 1700);
    draw();
    const off = bus.on('reel.liked', () => toggle(cursor));
    return () => { clearInterval(timer); off(); };
  },

  // ---- Gamma: expressions on cue, scored by the face tracker; then your resting face, labelled.
  Gamma(slot, bus, done, ctx) {
    const cues = ['SMILE', 'SURPRISE', 'DISGUST'];
    let i = 0, accepted = 0, finished = false, timer;
    const cue = h('div', 'box cue', cues[0]);
    const note = h('p', 'note', 'The face tracker is watching.');
    slot.append(cue, note);
    const next = (ok) => {
      if (finished) return;
      clearTimeout(timer);
      if (ok) accepted++;
      cue.textContent = `${cues[i]}: ${ok ? 'accepted' : 'not accepted'}`;
      i++;
      if (i < cues.length) { setTimeout(() => { cue.textContent = cues[i]; timer = setTimeout(() => next(false), 7000); }, 900); return; }
      finished = true;
      // Read from your face while you scrolled. Without a camera it is made up.
      const read = ctx.resting ?? { label: pick(['sad', 'angry', 'tired', 'afraid']), pct: 30 + Math.floor(Math.random() * 30) };
      const { label, pct } = read;
      setTimeout(() => {
        cue.textContent = `RESTING FACE: ${label.toUpperCase()} ${pct}%`;
        setTimeout(() => done({ passed: accepted >= 2, accepted, proof: `${accepted} of 3 accepted. Your resting face reads as ${label} (${pct}%).` }), 2000);
      }, 900);
    };
    timer = setTimeout(() => next(false), 7000);
    simButtons(slot, [['Sim: react', () => next(true)], ['Sim: no reaction', () => next(false)]]);
    const off = bus.on('face.expression', (d) => { if (d.name?.toUpperCase() === cues[i] && d.score >= 0.5) next(true); });
    return () => { clearTimeout(timer); off(); };
  },

  // ---- Delta: the marshmallow test. One reel now, or two if you wait.
  Delta(slot, bus, done, ctx) {
    const WAIT = 15;
    let left = WAIT, finished = false;
    const box = h('div', 'box wait', `${WAIT}`);
    const bar = h('div', 'bar'), fill = h('i'); bar.append(fill);
    const note = h('p', 'note', 'LIKE takes one reel now.');
    slot.append(box, bar, note);
    const reel = (n) => { box.textContent = n === 1 ? `REEL: ${ctx.favourite}` : `REELS: ${ctx.favourite} x2`; box.classList.add('reel'); };
    const finish = (took) => {
      if (finished) return; finished = true; clearInterval(timer);
      const waited = (WAIT - left).toFixed(0);
      reel(took);
      setTimeout(() => done({ passed: took === 2, waited: +waited, proof: took === 2 ? `Waited ${WAIT} s. Took two.` : `Waited ${waited} s. Took one.` }), 2000);
    };
    const timer = setInterval(() => {
      left = Math.max(0, left - 0.25);
      box.textContent = Math.ceil(left);
      fill.style.width = `${(1 - left / WAIT) * 100}%`;
      if (left <= 0) finish(2);
    }, 250);
    const off = bus.on('reel.liked', () => finish(1));
    return () => { clearInterval(timer); off(); };
  },

  // ---- Epsilon: not tested, only averaged. Moving too much fails.
  Epsilon(slot, bus, done, ctx) {
    const HOLD = 10, MAX_MOVES = 3;
    let held = 0, moves = 0, finished = false;
    const box = h('div', 'box average', 'averaging');
    const bar = h('div', 'bar'), fill = h('i'); bar.append(fill);
    const note = h('p', 'note', `Your face joins ${ctx.wallFaces} others.`);
    slot.append(box, bar, note);
    const finish = (passed) => {
      if (finished) return; finished = true; clearInterval(timer);
      const share = Math.round(100 / (ctx.wallFaces + 1));
      done({ passed, moves, proof: passed ? `Averaged into ${ctx.wallFaces} faces. You changed the average by ${share}%.` : 'You moved too much to be averaged.' });
    };
    const timer = setInterval(() => {
      held += 0.25;
      fill.style.width = `${Math.min(held / HOLD, 1) * 100}%`;
      box.style.opacity = 1 - 0.5 * Math.min(held / HOLD, 1);
      if (held >= HOLD) finish(true);
    }, 250);
    const moved = () => {
      if (finished) return;
      moves++; held = 0;
      note.textContent = `You moved. Again. (${moves} of ${MAX_MOVES})`;
      if (moves >= MAX_MOVES) finish(false);
    };
    simButtons(slot, [['Sim: moved', moved]]);
    bus.emit('face.anchor'); // stillness is measured from here
    const off = bus.on('face.moved', moved);
    return () => { clearInterval(timer); off(); };
  },
};
