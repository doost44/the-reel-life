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

export function profileLink(snapshot, base) {
  return `${base}#${b64url(JSON.stringify(profilePayload(snapshot)))}`;
}

export function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
