// The five caste tasks as grey-box stubs. Each one mounts into a slot, listens
// to the bus (like, stop, sim inputs) and emits task.done with its result.
// Real content (faces, stills, the ad) arrives in the visual phase.
const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export const TASK_UI = {
  // Promote one of three faces with LIKE. The choice is stamped, then struck.
  Alpha(slot, bus, done) {
    let pick = 0, chosen = false;
    const row = h('div', 'trio');
    const boxes = [0, 1, 2].map((i) => { const b = h('div', 'box face', `face ${i + 1}`); row.append(b); return b; });
    const note = h('p', 'note', 'Pointer moves on its own. LIKE promotes.');
    slot.append(row, note);
    const show = () => boxes.forEach((b, i) => b.classList.toggle('on', i === pick));
    show();
    const timer = setInterval(() => { if (!chosen) { pick = (pick + 1) % 3; show(); } }, 1200);
    const off = bus.on('reel.liked', () => {
      if (chosen) return; chosen = true;
      boxes[pick].classList.add('stamped'); boxes[pick].textContent = 'PROMOTED';
      setTimeout(() => { boxes[pick].classList.add('struck'); note.textContent = 'The decision had already been made.'; }, 1500);
      setTimeout(() => done({ promoted: pick + 1, overruled: true }), 4000);
    });
    return () => { clearInterval(timer); off(); };
  },

  // Approve at least 3 of 5 stills. They become policy for the Deltas.
  Beta(slot, bus, done) {
    let i = 0, approved = 0;
    const still = h('div', 'box still', 'still 1 of 5');
    const btns = h('div', 'row');
    const yes = h('button', '', 'Approve (LIKE)'), no = h('button', '', 'Reject (swipe)');
    btns.append(yes, no);
    const note = h('p', 'note', 'Approved stills become policy for the Deltas.');
    slot.append(still, btns, note);
    const next = (ok) => {
      if (ok) approved++;
      i++;
      if (i < 5) { still.textContent = `still ${i + 1} of 5`; return; }
      if (approved < 3) { slot.classList.add('flicker'); note.textContent = 'Fewer than three. Betas who do not approve become Deltas.'; }
      setTimeout(() => done({ approved, threatened: approved < 3 }), approved < 3 ? 2500 : 600);
    };
    yes.onclick = () => next(true); no.onclick = () => next(false);
    const off1 = bus.on('reel.liked', () => next(true)), off2 = bus.on('reel.swiped', () => next(false));
    return () => { off1(); off2(); };
  },

  // Perform a reaction on cue. Read from blendshapes later; sim fakes it.
  Gamma(slot, bus, done) {
    const cues = ['SMILE', 'SHOCK', 'DISGUST', 'DELIGHT'];
    let i = 0; const marks = [];
    const cue = h('div', 'box cue', cues[0]);
    const coach = h('p', 'note', 'Bigger. Again. Mean it.');
    const btns = h('div', 'row');
    const hit = h('button', '', 'Sim: reacted'), miss = h('button', '', 'Sim: missed');
    btns.append(hit, miss);
    slot.append(cue, coach, btns);
    let t = setTimeout(() => step(false), 5000);
    const step = (ok) => {
      clearTimeout(t); marks.push(ok ? 'held' : 'faked');
      cue.textContent = `${cues[i]}: ${ok ? 'held' : 'FAKED'}`;
      i++;
      if (i >= cues.length) return setTimeout(() => done({ marks, shown: false }), 1200);
      setTimeout(() => { cue.textContent = cues[i]; t = setTimeout(() => step(false), 5000); }, 900);
    };
    hit.onclick = () => step(true); miss.onclick = () => step(false);
    const off = bus.on('face.reaction', (d) => step(!!d.ok));
    return () => { clearTimeout(t); off(); };
  },

  // A 15 s ad. Looking away restarts it, at most twice.
  Delta(slot, bus, done) {
    let left = 15, restarts = 0;
    const ad = h('div', 'box ad', 'AD');
    const bar = h('div', 'bar'), fill = h('i'); bar.append(fill);
    const look = h('button', '', 'Sim: look away');
    const note = h('p', 'note', 'Watch to the end.');
    slot.append(ad, bar, look, note);
    const tick = setInterval(() => {
      left -= 0.25; fill.style.width = `${(1 - left / 15) * 100}%`;
      if (left <= 0) { clearInterval(tick); done({ restarts }); }
    }, 250);
    const away = () => {
      if (restarts >= 2) { note.textContent = 'Noted. Continue.'; return; }
      restarts++; left = 15; note.textContent = `You looked away. Again. (${restarts} of 2)`;
    };
    look.onclick = away;
    const off = bus.on('gaze.away', away);
    return () => { clearInterval(tick); off(); };
  },

  // Hold still 10 s while frames climb, then a grid of identical faces.
  Epsilon(slot, bus, done) {
    let held = 0, frames = 0;
    const count = h('div', 'box frames', 'frames collected: 0');
    const move = h('button', '', 'Sim: moved');
    const note = h('p', 'note', 'Hold still. For training.');
    slot.append(count, move, note);
    const tick = setInterval(() => {
      held += 0.25; frames += 7 + Math.floor(Math.random() * 5);
      count.textContent = `frames collected: ${frames}`;
      if (held >= 10) {
        clearInterval(tick);
        count.className = 'grid'; count.textContent = '';
        for (let i = 0; i < 24; i++) count.append(h('div', 'box mini', 'E'));
        note.textContent = 'KEPT: NONE (THIS WAS A DEMONSTRATION)';
        setTimeout(() => done({ frames, kept: 0 }), 2500);
      }
    }, 250);
    const moved = () => { held = 0; note.textContent = 'You moved. Again.'; };
    move.onclick = moved;
    const off = bus.on('face.moved', moved);
    return () => { clearInterval(tick); off(); };
  },
};
