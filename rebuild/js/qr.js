// The take-home: the profile packed into a link (after the #), drawn as a QR code.
// Nothing is sent or stored; the only copy is the one the visitor scans.
import qrcode from './vendor/qrcode.js';

const b64url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function profilePayload(snapshot) {
  const v = snapshot.verdict, o = snapshot.outcome, s = v.signals;
  return {
    v: 1, c: v.caste, t: o?.to ?? v.caste, ok: o ? (o.passed ? 1 : 0) : null, p: o?.proof ?? '', w: v.why,
    n: s.reels, l: s.likes, d: +s.dwell.toFixed(1), k: Math.round(s.skipRate * 100), f: Math.round(s.focus * 100),
  };
}

// mini (optional): the visitor's face, packed small (miniface.js), after a '.'
// still (optional): the id of the wall's picture of them, kept on the exhibit's laptop (?p=)
export function profileLink(snapshot, base, mini = null, still = null) {
  return `${base}${still ? `?p=${still}` : ''}#${b64url(JSON.stringify(profilePayload(snapshot)))}${mini ? `.${mini}` : ''}`;
}

// Level L: the code is shown on a screen, not printed, so it needs little repair, and the
// face in the link (miniface.js) keeps it to version 19 or so. A 4-module white border
// (scanners need it). QR_PX: screen pixels per module, so the box grows with the code.
export const QR_PX = 4; // tested: reads blurred, tilted and at 0.6x (OpenCV WeChat), better than the old 132 px code
export function qrSvg(text) {
  const q = qrcode(0, 'L');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
}
export const qrCells = (svg) => Number(/viewBox="0 0 (\d+)/.exec(svg)?.[1] ?? 0) / 4; // modules, border included
