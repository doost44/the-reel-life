// The visitor's face, small enough to travel in the take-home link (Charlie, Nov 30): about
// 150 of the wall face's points (its outline and features, 1 byte per coordinate) and 48
// colours from its skin (5 bits per channel). No server: the phone redraws it from the link
// as a face of dots. Shared by the exhibit (packFace) and profile.html (unpackFace, drawFace),
// so it imports nothing.
export const PIC_W = 300, PIC_H = 375; // the wall faces' picture frame

const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const FEATURES = [
  33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,          // left eye
  263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,       // right eye
  70, 63, 105, 66, 107, 55, 65, 52, 53, 46, 300, 293, 334, 296, 336, 285, 295, 282, 283, 276, // brows
  1, 2, 4, 5, 6, 19, 98, 327, 168, 197, 195, 64, 294, 48, 278,                          // nose
  61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, // lips, outer
  78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 191, 80, 81, 82, 13, 312, 311, 310, 415, // lips, inner
  151, 9, 108, 337, 50, 280, 205, 425, 117, 346, 187, 411, 199,                         // forehead, cheeks, chin
];
export const MINI = [...OVAL, ...FEATURES];
// where the colours are read: skin all over, and the eyes, brows, nostrils and lips
export const TINT = [10, 151, 9, 108, 337, 50, 280, 205, 425, 117, 346, 187, 411, 152, 199, 234, 454, 4, 1, 98, 327, 6,
  159, 145, 386, 374, 33, 133, 362, 263, 105, 66, 334, 296, 70, 300, 13, 14, 0, 17, 61, 291, 37, 267, 84, 314, 132, 361];
const VERSION = 1;

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => { const b = s.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b + '==='.slice((b.length + 3) % 4)), (c) => c.charCodeAt(0)); };

// shape: 468 x 2 pixels in the picture frame; pix: { d (RGBA bytes), w, h } of the face's picture.
export function packFace(shape, pix) {
  const out = new Uint8Array(1 + MINI.length * 2 + TINT.length * 2);
  out[0] = VERSION;
  const q = (v, max) => Math.max(0, Math.min(255, Math.round((v / max) * 255)));
  MINI.forEach((i, k) => { out[1 + k * 2] = q(shape[i * 2], PIC_W); out[2 + k * 2] = q(shape[i * 2 + 1], PIC_H); });
  const at = 1 + MINI.length * 2;
  TINT.forEach((i, k) => {
    // the average of a small patch, so one stray pixel doesn't colour a whole region
    const cx = Math.round((shape[i * 2] / PIC_W) * pix.w), cy = Math.round((shape[i * 2 + 1] / PIC_H) * pix.h), s = [0, 0, 0];
    let n = 0;
    for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) {
      if (x < 0 || y < 0 || x >= pix.w || y >= pix.h) continue;
      const p = (y * pix.w + x) * 4; s[0] += pix.d[p]; s[1] += pix.d[p + 1]; s[2] += pix.d[p + 2]; n++;
    }
    const [r, g, b] = s.map((v) => Math.min(31, Math.round(v / Math.max(1, n) / 255 * 31)));
    const v = (r << 10) | (g << 5) | b;
    out[at + k * 2] = v >> 8; out[at + k * 2 + 1] = v & 255;
  });
  return b64url(out);
}

export function unpackFace(text) {
  const b = unb64(text);
  if (b[0] !== VERSION || b.length < 1 + MINI.length * 2 + TINT.length * 2) return null;
  const pts = new Map(MINI.map((i, k) => [i, [(b[1 + k * 2] / 255) * PIC_W, (b[2 + k * 2] / 255) * PIC_H]]));
  const at = 1 + MINI.length * 2;
  const cols = TINT.map((i, k) => {
    const v = (b[at + k * 2] << 8) | b[at + k * 2 + 1];
    return { at: pts.get(i), rgb: [(v >> 10) & 31, (v >> 5) & 31, v & 31].map((c) => Math.round((c / 31) * 255)) };
  });
  return { pts, cols };
}

// The face as dots: the oval filled with dots, each coloured from the nearest samples.
export function drawFace(canvas, face, { bg = '#eeeeee', step = 2.4, dot = 1.35 } = {}) {
  const W = (canvas.width = PIC_W), H = (canvas.height = PIC_H), g = canvas.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const oval = new Path2D();
  OVAL.forEach((i, n) => { const [x, y] = face.pts.get(i); n ? oval.lineTo(x, y) : oval.moveTo(x, y); });
  oval.closePath();
  let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    const px = x + (r() - 0.5) * step, py = y + (r() - 0.5) * step;
    if (!g.isPointInPath(oval, px, py)) continue;
    // the nearest samples, weighted by closeness
    const near = face.cols.map((c) => [(c.at[0] - px) ** 2 + (c.at[1] - py) ** 2, c.rgb]).sort((a, b) => a[0] - b[0]).slice(0, 5);
    let w = 0; const col = [0, 0, 0];
    for (const [d, rgb] of near) { const k = 1 / (d + 30); w += k; for (let c = 0; c < 3; c++) col[c] += rgb[c] * k; }
    g.fillStyle = `rgba(${col.map((c) => Math.round(c / w)).join(',')},0.95)`;
    g.beginPath(); g.arc(px, py, dot * (0.7 + r() * 0.6), 0, 6.2832); g.fill();
  }
}
