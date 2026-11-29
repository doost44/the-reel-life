// Offspring faces: the machine "reproduces" faces from parents, the way
// Galton's composites and forensic reconstructions (and Dewey-Hagborg's
// Stranger Visions) produce a plausible relative rather than a likeness.
//
// Each parent is a picture plus its face points (MediaPipe's 468-point mesh).
// A child's shape is a weighted mix of the parents' aligned shapes; each
// parent's skin is warped onto that shape, evened out, and blended by the same
// weights. Outside the face oval fades to the wall's grey.
//
// Runs in the browser (canvas only). tools/faces/generate.cjs uses it to make
// the wall's stand-ins; the mirror will use it live with the visitor as a parent.

export const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const EYE_L = [33, 133], EYE_R = [362, 263]; // corners of each eye, as seen in the picture (left, right)
export const N = 468;

// Triangles of the face mesh, from MediaPipe's canonical_face_model.obj ("f a/t b/t c/t", 1-based).
export function trianglesFromObj(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('f ')) continue;
    out.push(...line.trim().split(/\s+/).slice(1).map((v) => parseInt(v, 10) - 1));
  }
  return out;
}

// Puts a face into the shared frame: eyes level, at fixed places. points: [x, y, ...] in pixels.
export function align(points, W, H) {
  const mid = (a, b) => [(points[a * 2] + points[b * 2]) / 2, (points[a * 2 + 1] + points[b * 2 + 1]) / 2];
  const [lx, ly] = mid(...EYE_L), [rx, ry] = mid(...EYE_R);
  const src = Math.hypot(rx - lx, ry - ly), dst = 0.28 * W, k = dst / src;
  const ang = -Math.atan2(ry - ly, rx - lx), c = Math.cos(ang) * k, s = Math.sin(ang) * k;
  const cx = (lx + rx) / 2, cy = (ly + ry) / 2, tx = 0.5 * W, ty = 0.42 * H;
  const out = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const x = points[i * 2] - cx, y = points[i * 2 + 1] - cy;
    out[i * 2] = tx + c * x - s * y; out[i * 2 + 1] = ty + s * x + c * y;
  }
  return out;
}

export function mixShapes(shapes, weights) {
  const out = new Float32Array(N * 2);
  shapes.forEach((sh, j) => { for (let i = 0; i < N * 2; i++) out[i] += sh[i] * weights[j]; });
  return out;
}

// Draws one triangle of img (src corners) onto ctx at dst corners: an affine map, clipped.
function triangle(ctx, img, s, d) {
  const [x0, y0, x1, y1, x2, y2] = s, [u0, v0, u1, v1, u2, v2] = d;
  const den = x0 * (y1 - y2) - x1 * (y0 - y2) + x2 * (y0 - y1);
  if (Math.abs(den) < 1e-6) return;
  const a = (u0 * (y1 - y2) - u1 * (y0 - y2) + u2 * (y0 - y1)) / den;
  const b = (v0 * (y1 - y2) - v1 * (y0 - y2) + v2 * (y0 - y1)) / den;
  const c = (x0 * (u1 - u2) - x1 * (u0 - u2) + x2 * (u0 - u1)) / den;
  const dd = (x0 * (v1 - v2) - x1 * (v0 - v2) + x2 * (v0 - v1)) / den;
  const e = (x0 * (y1 * u2 - y2 * u1) - x1 * (y0 * u2 - y2 * u0) + x2 * (y0 * u1 - y1 * u0)) / den;
  const f = (x0 * (y1 * v2 - y2 * v1) - x1 * (y0 * v2 - y2 * v0) + x2 * (y0 * v1 - y1 * v0)) / den;
  // Grow the clip a little past each edge so neighbouring triangles leave no seams.
  const mx = (u0 + u1 + u2) / 3, my = (v0 + v1 + v2) / 3, grow = (x, y) => { const l = Math.hypot(x - mx, y - my) || 1; return [x + ((x - mx) / l) * 0.8, y + ((y - my) / l) * 0.8]; };
  ctx.save();
  ctx.beginPath(); ctx.moveTo(...grow(u0, v0)); ctx.lineTo(...grow(u1, v1)); ctx.lineTo(...grow(u2, v2)); ctx.closePath(); ctx.clip();
  ctx.setTransform(a, b, c, dd, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

// Warps img (whose face points are src, in its own pixels) onto the shape dst.
export function warp(img, src, dst, tris, W, H) {
  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d');
  for (let t = 0; t < tris.length; t += 3) {
    const [i, j, k] = [tris[t], tris[t + 1], tris[t + 2]];
    triangle(ctx, img,
      [src[i * 2], src[i * 2 + 1], src[j * 2], src[j * 2 + 1], src[k * 2], src[k * 2 + 1]],
      [dst[i * 2], dst[i * 2 + 1], dst[j * 2], dst[j * 2 + 1], dst[k * 2], dst[k * 2 + 1]]);
  }
  return cv;
}

// The face oval of a shape as a soft mask (0-1 per pixel).
function ovalMask(shape, W, H, feather) {
  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d');
  ctx.filter = `blur(${feather}px)`;
  ctx.fillStyle = '#fff';
  let cx = 0, cy = 0;
  for (const i of OVAL) { cx += shape[i * 2] / OVAL.length; cy += shape[i * 2 + 1] / OVAL.length; }
  const k = 0.94; // inside the mesh's edge, so the fade never reaches past it
  ctx.beginPath();
  OVAL.forEach((i, n) => (n ? ctx.lineTo : ctx.moveTo).call(ctx, cx + (shape[i * 2] - cx) * k, cy + (shape[i * 2 + 1] - cy) * k));
  ctx.closePath(); ctx.fill();
  const d = ctx.getImageData(0, 0, W, H).data, m = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) m[p] = d[p * 4 + 3] / 255;
  return m;
}

// Greyscale, with the face's brightness and contrast evened out, so old prints mix.
// Also returns how much of each pixel the warp covered (0 outside the mesh).
function grey(cv, mask, W, H, target = { mean: 118, sd: 42 }) {
  const d = cv.getContext('2d').getImageData(0, 0, W, H).data, g = new Float32Array(W * H), cover = new Float32Array(W * H);
  let sum = 0, sq = 0, n = 0;
  for (let p = 0; p < W * H; p++) {
    cover[p] = d[p * 4 + 3] / 255;
    g[p] = cover[p] ? (0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2]) / cover[p] : 0;
    if (mask[p] > 0.9 && cover[p] > 0.99) { sum += g[p]; sq += g[p] * g[p]; n++; }
  }
  const mean = sum / n, sd = Math.sqrt(Math.max(1, sq / n - mean * mean));
  for (let p = 0; p < W * H; p++) g[p] = (g[p] - mean) * (target.sd / sd) + target.mean;
  return { g, cover };
}

// A child of the parents. parents: [{ img, points (pixels, 468*2) }]; weights sum to 1.
// shapeWeights (optional) lets the shape come from different parents than the skin.
export function offspring({ parents, weights, shapeWeights = weights, tris, W = 300, H = 375, bg = 34, feather = 14 }) {
  const shapes = parents.map((p) => align(p.points, W, H));
  const child = mixShapes(shapes, shapeWeights);
  const mask = ovalMask(child, W, H, feather);
  const acc = new Float32Array(W * H), wsum = new Float32Array(W * H);
  parents.forEach((p, j) => {
    if (!weights[j]) return;
    const { g, cover } = grey(warp(p.img, p.points, child, tris, W, H), mask, W, H);
    for (let q = 0; q < W * H; q++) { acc[q] += g[q] * weights[j] * cover[q]; wsum[q] += weights[j] * cover[q]; }
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const out = new OffscreenCanvas(W, H), ctx = out.getContext('2d'), im = ctx.createImageData(W, H);
  for (let q = 0; q < W * H; q++) {
    const m = mask[q] * Math.min(1, wsum[q] / total), face = wsum[q] ? acc[q] / wsum[q] : bg;
    const v = Math.max(0, Math.min(255, face * m + bg * (1 - m)));
    im.data[q * 4] = im.data[q * 4 + 1] = im.data[q * 4 + 2] = v; im.data[q * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return { canvas: out, shape: child };
}
