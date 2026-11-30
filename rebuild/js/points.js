// Faces as clouds of points (Charlie, Nov 29, after the Selves_V3 reference). Pure
// functions, shared by the live mirror (cloud.js) and the test tool (tools/faces/selves.html).
//
// Every cloud uses the same sample: each point is a fixed spot on MediaPipe's face mesh
// (a triangle and a position inside it). So a point has a partner on every face, the
// visitor's included, and a morph moves each point from its spot on one face to the same
// spot on the other.
//
// The shared frame ("world"): x right, y up, z towards the viewer; the eyes' centre at
// (0, EYE_Y) and the eyes EYE_D apart, the same as the generated faces' pictures
// (offspring.js align(): eyes 0.28 of the width apart, at 0.42 of the height).
import { seeded, N, bestRotation, centred } from './offspring.js';


export const PIC = { W: 600, H: 750 };                 // the template pictures (assets/offspring/templates-cut)
export const EYE_D = 0.28 * 2;                         // 0.28 of the width, in half-widths
export const EYE_Y = (0.5 - 0.42) * (PIC.H / PIC.W) * 2;

// Where the points sit: triangles picked in proportion to their size on the given
// faces (2D shapes, 468 x 2), then a random spot inside each.
export function sampleMesh(tris, shapes, count, seed = 29) {
  const r = seeded(seed), nt = tris.length / 3, cum = new Float32Array(nt);
  let total = 0;
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]];
    for (const q of shapes) total += Math.abs((q[b * 2] - q[a * 2]) * (q[c * 2 + 1] - q[a * 2 + 1]) - (q[c * 2] - q[a * 2]) * (q[b * 2 + 1] - q[a * 2 + 1])) / 2;
    cum[t] = total;
  }
  const pick = () => { const x = r() * total; let lo = 0, hi = nt - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; } return lo; };
  const idx = new Float32Array(count * 3), bary = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = pick();
    idx.set([tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]], i * 3);
    let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    bary.set([1 - u - v, u, v], i * 3);
  }
  return { count, idx, bary };
}

// A generated face as a cloud: x, y from its picture, depth from the canonical face
// (scaled to the face's size), colour from its skin. shape: 468 x 2 pixels in the
// picture; pix: { d (RGBA bytes), w, h }; verts: the canonical face (offspring.js).
export function templateCloud(shape, pix, verts, sample) {
  const { count, idx, bary } = sample, W = pix.w, H = pix.h;
  const eye = (get) => Math.hypot(get(33, 0) - get(263, 0), get(33, 1) - get(263, 1));
  const k = eye((i, c) => shape[i * 2 + c]) / eye((i, c) => verts[i * 3 + c]);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    let x = 0, y = 0, z = 0;
    for (let j = 0; j < 3; j++) {
      const v = idx[i * 3 + j], w = bary[i * 3 + j];
      x += shape[v * 2] * w; y += shape[v * 2 + 1] * w; z += verts[v * 3 + 2] * w;
    }
    pos.set([(x - W / 2) / (W / 2), -(y - H / 2) / (W / 2), (-z * k) / (W / 2)], i * 3);
    const q = (Math.min(H - 1, Math.max(0, Math.round(y))) * W + Math.min(W - 1, Math.max(0, Math.round(x)))) * 4;
    col.set([pix.d[q] / 255, pix.d[q + 1] / 255, pix.d[q + 2] / 255, pix.d[q + 3] / 255], i * 4);
  }
  return { pos, col };
}

// Per point: [its share threshold (0-1, when it turns to the template), a random
// angle seed, how near the edge it is, its size]. Edges go a little earlier.
export function pointRand(sample, shape, seed = 31) {
  const r = seeded(seed), { count, idx, bary } = sample, out = new Float32Array(count * 4);
  const cx = (shape[33 * 2] + shape[263 * 2]) / 2, cy = (shape[33 * 2 + 1] + shape[263 * 2 + 1]) / 2;
  const d = Math.hypot(shape[33 * 2] - shape[263 * 2], shape[33 * 2 + 1] - shape[263 * 2 + 1]);
  for (let i = 0; i < count; i++) {
    let x = 0, y = 0;
    for (let j = 0; j < 3; j++) { const v = idx[i * 3 + j]; x += shape[v * 2] * bary[i * 3 + j]; y += shape[v * 2 + 1] * bary[i * 3 + j]; }
    const edge = Math.min(1.4, Math.hypot((x - cx) / (d * 1.35), (y - cy - d * 0.35) / (d * 1.7)));
    out.set([Math.min(0.999, r() * 0.8 + (1 - Math.min(1, edge)) * 0.2), r(), edge, 0.6 + r() * 0.8], i * 4);
  }
  return out;
}

// The visitor's live face in the shared frame. points: MediaPipe's landmarks
// (x, y in 0-1 of the picture, z on the x scale), 3 per point; vw, vh: the picture's size.
// Returns world positions (468 x 3), each point's place in the picture (468 x 2, for
// its colour), and the head's yaw and pitch in degrees.
export function liveFrame(points, vw, vh) {
  const P = (i) => [points[i * 3] * vw, points[i * 3 + 1] * vh, points[i * 3 + 2] * vw];
  const mid = (a, b) => a.map((v, k) => (v + b[k]) / 2);
  const L = mid(P(33), P(133)), R = mid(P(362), P(263)), c = mid(L, R);
  const e = Math.hypot(L[0] - R[0], L[1] - R[1]) || 1, s = EYE_D / e;
  const world = new Float32Array(N * 3), uv = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = P(i);
    world.set([(x - c[0]) * s, -(y - c[1]) * s + EYE_Y, -(z - c[2]) * s], i * 3);
    uv.set([points[i * 3], points[i * 3 + 1]], i * 2);
  }
  const deg = (v) => (v * 180) / Math.PI;
  const yaw = deg(Math.atan2(world[263 * 3 + 2] - world[33 * 3 + 2], world[263 * 3] - world[33 * 3]));
  const pitch = deg(Math.atan2(world[152 * 3 + 2] - world[10 * 3 + 2], world[10 * 3 + 1] - world[152 * 3 + 1]));
  return { world, uv, yaw, pitch };
}

// A generated face's 468 points in the shared frame (the same placement as templateCloud).
export function templateMarks(shape, verts, W = PIC.W, H = PIC.H) {
  const eye = (get) => Math.hypot(get(33, 0) - get(263, 0), get(33, 1) - get(263, 1));
  const k = eye((i, c) => shape[i * 2 + c]) / eye((i, c) => verts[i * 3 + c]);
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) out.set([(shape[i * 2] - W / 2) / (W / 2), -(shape[i * 2 + 1] - H / 2) / (W / 2), (-verts[i * 3 + 2] * k) / (W / 2)], i * 3);
  return out;
}

// How far each of the visitor's points must move for their face to take the other
// face's measurements (eye spacing, nose length, jaw, mouth...), worked out with the
// head's own turn taken off and put back, so the head stays where it is and keeps
// its pose: only the features shift. Adding all of it gives the other face's shape.
export function featureShift(world, marks) {
  const L = centred(world), T = centred(marks), R = bestRotation(L, T); // R turns the head to face the camera
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const [x, y, z] = [T[i * 3], T[i * 3 + 1], T[i * 3 + 2]];
    for (let r = 0; r < 3; r++) out[i * 3 + r] = R[0][r] * x + R[1][r] * y + R[2][r] * z - L[i * 3 + r]; // R^T T - L
  }
  return out;
}

// The face the wall keeps (Charlie, Nov 28-29): the visitor's own shape, turned straight
// on and shifted by their caste's share towards the caste face, in the template's frame.
// No camera colour goes with it; it is drawn in the caste face's skin.
export function keptShape(world, marks, share) {
  const L = centred(world), T = centred(marks), R = bestRotation(L, T); // R turns the head to face the camera
  const c = [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < N; i++) s += marks[i * 3 + k]; return s / N; });
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    for (let r = 0; r < 3; r++) {
      const front = R[r][0] * L[i * 3] + R[r][1] * L[i * 3 + 1] + R[r][2] * L[i * 3 + 2];
      out[i * 3 + r] = c[r] + front + (T[i * 3 + r] - front) * share;
    }
  }
  return out;
}
