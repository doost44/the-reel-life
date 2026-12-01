// The mirror, in grey boxes: the visitor's own screen. The face pane is the
// system's perception of you: it drifts toward a caste template while the machine
// guesses (Engage), settles at the verdict (Result), holds or slips further after
// the test (Proof), and returns to you at the wipe, where the take-home QR shows.
import { FACE_BLEND, CASTES } from './castes.js';
import { TESTS_UI } from './tests.js';
import { CONFIG, WALL_FACES } from './config.js';
import { profileLink, qrSvg, qrCells, QR_PX } from './qr.js';


const $ = (sel, root = document) => root.querySelector(sel);
const ACT = { idle: '', seen: 'ENGAGE', consent: 'ENGAGE', you: 'ENGAGE', assessing: 'ENGAGE', sorted: 'RESULT', task: 'PROOF', proof: 'PROOF', wipe: 'WIPE', reset: '' };

export class Screen {
  constructor(root, bus, { voice = false, profileBase = CONFIG.profileBase, previewBase = null, eye = null } = {}) {
    this.root = root; this.bus = bus; this.voice = voice; this.profileBase = profileBase; this.previewBase = previewBase; this.eye = eye;
    this.unmount = null; this.last = null;
    root.innerHTML = `
      <div class="stage-tag"></div>
      <div class="face">
        <div class="pane you"><span>YOUR FACE<br><small>live camera</small></span></div>
        <div class="pane template"><span>CASTE TEMPLATE<br><small class="tname">none</small></span></div>
        <div class="facebox"></div>
        <div class="blend"><span>you</span><div class="meter"><i></i></div><span>template</span><b class="bval">0%</b></div>
      </div>
      <div class="guess hidden"><div class="ladder">${CASTES.map((c) => `<span data-c="${c}">${c}</span>`).join('')}</div><small class="gwhy"></small></div>
      <div class="task hidden"><div class="task-head"><b class="task-name"></b><span class="task-clock"></span></div><div class="task-slot"></div></div>
      <div class="proof hidden"></div>
      <div class="takeaway hidden"><div class="qr"></div><div><b>Take your profile.</b><br>Your data is deleted.<br>The wall keeps you as I saw you.<br><a class="plink" target="_blank" rel="noopener">open link</a></div></div>
      <p class="caption"></p>`;
    eye?.attach($('.pane.you', root), $('.facebox', root));
    bus.on('stage', (s) => this.onStage(s));
    bus.on('guess', (g) => this.onGuess(g));
    // the small copy of the wall's face, for the take-home link (miniface.js)
    bus.on('face.kept', ({ mini = null, still = null }) => { this.mini = mini; if (still) this.keepStill(still); });
    bus.on('stage', (s) => {
      if (s.stage === 'wipe' && s.endedBy === 'erase') this.dropStill(); // erased: the phone's copy goes too
      if (s.stage === 'idle') { this.mini = null; this.still = null; }
    });
    // The take-home page from this laptop (tools/serve.py), so a phone on the same Wi-Fi gets
    // the very face the wall shows (Charlie, Nov 30). Without that server, the public page.
    this.lanBase = null;
    fetch('/api/lan').then((r) => (r.ok ? r.json() : null)).then((l) => { if (l?.ip) this.lanBase = `http://${l.ip}:${l.port}${location.pathname.replace(/[^/]*$/, '')}profile.html`; }).catch(() => {});
    bus.on('say', ({ text }) => this.say(text));
  }

  say(text) {
    $('.caption', this.root).textContent = text;
    if (this.voice && text && 'speechSynthesis' in window) {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.rate = 0.85; u.pitch = 0.6;
      speechSynthesis.speak(u);
    }
  }

  setBlend(v, caste) {
    this.eye?.morph?.(caste, v); // the face as points, when it's on (cloud.js)
    const t = $('.template', this.root);
    t.style.opacity = caste ? v : 0.15;
    t.style.backgroundImage = caste ? `url(${CONFIG.faces}/templates/${caste}.png)` : '';
    t.classList.toggle('has-face', !!caste);
    $('.meter i', this.root).style.width = `${v * 100}%`;
    $('.bval', this.root).textContent = `${Math.round(v * 100)}%`;
    $('.tname', this.root).textContent = caste ?? 'none';
  }

  onGuess(g) {
    const box = $('.guess', this.root);
    box.classList.remove('hidden');
    box.querySelectorAll('span').forEach((s) => {
      s.classList.toggle('on', s.dataset.c === g.caste);
      s.classList.toggle('near', g.close && s.dataset.c === g.runnerUp);
    });
    $('.gwhy', this.root).textContent = `${g.why}${g.close ? `, close to ${g.runnerUp}` : ''}`;
    // Own face first, shifting toward the guessed caste as reels add up.
    const progress = Math.min(g.signals.reels / 30, 1);
    this.setBlend(FACE_BLEND[g.caste] * progress, g.caste);
  }

  onStage(s) {
    const r = this.root;
    r.dataset.stage = s.stage;
    r.dataset.outcome = s.outcome ? (s.outcome.to === 'Invalid' ? 'invalid' : s.outcome.passed ? 'pass' : 'down') : '';
    $('.stage-tag', r).textContent = s.stage === 'task' ? 'PROOF · TEST' : ACT[s.stage];
    if (s.line) this.say(s.line);
    const show = (sel, on) => $(sel, r).classList.toggle('hidden', !on);
    show('.face', !['idle', 'reset'].includes(s.stage));
    show('.guess', s.stage === 'assessing' && !!s.guess);
    show('.task', s.stage === 'task');
    show('.proof', s.stage === 'proof');
    show('.caption', s.stage !== 'proof'); // the proof panel carries the spoken line
    show('.takeaway', s.stage === 'wipe' && !!s.outcome && (!s.endedBy || s.endedBy === 'erase')); // STOP keeps nothing, gives nothing; erasing the wall face still gives the profile
    if (['idle', 'seen', 'consent', 'you', 'wipe'].includes(s.stage)) this.setBlend(0, null);
    if (['sorted', 'task'].includes(s.stage)) this.setBlend(FACE_BLEND[s.verdict.caste], s.verdict.caste);
    if (s.stage === 'proof' && s.outcome) this.setBlend(FACE_BLEND[s.outcome.to], s.outcome.to);
    if (s.stage !== 'task' && this.unmount) { this.unmount(); this.unmount = null; clearInterval(this.clock); }
    if (s.stage === 'task') this.mountTest(s);
    if (s.stage === 'proof' && s.outcome) this.proof(s.outcome);
    if (s.stage === 'wipe' && s.outcome && !s.endedBy) this.takeaway(s);
    this.last = s;
  }

  mountTest(s) {
    const caste = s.verdict.caste;
    const slot = $('.task-slot', this.root); slot.innerHTML = '';
    $('.task-name', this.root).textContent = `${caste} test`;
    let left = 30;
    const c = $('.task-clock', this.root); c.textContent = '30 s';
    this.clock = setInterval(() => { left--; c.textContent = `${Math.max(left, 0)} s`; }, 1000);
    const ctx = { favourite: s.favourite ?? 'your favourite', wallFaces: WALL_FACES, frames: this.eye?.frames() ?? [], resting: this.eye?.resting() ?? null };
    this.unmount = TESTS_UI[caste](slot, this.bus, (result) => this.bus.emit('task.done', result), ctx);
  }

  proof(o) {
    const verdict = o.passed ? `${o.to.toUpperCase()} CONFIRMED` : o.to === 'Invalid' ? 'INVALID. PLEASE LEAVE.' : `MOVED DOWN: ${o.from.toUpperCase()} TO ${o.to.toUpperCase()}`;
    $('.proof', this.root).innerHTML = `<small>PROOF</small><p></p><b></b>`;
    $('.proof p', this.root).textContent = o.proof;
    $('.proof b', this.root).textContent = verdict;
  }

  takeaway(s) {
    this.lastTake = s;
    const id = this.still?.id ?? null;
    const link = this.lanBase ? profileLink(s, this.lanBase, this.mini, id) : profileLink(s, this.profileBase, this.mini);
    const svg = qrSvg(link), box = $('.takeaway .qr', this.root), px = `${Math.max(132, Math.round(qrCells(svg) * QR_PX))}px`;
    box.innerHTML = svg; box.style.width = box.style.height = px; // big enough to scan, whatever the link holds
    $('.plink', this.root).href = this.lanBase ? link : this.previewBase ? profileLink(s, this.previewBase, this.mini) : link;
  }

  // The wall's face of the visitor, as a picture on this laptop for their phone (serve.py keeps
  // it under an unguessable id). A newer one (the proof's) replaces the verdict's.
  keepStill(dataUrl) {
    const before = this.still;
    const job = this.still = { id: null };
    fetch(dataUrl).then((r) => r.blob())
      .then((b) => fetch('/api/portrait', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: b }))
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!res?.id) return;
        job.id = res.id;
        if (this.still !== job) return this.dropStill(job); // replaced meanwhile
        if (before?.id) this.dropStill(before);
        if (this.last?.stage === 'wipe' && this.lastTake && !this.last.endedBy) this.takeaway(this.lastTake); // the QR now carries it
      })
      .catch(() => {});
  }

  dropStill(job = this.still) {
    if (job === this.still) this.still = null;
    if (job?.id) fetch(`/api/portrait/${job.id}/delete`, { method: 'POST' }).catch(() => {});
  }
}
