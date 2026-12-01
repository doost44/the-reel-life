// The ?sim panel: stands in for the cameras, the phone and the arcade buttons,
// so a whole visit can be run on any laptop. Also scripted fake visitors.
import { VISITORS } from './visitors.js';
import { ORDER } from './stages.js';

const CATS = ['Food', 'Beauty / fashion', 'Money / luxury', 'Comedy / memes', 'Pets / cute', 'Fitness / sport', 'Outrage / news', 'Travel / scenery', 'Music / dance'];

export function mountSim(root, bus, visit, opts) {
  root.innerHTML = `
    <h3>Sim panel</h3>
    <section><b>Camera</b><div class="row"><button class="cam">Use webcam</button><span class="camstat">off</span></div>
      <div class="row"><button data-e="person.seen">Person sits</button><button data-e="person.gone">Person leaves</button></div></section>
    <section><b>Phone platform</b><div class="row"><button data-e="phone.placed">Place phone</button><button data-e="phone.lifted">Lift phone</button></div></section>
    <section class="phone"><b>Phone (reels)</b>
      <div class="reel"><span class="cat">-</span><span class="secs">0.0 s</span><span class="liked"></span></div>
      <div class="row"><button class="like">LIKE (L)</button><button class="swipe">Swipe (space)</button></div></section>
    <section><b>Arcade</b><div class="row"><button class="stop">STOP (S)</button></div></section>
    <section><b>Face tracker</b><div class="row"><button data-turn="left">Look left (←)</button><button data-turn="right">Look right (→)</button><button class="moved">Moved</button></div></section>
    <section><b>Fake visitor</b><div class="row">${Object.keys(VISITORS).map((c) => `<button data-v="${c}">${c}</button>`).join('')}</div></section>
    <section><b>Jump to stage</b><select class="jump">${ORDER.map((s) => `<option>${s}</option>`).join('')}</select></section>
    <section><b>Options</b><label><input type="checkbox" class="voice"> Voice</label>
      <label>Speed <select class="speed"><option>1</option><option>2</option><option>4</option></select>x</label></section>
    <section><b>Now</b><div class="now"></div></section>
    <section><b>Events</b><ol class="log"></ol></section>`;
  const $ = (s) => root.querySelector(s);
  root.querySelectorAll('[data-e]').forEach((b) => { b.onclick = () => bus.emit(b.dataset.e); });

  // The phone: one reel at a time, timed from when it appeared.
  let reel = null;
  const newReel = () => { reel = { start: performance.now(), liked: false, category: CATS[Math.floor(Math.random() * CATS.length)] }; $('.cat').textContent = reel.category; $('.liked').textContent = ''; };
  newReel();
  setInterval(() => { $('.secs').textContent = `${((performance.now() - reel.start) / 1000).toFixed(1)} s`; }, 100);
  const like = () => { reel.liked = true; $('.liked').textContent = '♥'; bus.emit('reel.liked', { category: reel.category }); };
  const swipe = () => {
    bus.emit('reel.ended', { watched: (performance.now() - reel.start) / 1000, liked: reel.liked, category: reel.category });
    bus.emit('reel.swiped'); newReel();
  };
  $('.like').onclick = like; $('.swipe').onclick = swipe;
  $('.stop').onclick = () => bus.emit('stop');
  $('.cam').onclick = () => opts.eye?.start();
  bus.on('eye.status', ({ status }) => { $('.camstat').textContent = status; $('.cam').disabled = status === 'on' || status === 'starting'; });
  root.querySelectorAll('[data-turn]').forEach((b) => { b.onclick = () => bus.emit('head.turn', { dir: b.dataset.turn }); });
  $('.moved').onclick = () => bus.emit('face.moved');
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
    if (e.key === 'l' || e.key === 'L') like();
    else if (e.key === ' ') { e.preventDefault(); swipe(); }
  });

  // A scripted visitor: sits, places the phone, scrolls their profile fast.
  // Each one wipes whatever visit is running first, including a fake visitor
  // still scrolling, so picking another always starts clean.
  let pending = [];
  const later = (fn, ms) => pending.push(setTimeout(fn, ms));
  root.querySelectorAll('[data-v]').forEach((b) => {
    b.onclick = () => {
      pending.forEach(clearTimeout); pending = [];
      bus.emit('force', { stage: 'reset' });
      bus.emit('force', { stage: 'idle' });
      bus.emit('person.seen');
      later(() => bus.emit('phone.placed'), 600);
      VISITORS[b.dataset.v].forEach((r, i) => later(() => bus.emit('reel.ended', r), 900 + i * 90));
    };
  });
  $('.jump').onchange = (e) => bus.emit('force', { stage: e.target.value });
  // the options stick (opts.settings, saved in this browser); voice starts on
  const set = opts.settings ?? { voice: opts.screen.voice, speed: 1 }, save = opts.saveSettings ?? (() => {});
  $('.voice').checked = !!set.voice; $('.speed').value = String(set.speed ?? 1);
  $('.voice').onchange = (e) => { opts.screen.voice = set.voice = e.target.checked; save(); };
  $('.speed').onchange = (e) => { set.speed = +e.target.value; opts.setSpeed(set.speed); save(); };

  const log = $('.log');
  bus.on('*', (d, type) => {
    if (type === 'guess' || type === 'face.anchor') return;
    const li = document.createElement('li');
    li.textContent = type === 'stage' ? `stage: ${d.stage}` : type + (d && Object.keys(d).length ? ` ${JSON.stringify(d).slice(0, 70)}` : '');
    log.prepend(li);
    while (log.children.length > 40) log.lastChild.remove();
  });
  setInterval(() => {
    const s = visit.snapshot();
    $('.now').textContent = `${s.stage} · ${s.elapsed.toFixed(1)} s · reels ${s.reels} · likes ${s.likes}${s.verdict ? ` · ${s.verdict.caste}` : s.guess ? ` · leaning ${s.guess.caste}` : ''}${s.outcome ? ` → ${s.outcome.to}` : ''}`;
  }, 250);
}
