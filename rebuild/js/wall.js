// The wall: a Training Humans-style grid of faces filed under the five castes, for
// the room. It follows the visit's stage snapshots: your tile drops into your
// caste's column at the verdict, moves down (or is struck as Invalid) at the proof,
// and is pulled out at the wipe. The other faces are synthetic stand-ins.
import { CASTES } from './castes.js';
import { CONFIG } from './config.js';

export class Wall {
  constructor(root, bus) {
    this.root = root;
    root.classList.add('wall');
    root.innerHTML = `<div class="wall-cols">${CASTES.map((c) => `
      <section class="wall-col" data-c="${c}"><h4>${c.toUpperCase()}</h4><div class="tiles">${
        Array.from({ length: CONFIG.wallColumns[c] }, (_, i) => `<div class="tile"><b></b><span>${c[0]}-${String(i + 1).padStart(2, '0')}</span></div>`).join('')
      }</div></section>`).join('')}</div>
      <div class="wall-invalid"><h4>INVALID</h4><div class="tiles"></div></div>`;
    this.you = null;
    bus.on('stage', (s) => this.onStage(s));
  }

  place(caste, invalid = false) {
    if (!this.you) {
      this.you = document.createElement('div');
      this.you.className = 'tile you';
      this.you.innerHTML = '<b></b><span>YOU</span>';
    }
    const target = invalid ? this.root.querySelector('.wall-invalid .tiles') : this.root.querySelector(`.wall-col[data-c="${caste}"] .tiles`);
    target.prepend(this.you);
    this.you.classList.toggle('struck', invalid);
    this.you.querySelector('span').textContent = invalid ? 'INVALID' : 'YOU';
  }

  remove() {
    if (!this.you) return;
    const t = this.you; this.you = null;
    t.classList.add('leaving');
    setTimeout(() => t.remove(), 1200);
  }

  onStage(s) {
    if (s.stage === 'sorted') this.place(s.verdict.caste);
    if (s.stage === 'proof' && s.outcome) this.place(s.outcome.to, s.outcome.to === 'Invalid');
    if (['wipe', 'idle'].includes(s.stage)) this.remove();
  }
}
