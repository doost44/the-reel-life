// The visit: one state machine over the 11 stages. It listens to input events
// on the bus, keeps time with the clock it's given, and announces each stage.
// It draws nothing and keeps nothing after the wipe.
import { STAGES, LEAVE, CONDITIONING, TASKS } from './stages.js';
import { sort } from './castes.js';

export class Visit {
  constructor(bus, clock = () => performance.now() / 1000) {
    this.bus = bus;
    this.clock = clock;
    this.reset();
    this.to('idle');
    const on = (t, fn) => bus.on(t, (d) => fn.call(this, d));
    on('person.seen', this.onPersonSeen);
    on('person.gone', () => { this.personAt = null; this.goneAt = this.clock(); });
    on('phone.placed', this.onPhonePlaced);
    on('phone.lifted', () => { this.phoneDown = false; this.liftedAt = this.clock(); });
    on('reel.ended', this.onReel);
    on('reel.liked', this.onLike);
    on('task.done', (d) => { if (this.stage === 'task') { this.taskResult = d; this.to('return'); } });
    on('stop', this.onStop);
    on('force', (d) => this.to(d.stage));
  }

  reset() {
    this.reels = [];          // { watched, liked, category }
    this.current = null;      // the reel on screen: { started, liked, category }
    this.verdict = null;
    this.guess = null;
    this.taskResult = null;
    this.endedBy = null;
    this.phoneDown = false;
    this.liftedAt = null;
    this.goneAt = null;
    this.assessStart = null;
  }

  to(stage) {
    this.stage = stage;
    this.since = this.clock();
    if (stage === 'wipe') this.bus.emit('wipe.begin', { reels: this.reels.length, likes: this.reels.filter((r) => r.liked).length });
    if (stage === 'reset') { this.reset(); this.bus.emit('wipe.done', {}); }
    if (stage === 'assessing') this.assessStart = this.clock();
    if (stage === 'sorted') this.verdict = sort(this.reels);
    this.bus.emit('stage', this.snapshot());
  }

  line() {
    const st = STAGES[this.stage], c = this.verdict?.caste;
    return (st.say || '')
      .replace('{caste}', c ?? '').replace('{line}', c ? CONDITIONING[c] : '').replace('{task}', c ? TASKS[c] : '');
  }

  snapshot() {
    return {
      stage: this.stage, line: this.line(), reels: this.reels.length,
      likes: this.reels.filter((r) => r.liked).length, guess: this.guess, verdict: this.verdict,
      taskResult: this.taskResult, endedBy: this.endedBy, elapsed: this.clock() - this.since,
    };
  }

  onPersonSeen() {
    this.goneAt = null;
    if (this.stage === 'idle') this.to('seen');
  }

  onPhonePlaced() {
    this.phoneDown = true;
    this.liftedAt = null;
    if (this.stage === 'consent' || this.stage === 'seen') this.to('you');
  }

  // A reel finished on the phone (swiped away). category may arrive later as null.
  onReel({ watched, liked = false, category = null }) {
    if (this.stage === 'you') this.to('assessing');
    if (this.stage !== 'assessing') return;
    this.reels.push({ watched, liked, category });
    this.guess = sort(this.reels);
    this.bus.emit('guess', this.guess);
    this.checkFull();
  }

  onLike({ category = null } = {}) {
    if (this.stage === 'you') this.to('assessing');
    if (this.stage === 'assessing') this.bus.emit('claim', { category });
  }

  onStop() {
    if (['idle', 'wipe', 'reset'].includes(this.stage)) return;
    this.endedBy = 'stop';
    this.bus.emit('say', { text: 'Stopped. Nothing kept.' });
    this.to('wipe');
  }

  checkFull() {
    const st = STAGES.assessing;
    const secs = this.clock() - this.assessStart;
    if (this.reels.length >= st.fullAtReels || secs >= st.fullAtSeconds) this.to('sorted');
  }

  // Call often (each frame, or every 250 ms). Moves on by time.
  tick() {
    const now = this.clock(), held = now - this.since, st = STAGES[this.stage];
    const visiting = ['you', 'assessing'].includes(this.stage);
    if (['seen', 'consent'].includes(this.stage) && this.goneAt !== null && now - this.goneAt >= LEAVE.gone) return this.to('idle');
    if (visiting && !this.phoneDown && this.liftedAt !== null && now - this.liftedAt >= LEAVE.lifted) {
      this.endedBy = 'left';
      this.bus.emit('say', { text: 'Leave. You were nearly sorted.' });
      return this.to('wipe');
    }
    if (this.stage === 'seen' && held >= st.hold) return this.to('consent');
    if (this.stage === 'assessing') return this.checkFull();
    if (this.stage === 'task' && held >= st.limit) { this.taskResult = { timedOut: true }; return this.to('return'); }
    const next = { sorted: 'task', return: 'receipt', receipt: 'wipe', wipe: 'reset', reset: 'idle' }[this.stage];
    if (next && held >= st.hold) this.to(next);
  }
}
