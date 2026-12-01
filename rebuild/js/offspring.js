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

// The canonical face's vertices (468 x 3), turned into picture axes: x right, y down, z away.
export function verticesFromObj(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('v ')) continue;
    const [x, y, z] = line.trim().split(/\s+/).slice(1).map(Number);
    out.push(x, -y, -z);
  }
  return Float32Array.from(out);
}

// Each point's partner on the other side of the face (from the canonical face, which is symmetric).
export function mirrorMap(verts) {
  const m = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    let best = 0, bd = Infinity;
    for (let j = 0; j < N; j++) {
      const d = (verts[j * 3] + verts[i * 3]) ** 2 + (verts[j * 3 + 1] - verts[i * 3 + 1]) ** 2 + (verts[j * 3 + 2] - verts[i * 3 + 2]) ** 2;
      if (d < bd) { bd = d; best = j; }
    }
    m[i] = best;
  }
  return m;
}

// The rotation that best turns points a onto points b (both centred), as a 3x3 matrix
// (Horn's quaternion method, with the 4x4 eigenvector found by power iteration).
export function bestRotation(a, b) {
  const S = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (let i = 0; i < N; i++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r][c] += a[i * 3 + r] * b[i * 3 + c];
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const M = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz],
  ];
  const shift = M.flat().reduce((t, v) => t + Math.abs(v), 0);
  for (let i = 0; i < 4; i++) M[i][i] += shift;
  let q = [1, 0, 0, 0];
  for (let it = 0; it < 200; it++) {
    const n = M.map((row) => row.reduce((t, v, j) => t + v * q[j], 0));
    const l = Math.hypot(...n); q = n.map((v) => v / l);
  }
  const [w, x, y, z] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}

export const centred = (p) => {
  const c = [0, 0, 0];
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) c[k] += p[i * 3 + k] / N;
  return Float32Array.from({ length: N * 3 }, (_, j) => p[j] - c[j % 3]);
};

// A face turned to look straight at the camera: its 3D points (pixels; MediaPipe's
// z times the picture width) rotated to the canonical face's pose. Returns x, y.
export function frontal(points3, verts) {
  const a = centred(points3), R = bestRotation(a, centred(verts));
  const out = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
    out[i * 2] = R[0][0] * x + R[0][1] * y + R[0][2] * z;
    out[i * 2 + 1] = R[1][0] * x + R[1][1] * y + R[1][2] * z;
  }
  return out;
}

// How much to trust each point's own side of the face over its mirror, from how
// turned the face is: the side facing the camera shows wider in the picture.
// Straight on, both sides count the same, which makes the face symmetric.
export function sideTrust(points, verts) {
  const w = (i) => Math.abs(points[i * 2] - points[2]); // distance from the nose tip (point 1)
  const wa = w(234), wb = w(454), turn = (wa - wb) / (wa + wb); // >0: the 234 side is the one showing
  let maxX = 0; for (let i = 0; i < N; i++) maxX = Math.max(maxX, Math.abs(verts[i * 3]));
  const side234 = Math.sign(verts[234 * 3]);
  return Float32Array.from({ length: N }, (_, i) => {
    const x = verts[i * 3] / maxX * side234; // +1 at the 234 cheek, -1 at the 454 cheek
    return Math.max(0.03, Math.min(0.97, 0.5 + 3 * turn * x));
  });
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
function ovalMask(shape, W, H, feather, k = 0.94) {
  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d');
  ctx.filter = `blur(${feather}px)`;
  ctx.fillStyle = '#fff';
  let cx = 0, cy = 0;
  for (const i of OVAL) { cx += shape[i * 2] / OVAL.length; cy += shape[i * 2 + 1] / OVAL.length; }
  // k < 1 keeps a soft fade inside the mesh's edge; 1 cuts at the edge, like a printed mask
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
  // with the photo's white (its brightest paper or cloth), keep how light or dark the
  // skin is against it, instead of evening every face out to the same grey
  const to = target.white ? Math.max(45, Math.min(200, 128 + ((mean / target.white) * 205 - 128) * 1.5)) : target.mean; // spread a little: old prints flatten tone
  for (let p = 0; p < W * H; p++) g[p] = (g[p] - mean) * (target.sd / sd) + to;
  return { g, cover };
}

// A per-pixel map of a per-point value over the shape (filled triangle by triangle, softened).
function pointMap(values, shape, tris, W, H) {
  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d');
  for (let t = 0; t < tris.length; t += 3) {
    const [i, j, k] = [tris[t], tris[t + 1], tris[t + 2]];
    const v = Math.round(255 * (values[i] + values[j] + values[k]) / 3);
    ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.strokeStyle = ctx.fillStyle;
    ctx.beginPath(); ctx.moveTo(shape[i * 2], shape[i * 2 + 1]); ctx.lineTo(shape[j * 2], shape[j * 2 + 1]); ctx.lineTo(shape[k * 2], shape[k * 2 + 1]); ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  const soft = new OffscreenCanvas(W, H), sc = soft.getContext('2d');
  sc.filter = 'blur(4px)'; sc.drawImage(cv, 0, 0);
  const d = sc.getImageData(0, 0, W, H).data, m = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) m[p] = d[p * 4 + 3] ? d[p * 4] / 255 : 0.5;
  return m;
}

// How the canonical face's surface faces a light (0 to 1 per point): light from
// the upper left and in front, so each face reads as a lit object, not a photo.
// The canonical face's normals, one per point, turned to face the camera (-z).
function normals(verts, tris) {
  const n = new Float32Array(N * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]].map((i) => [verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2]]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [tris[t], tris[t + 1], tris[t + 2]]) for (let k = 0; k < 3; k++) n[i * 3 + k] += f[k];
  }
  // the triangles' winding decides which way is out: make the nose tip face the camera
  const flip = n[1 * 3 + 2] > 0 ? -1 : 1;
  for (let i = 0; i < N; i++) {
    const len = (Math.hypot(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]) || 1) * flip;
    for (let k = 0; k < 3; k++) n[i * 3 + k] /= len;
  }
  return n;
}
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const KEY = [-0.45, -0.55, -0.7]; // the key light: above, to the left, in front

// How much light each point catches from the key light (plain diffuse).
export function lighting(verts, tris, light = KEY) {
  const n = normals(verts, tris), l = unit(light);
  return Float32Array.from({ length: N }, (_, i) => Math.max(0, n[i * 3] * l[0] + n[i * 3 + 1] * l[1] + n[i * 3 + 2] * l[2]));
}

// The rendered look (Charlie, Nov 29, after the Selves_V3 avatars): a sheen where the key
// light glances off the skin (forehead, nose, cheekbones, lips), and a thin cool rim of
// light from behind along the edges, like a CG head in a studio.
export function gloss(verts, tris, light = KEY, shine = 14) {
  const n = normals(verts, tris), h = unit(unit(light).map((x, k) => x + [0, 0, -1][k]));
  const spec = new Float32Array(N), rim = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [n[i * 3], n[i * 3 + 1], n[i * 3 + 2]];
    spec[i] = Math.max(0, x * h[0] + y * h[1] + z * h[2]) ** shine;
    rim[i] = (1 - Math.min(1, Math.abs(z))) ** 2.5;
  }
  return { spec, rim };
}

// The printed-mask look (after Stranger Visions): cut crisply at the face's edge,
// smoothed skin, lit as an object, on a pale ground with a soft shadow.
export const MASK_LOOK = { bg: 238, edge: 1.2, smooth: 0.35, light: 0.6, shadow: 0.22, tint: [1, 1, 1] };
export const WARM = [1.0, 0.87, 0.76]; // a printed, skin-like tone over the grey
// The cold, rendered grade (Charlie, Nov 29): the cool, washed-out colour of a webcam face
// under screen light, and the waxy, lit skin of a CG head (Selves_V3). Goes on top of the
// skin look: { ...MASK_LOOK, ramp: true, ...RENDERED }, with gloss() passed as gloss.
//   sat    how much colour is left (1 = all)
//   cold   how far the shadows go blue-grey and the lights go cool
//   wax    edge-keeping smoothing of the skin (0 = none), so pores go but eyes and mouth stay sharp
//   spec   the sheen's strength; rim the edge light's
export const RENDERED = { sat: 0.72, cold: 1.3, wax: 1, spec: 0.38, rim: 0.14, light: 0.72 };

// The cold grade on one colour (0-255 each). shadow (0-1): how far the pixel is turned
// from the key light. The cool goes into the shadows, as if lit by a screen, and the
// colour is washed out but each face keeps its own lightness, so tone never flattens.
function coldGrade([r, g, b], sat, cold, shadow) {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const keep = sat + (1 - sat) * 0.45 * Math.max(0, Math.min(1, (130 - y) / 90)); // deep skin keeps more of its colour, so it never goes ashen
  let c = [r, g, b].map((x) => y + (x - y) * keep);
  const cool = [0.975, 0.995, 1.035], deep = [0.94, 0.99, 1.08];
  c = c.map((x, k) => x * (1 + (cool[k] - 1) * cold) * (1 + (deep[k] - 1) * shadow * cold));
  const y2 = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  return c.map((x) => (x * y) / (y2 || 1));
}

// Smooths the skin but keeps its edges (a bilateral filter): nearby pixels of a similar
// grey are averaged, so pores and grain melt while the eyes, brows and lips stay crisp.
function waxy(v, W, H, amount) {
  const rad = Math.max(2, Math.round((3 * W) / 300)), ss = rad * 0.6, sr = 14 * amount, out = new Float32Array(W * H);
  const ws = []; for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) ws.push([dx, dy, Math.exp(-(dx * dx + dy * dy) / (2 * ss * ss))]);
  const range = Float32Array.from({ length: 256 }, (_, d) => Math.exp(-(d * d) / (2 * sr * sr)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = v[y * W + x]; let t = 0, w = 0;
    for (const [dx, dy, g] of ws) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const u = v[yy * W + xx], k = g * range[Math.min(255, Math.abs(u - c) | 0)]; t += u * k; w += k;
    }
    out[y * W + x] = t / w;
  }
  return out;
}
// Face regions, by their landmarks, for colour (lips, cheeks, eyes and brows).
const REGIONS = {
  lips: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191],
  cheeks: [50, 101, 118, 117, 123, 147, 187, 205, 36, 280, 330, 347, 346, 352, 376, 411, 425, 266],
  eyes: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
    70, 63, 105, 66, 107, 55, 65, 52, 53, 46, 336, 296, 334, 293, 300, 285, 295, 282, 283, 276],
};

// Colour like a living face, not one tint: the skin ramp, but redder lips, a flush on the
// cheeks, cooler and greyer eyes and brows, dark hair and stubble nearly neutral, and a
// faint unevenness across the skin. Returns (grey value, pixel) => [r, g, b].
function regionColour(shape, tris, W, H) {
  const map = (list) => { const v = new Float32Array(N); for (const i of list) v[i] = 1; return pointMap(v, shape, tris, W, H); };
  const lips = map(REGIONS.lips), cheeks = map(REGIONS.cheeks), eyes = map(REGIONS.eyes);
  // a soft, uneven blotchiness (seeded by the face's own shape)
  const r = seeded(Math.round(shape[0] * 97 + shape[1] * 13)), gw = Math.ceil(W / 18) + 1, gh = Math.ceil(H / 18) + 1;
  const grid = Float32Array.from({ length: gw * gh }, () => r() * 2 - 1);
  const blot = (x, y) => {
    const gx = x / 18, gy = y / 18, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    const at = (a, b) => grid[Math.min(gh - 1, b) * gw + Math.min(gw - 1, a)];
    return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
  };
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const mul = (c, m, t) => c.map((x, k) => x * (1 + (m[k] - 1) * t));
  return (v, q) => {
    const x = q % W, y = (q / W) | 0, lip = lips[q] > 0.5 ? (lips[q] - 0.5) * 2 : 0, ch = cheeks[q] > 0.5 ? (cheeks[q] - 0.5) * 2 : 0, ey = eyes[q] > 0.5 ? (eyes[q] - 0.5) * 2 : 0;
    const base = skinTone(v), grey = [v * 1.0, v * 0.97, v * 0.95];
    const sat = clamp(1 - 0.6 * ey - 0.55 * clamp((95 - v) / 60));
    let c = grey.map((g, k) => g + (base[k] - g) * sat);
    c = mul(c, [1.12, 0.84, 0.86], lip * 0.9);
    c = mul(c, [1.05, 0.96, 0.96], ch * 0.55);
    c = mul(c, [0.97, 0.98, 1.04], ey * 0.6);
    const b = blot(x, y) * 0.035;
    return [c[0] * (1 + b), c[1] * (1 - b * 0.3), c[2] * (1 - b * 0.6)];
  };
}

// Skin from grey: the old portraits are black and white, so a face's lightness (kept
// from its parents' photos, see grey()) is read through a ramp of real skin colours.
const SKIN = [[0, [38, 24, 18]], [70, [92, 58, 40]], [120, [150, 104, 76]], [165, [204, 158, 125]], [215, [242, 212, 188]], [255, [252, 236, 222]]];
export function skinTone(v) {
  for (let i = 1; i < SKIN.length; i++) if (v <= SKIN[i][0]) {
    const [a, ca] = SKIN[i - 1], [b, cb] = SKIN[i], t = (v - a) / (b - a);
    return ca.map((x, k) => x + (cb[k] - x) * t);
  }
  return SKIN[SKIN.length - 1][1];
}

// Pulls a shape towards its mirror image about the frame's centre line (x = W/2).
// amount 1 is a perfect mirror; less keeps some of the parents' own lopsidedness.
function symmetric(shape, mirror, W, amount = 1) {
  const out = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const j = mirror[i];
    const sx = (shape[i * 2] + (W - shape[j * 2])) / 2, sy = (shape[i * 2 + 1] + shape[j * 2 + 1]) / 2;
    out[i * 2] = shape[i * 2] + (sx - shape[i * 2]) * amount;
    out[i * 2 + 1] = shape[i * 2 + 1] + (sy - shape[i * 2 + 1]) * amount;
  }
  return out;
}

export function seeded(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

// Small left/right differences, each side on its own: one eye a touch higher, a
// brow lifted, a mouth corner up, the nose off centre, one jaw wider. Each nudge
// moves the points near a landmark, fading out with distance. strength 1 is subtle.
const QUIRKS = [
  { at: [33, 133], dx: 0.004, dy: 0.012 }, { at: [362, 263], dx: 0.004, dy: 0.012 }, // eyes
  { at: [105], dx: 0.004, dy: 0.016 }, { at: [334], dx: 0.004, dy: 0.016 },           // brows
  { at: [61], dx: 0.006, dy: 0.014 }, { at: [291], dx: 0.006, dy: 0.014 },            // mouth corners
  { at: [1], dx: 0.010, dy: 0.003 },                                                  // nose tip
  { at: [172], dx: 0.016, dy: 0.006 }, { at: [397], dx: 0.016, dy: 0.006 },           // jaw
];
export function quirks(shape, seed, W, H, strength = 1) {
  const r = seeded(seed), out = Float32Array.from(shape), reach = 0.07 * W;
  for (const q of QUIRKS) {
    const cx = q.at.reduce((t, i) => t + shape[i * 2], 0) / q.at.length, cy = q.at.reduce((t, i) => t + shape[i * 2 + 1], 0) / q.at.length;
    const mx = (r() * 2 - 1) * q.dx * W * strength, my = (r() * 2 - 1) * q.dy * H * strength;
    for (let i = 0; i < N; i++) {
      const f = Math.exp(-((shape[i * 2] - cx) ** 2 + (shape[i * 2 + 1] - cy) ** 2) / (2 * reach * reach));
      out[i * 2] += mx * f; out[i * 2 + 1] += my * f;
    }
  }
  return out;
}

// A parent's skin on the child's shape, turned straight on: its own side where it
// faces the camera, its mirror image where it was turned away.
// ownSide (0 to 0.5) leans each side towards its own skin where the photo shows it
// well, so the two halves keep their own marks instead of copying each other.
function frontSkin(p, child, tris, mirror, W, H, ownSide = 0) {
  const own = warp(p.img, p.points, child, tris, W, H);
  if (!p.trust) return own;
  const swapped = Float32Array.from({ length: N * 2 }, (_, k) => p.points[mirror[k >> 1] * 2 + (k & 1)]);
  const flipped = warp(p.img, swapped, child, tris, W, H);
  const trust = pointMap(p.trust, child, tris, W, H);
  const a = own.getContext('2d').getImageData(0, 0, W, H), b = flipped.getContext('2d').getImageData(0, 0, W, H);
  for (let q = 0; q < W * H; q++) {
    const t0 = trust[q], t = t0 + ownSide * 2 * Math.min(t0, 1 - t0), ca = a.data[q * 4 + 3] / 255, cb = b.data[q * 4 + 3] / 255;
    const wa = t * ca, wb = (1 - t) * cb, s = wa + wb;
    if (!s) continue;
    for (let k = 0; k < 3; k++) a.data[q * 4 + k] = (a.data[q * 4 + k] * wa + b.data[q * 4 + k] * wb) / s;
    a.data[q * 4 + 3] = Math.max(a.data[q * 4 + 3], b.data[q * 4 + 3]);
  }
  own.getContext('2d').putImageData(a, 0, 0);
  return own;
}

// Gets a parent ready: its straight-on shape and how much to trust each side.
// points3: 468 x 3 in pixels (x, y, z*width). Without verts, the picture is used as it is.
export function prepare({ img, points3 }, verts) {
  const points = Float32Array.from({ length: N * 2 }, (_, k) => points3[(k >> 1) * 3 + (k & 1)]);
  const white = whitePoint(img);
  if (!verts) return { img, points, front: points, white };
  return { img, points, front: frontal(points3, verts), trust: sideTrust(points, verts), white };
}

// The photo's white: the luminance that 2% of its pixels are brighter than.
function whitePoint(img) {
  const w = 200, h = Math.max(1, Math.round((200 * img.height) / img.width)), c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, lum = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) lum[p] = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2];
  lum.sort();
  return Math.max(60, lum[Math.floor(lum.length * 0.98)]);
}

// A child of the parents (each from prepare()); weights sum to 1. shapeWeights
// (optional) lets the shape come from different parents than the skin. With a
// mirror map the child is straight on and mostly symmetric, like a reconstruction.
// So it never reads as a perfect mirror (the same steps the visitor's face goes through):
//   symmetry  how far the shape is pulled to its mirror (1 = perfect)
//   ownSide   how much each half keeps its own skin (0 = averaged with its mirror)
//   seed      small seeded left/right quirks, plus light falling a little from one side
//   look      MASK_LOOK (with shade from lighting()) for the printed mask; null for the flat grey
//             (add RENDERED, with gloss from gloss(), for the cold rendered look)
export function offspring({ parents, weights, shapeWeights = weights, tris, mirror = null, symmetry = 0.6, ownSide = 0.3, seed = null, look = null, shade = null, gloss = null, W = 300, H = 375, bg = 34, feather = 14 }) {
  const shapes = parents.map((p) => align(p.front ?? p.points, W, H));
  let child = mixShapes(shapes, shapeWeights);
  if (mirror) child = symmetric(child, mirror, W, symmetry);
  const r = seed == null ? null : seeded(seed ^ 0x5eed);
  if (r) child = quirks(child, seed, W, H);
  const light = r ? (r() * 2 - 1) * 7 : 0; // grey levels brighter on one side than the other
  if (look) return printed({ parents, weights, child, tris, mirror, ownSide, look, shade, gloss, light, W, H });
  const mask = ovalMask(child, W, H, feather);
  const acc = new Float32Array(W * H), wsum = new Float32Array(W * H);
  parents.forEach((p, j) => {
    if (!weights[j]) return;
    const skin = mirror ? frontSkin(p, child, tris, mirror, W, H, ownSide) : warp(p.img, p.points, child, tris, W, H);
    const { g, cover } = grey(skin, mask, W, H);
    for (let q = 0; q < W * H; q++) { acc[q] += g[q] * weights[j] * cover[q]; wsum[q] += weights[j] * cover[q]; }
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const out = new OffscreenCanvas(W, H), ctx = out.getContext('2d'), im = ctx.createImageData(W, H);
  for (let q = 0; q < W * H; q++) {
    const m = mask[q] * Math.min(1, wsum[q] / total), face = wsum[q] ? acc[q] / wsum[q] + light * ((q % W) / W * 2 - 1) : bg;
    const v = Math.max(0, Math.min(255, face * m + bg * (1 - m)));
    im.data[q * 4] = im.data[q * 4 + 1] = im.data[q * 4 + 2] = v; im.data[q * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return { canvas: out, shape: child };
}

// The printed mask: the same skins on the same shape, then smoothed, lit and cut out.
function printed({ parents, weights, child, tris, mirror, ownSide, look, shade, gloss, light, W, H }) {
  const mask = ovalMask(child, W, H, look.edge, 1);
  const acc = new Float32Array(W * H), wsum = new Float32Array(W * H);
  parents.forEach((p, j) => {
    if (!weights[j]) return;
    const skin = mirror ? frontSkin(p, child, tris, mirror, W, H, ownSide) : warp(p.img, p.points, child, tris, W, H);
    const { g, cover } = grey(skin, mask, W, H, { mean: 150, sd: 38, white: look.ramp && p.keepTone ? p.white : 0 }); // the light does the shaping
    for (let q = 0; q < W * H; q++) { acc[q] += g[q] * weights[j] * cover[q]; wsum[q] += weights[j] * cover[q]; }
  });
  // smooth the skin (a print loses the photo's grain)
  const sk = new OffscreenCanvas(W, H), sc = sk.getContext('2d'), si = sc.createImageData(W, H);
  for (let q = 0; q < W * H; q++) { const v = wsum[q] ? acc[q] / wsum[q] : 150; si.data[q * 4] = si.data[q * 4 + 1] = si.data[q * 4 + 2] = Math.max(0, Math.min(255, v)); si.data[q * 4 + 3] = 255; }
  sc.putImageData(si, 0, 0);
  const sm = new OffscreenCanvas(W, H), smc = sm.getContext('2d');
  smc.filter = `blur(${look.smooth}px)`; smc.drawImage(sk, 0, 0);
  const blurred = smc.getImageData(0, 0, W, H).data;
  let face = Float32Array.from({ length: W * H }, (_, q) => blurred[q * 4]);
  if (look.wax) face = waxy(face, W, H, look.wax);
  const lit = shade ? pointMap(shade, child, tris, W, H) : null;
  const spec = gloss && look.spec ? pointMap(gloss.spec, child, tris, W, H) : null;
  const rim = gloss && look.rim ? pointMap(gloss.rim, child, tris, W, H) : null;
  // the finished colour of one pixel: skin colour, then the cold grade, then the sheen and rim
  const colour = (v, q) => {
    let col = look.ramp ? tone(Math.max(0, Math.min(255, v)), q) : look.tint.map((t) => v * t);
    if (look.sat != null || look.cold) col = coldGrade(col, look.sat ?? 1, look.cold ?? 0, lit ? Math.max(0, Math.min(1, 1.15 - lit[q] * 1.3)) : 0.5);
    if (spec) { const s = Math.max(0, spec[q] - 0.25) / 0.75; col = col.map((x, k) => x + (255 - x) * s * s * look.spec * [0.96, 0.99, 1][k]); }
    if (rim) col = col.map((x, k) => x + (255 - x) * rim[q] * rim[q] * look.rim * [0.82, 0.92, 1][k]);
    return col;
  };
  const tone = look.ramp ? regionColour(child, tris, W, H) : null;
  // the shadow: the mask's outline, blurred, a little below and to the right
  const sh = new OffscreenCanvas(W, H), shc = sh.getContext('2d');
  shc.filter = 'blur(9px)'; shc.fillStyle = '#000'; shc.beginPath();
  OVAL.forEach((i, n) => (n ? shc.lineTo : shc.moveTo).call(shc, child[i * 2] + W * 0.025, child[i * 2 + 1] + H * 0.03));
  shc.closePath(); shc.fill();
  const shadow = shc.getImageData(0, 0, W, H).data;
  const out = new OffscreenCanvas(W, H), ctx = out.getContext('2d'), im = ctx.createImageData(W, H);
  const total = weights.reduce((a, b) => a + b, 0);
  for (let q = 0; q < W * H; q++) {
    const m = mask[q] * Math.min(1, (wsum[q] / total) * 4);
    const x = q % W, side = light * (x / W * 2 - 1);
    const s = lit ? 1 - look.light + look.light * 1.35 * lit[q] : 1;
    const v = (face[q] + side) * s;
    const ground = look.bg * (1 - look.shadow * shadow[q * 4 + 3] / 255);
    if (look.cutout) { // the face alone on a clear ground, for layering (no shadow)
      const col = colour(v, q);
      for (let k = 0; k < 3; k++) im.data[q * 4 + k] = Math.max(0, Math.min(255, col[k]));
      im.data[q * 4 + 3] = Math.round(255 * m);
      continue;
    }
    const col = colour(v, q);
    for (let k = 0; k < 3; k++) im.data[q * 4 + k] = Math.max(0, Math.min(255, col[k] * m + ground * (1 - m)));
    im.data[q * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return { canvas: out, shape: child };
}

// The rendered look on a finished colour picture (Charlie, Nov 30: the visitor's wall face,
// "that plastic look"): the same steps and values printed() gives the stand-ins, after the
// colour is set. Waxy edge-keeping smoothing, a relight from the key light over the
// picture's own flat light (scaled so the face keeps its own lightness), then the sheen
// and the cool rim. rgba: the picture (RGBA bytes, changed in place where cover is set);
// cover: 1 where the face is; shape: 468 x 2 pixels; verts: the canonical face.
export function renderedLook(rgba, cover, shape, tris, verts, W, H, look = RENDERED) {
  const ch = [0, 1, 2].map((c) => Float32Array.from({ length: W * H }, (_, p) => rgba[p * 4 + c]));
  const smooth = look.wax ? ch.map((v) => waxy(v, W, H, look.wax)) : ch;
  const lit = pointMap(lighting(verts, tris), shape, tris, W, H), sh = gloss(verts, tris);
  const spec = look.spec ? pointMap(sh.spec, shape, tris, W, H) : null, rim = look.rim ? pointMap(sh.rim, shape, tris, W, H) : null;
  const s = (p) => 1 - look.light + look.light * 1.35 * lit[p];
  let m = 0, n = 0; for (let p = 0; p < W * H; p++) if (cover[p]) { m += s(p); n++; }
  const keep = n ? n / m : 1; // the relight moves light around the face, not its overall lightness
  for (let p = 0; p < W * H; p++) {
    if (!cover[p]) continue;
    let col = smooth.map((v) => v[p] * s(p) * keep);
    if (spec) { const k = Math.max(0, spec[p] - 0.25) / 0.75; col = col.map((x, c) => x + (255 - x) * k * k * look.spec * [0.96, 0.99, 1][c]); }
    if (rim) col = col.map((x, c) => x + (255 - x) * rim[p] * rim[p] * look.rim * [0.82, 0.92, 1][c]);
    for (let c = 0; c < 3; c++) rgba[p * 4 + c] = Math.max(0, Math.min(255, Math.round(col[c])));
  }
  return rgba;
}