// The wall: a Training Humans-style grid of faces filed under the five castes, for
// the room. It follows the visit's stage snapshots: your tile drops into your
// caste's column at the verdict, moves down (or is struck as Invalid) at the proof,
// and stays after the wipe as the machine's drawing of you (Charlie, Nov 28), taking
// the place of one stand-in (the offspring faces made from the thinkers, tools/faces),
// until the show ends. A visit ended by STOP,
// or left before the test, keeps nothing.
import { CASTES } from './castes.js';
import { CONFIG } from './config.js';

export class Wall {
  constructor(root, bus) {
    this.root = root;
    root.classList.add('wall');
    root.innerHTML = `<div class="wall-cols">${CASTES.map((c) => `
      <section class="wall-col" data-c="${c}"><h4>${c.toUpperCase()}</h4><div class="tiles">${
        Array.from({ length: CONFIG.wallColumns[c] }, (_, i) => `<div class="tile pic"><b style="background-image:url(${CONFIG.faces}/wall/${c}-${String(i + 1).padStart(2, '0')}.png)"></b><span>${c[0]}-${String(i + 1).padStart(2, '0')}</span></div>`).join('')
      }</div></section>`).join('')}</div>
      <div class="wall-invalid"><h4>INVALID</h4><div class="tiles"></div></div>`;
    this.you = null; this.sketch = null; this.outcome = null; this.count = 0;
    bus.on('stage', (s) => this.onStage(s));
    bus.on('face.kept', ({ url }) => { this.sketch = url; this.show(); });
  }

  place(caste, invalid = false) {
    if (!this.you) {
      this.you = document.createElement('div');
      this.you.className = 'tile you';
      this.you.innerHTML = '<b></b><span>YOU</span>';
    }
    const target = invalid ? this.root.querySelector('.wall-invalid .tiles') : this.root.querySelector(`.wall-col[data-c="${caste}"] .tiles`);
    target.prepend(this.you);
    this.show();
    this.you.classList.toggle('struck', invalid);
    this.you.querySelector('span').textContent = invalid ? 'INVALID' : 'YOU';
  }

  // Your tile shows the machine's picture of you as soon as there is one.
  show() {
    if (!this.you || !this.sketch) return;
    this.you.classList.add('pic');
    this.you.querySelector('b').style.backgroundImage = `url(${this.sketch})`;
  }

  remove() {
    if (!this.you) return;
    const t = this.you; this.you = null;
    t.classList.add('leaving');
    setTimeout(() => t.remove(), 1200);
  }

  // The visitor stays, as the machine drew them, in place of a synthetic face.
  keep() {
    const t = this.you; this.you = null;
    const tiles = t.parentNode;
    t.classList.remove('you'); t.classList.add('kept', 'pic');
    t.querySelector('span').textContent = `V-${String(++this.count).padStart(2, '0')}`;
    if (this.sketch) t.querySelector('b').style.backgroundImage = `url(${this.sketch})`;
    const stand = [...tiles.querySelectorAll('.tile:not(.kept)')].pop();
    if (stand) stand.remove();
    const kept = tiles.querySelectorAll('.tile.kept');
    if (!stand && kept.length > 20) kept[kept.length - 1].remove(); // the Invalid strip keeps the latest 20
  }

  onStage(s) {
    if (s.stage === 'sorted') { this.outcome = null; this.place(s.verdict.caste); }
    if (s.stage === 'proof' && s.outcome) { this.outcome = s.outcome; this.place(s.outcome.to, s.outcome.to === 'Invalid'); }
    if (s.stage === 'wipe' && this.you) (this.outcome && s.endedBy !== 'stop' ? this.keep() : this.remove());
    if (s.stage === 'idle' && this.you) this.remove();
    if (['reset', 'idle'].includes(s.stage)) this.sketch = null;
  }
}
