// The exhibit screen in grey boxes. Listens to 'stage' and 'guess' and lays out
// the slots each stage uses: face pane, caption, running guess, task, receipt.
import { FACE_BLEND, CASTES } from './castes.js';
import { TASK_UI } from './tasks.js';

const $ = (sel, root = document) => root.querySelector(sel);

export class Screen {
  constructor(root, bus, { voice = false } = {}) {
    this.root = root; this.bus = bus; this.voice = voice; this.unmount = null; this.last = null;
    root.innerHTML = `
      <div class="stage-tag"></div>
      <div class="face">
        <div class="pane you"><span>YOUR FACE<br><small>live camera</small></span></div>
        <div class="pane template"><span>CASTE TEMPLATE<br><small class="tname">none</small></span></div>
        <div class="blend"><span>you</span><div class="meter"><i></i></div><span>template</span><b class="bval">0%</b></div>
      </div>
      <div class="guess hidden"><div class="ladder">${CASTES.map((c) => `<span data-c="${c}">${c}</span>`).join('')}</div><small class="gwhy"></small></div>
      <div class="task hidden"><div class="task-head"><b class="task-name"></b><span class="task-clock"></span></div><div class="task-slot"></div></div>
      <div class="receipt hidden"></div>
      <p class="caption"></p>`;
    bus.on('stage', (s) => this.onStage(s));
    bus.on('guess', (g) => this.onGuess(g));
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
    $('.template', this.root).style.opacity = 0.15 + 0.85 * v;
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
    $('.stage-tag', r).textContent = s.stage.toUpperCase();
    if (s.line) this.say(s.line);
    const show = (sel, on) => $(sel, r).classList.toggle('hidden', !on);
    show('.face', !['idle', 'reset'].includes(s.stage));
    show('.guess', s.stage === 'assessing' && !!s.guess);
    show('.task', s.stage === 'task');
    show('.receipt', s.stage === 'receipt');
    if (['idle', 'seen', 'consent', 'you'].includes(s.stage)) this.setBlend(0, null);
    if (s.stage === 'sorted' || s.stage === 'return') this.setBlend(FACE_BLEND[s.verdict.caste], s.verdict.caste);
    if (s.stage === 'wipe') this.setBlend(0, null);
    if (s.stage !== 'task' && this.unmount) { this.unmount(); this.unmount = null; clearInterval(this.clock); }
    if (s.stage === 'task') this.mountTask(s.verdict.caste);
    if (s.stage === 'receipt') this.receipt(s);
    this.last = s;
  }

  mountTask(caste) {
    const slot = $('.task-slot', this.root); slot.innerHTML = ''; slot.className = 'task-slot';
    $('.task-name', this.root).textContent = `${caste} task`;
    let left = 30;
    const c = $('.task-clock', this.root); c.textContent = '30 s';
    this.clock = setInterval(() => { left--; c.textContent = `${Math.max(left, 0)} s`; }, 1000);
    this.unmount = TASK_UI[caste](slot, this.bus, (result) => this.bus.emit('task.done', result));
  }

  receipt(s) {
    const v = s.verdict, sig = v.signals, t = s.taskResult ?? {};
    const pct = (x) => `${Math.round(x * 100)}%`;
    const taskLine = {
      Alpha: () => `PROMOTED: FACE ${t.promoted ?? '-'} (OVERRULED)`,
      Beta: () => `APPROVED: ${t.approved ?? 0} OF 5${t.threatened ? ' (WARNED)' : ''}`,
      Gamma: () => `REACTIONS: ${(t.marks ?? []).join(', ') || 'NONE'}. NEVER SHOWN`,
      Delta: () => `AD WATCHED. RESTARTS: ${t.restarts ?? 0}`,
      Epsilon: () => `FRAMES: ${t.frames ?? 0}. KEPT: NONE (THIS WAS A DEMONSTRATION)`,
    }[v.caste];
    $('.receipt', this.root).innerHTML = `
      <b>RECEIPT</b>
      <div>CASTE: ${v.caste.toUpperCase()}${v.nudged ? ` (MOVED ${v.nudged < 0 ? 'UP' : 'DOWN'} FOR WHAT YOU WATCHED)` : ''}</div>
      <div>BECAUSE: ${v.why.toUpperCase()}</div>
      <div>REELS: ${sig.reels} · LIKES: ${sig.likes} · TYPICAL WATCH: ${sig.dwell.toFixed(1)} S · SKIPPED: ${pct(sig.skipRate)}</div>
      <div>FACE KEPT: ${pct(1 - FACE_BLEND[v.caste])}</div>
      <div>${t.timedOut ? 'TASK: OUT OF TIME' : taskLine()}</div>
      <div>STORED: NOTHING</div>`;
  }
}
