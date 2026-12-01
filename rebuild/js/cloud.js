// The mirror's face as points (Charlie, Nov 29): the visitor's live face from the webcam,
// rebuilt as a 3D cloud of soft points (their tracked points for the shape and depth,
// the camera picture for the colour), drawn with Three.js. As the machine sorts them,
// their features shift towards their caste's face by the caste's share (castes.js
// FACE_BLEND), Charlie, Nov 29: the eyes, nose, mouth and jaw take the other face's
// measurements while the head keeps its own place and turn, and the skin stays theirs
// (each point carries its own pixel as it moves). Points move unevenly, a little ahead
// or behind, so the change shows as small shifts in the grain, not a swap.
// Nov 30 (Charlie): feature shifting, not an overlay. The shift is measured once from the
// visitor's settled face (points.js frontalShift: each feature keeps its shape and takes
// the caste face's spacing and size), capped (SHIFT_CAP), and added to the live points
// every frame, so smiles, blinks and the jaw still move. No caste colour is mixed in.
//
// Nothing is kept: the cloud reads the live picture each frame and holds no copy of it.
import * as THREE from './vendor/three/three.module.js';
import { CONFIG } from './config.js';
import { trianglesFromObj, verticesFromObj, warp, OVAL, renderedLook } from './offspring.js';
import { packFace, PIC_W, PIC_H } from './miniface.js';
import { N } from './offspring.js';
import { sampleMesh, templateCloud, templateMarks, frontalShift, turnShift, keptShape, pointRand, liveFrame, PIC, SHIFT_CAP } from './points.js';

const COUNT = Number(new URLSearchParams(location.search).get('points')) || 110000; // ?points= for slow machines
// The wall's picture of the visitor (Charlie chose, Nov 30): their own colour, in coarse,
// cold-graded dots, never a photo. ?wallskin=caste goes back to their face shape in the
// caste face's skin, with no camera colour at all.
const WALL_SKIN = new URLSearchParams(location.search).get('wallskin') === 'caste' ? 'caste' : 'own';
const ANCHOR_FRAMES = 12; // frames averaged for the settled face the shift is measured from
const FACES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Invalid']; // the template faces

const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
function pixels(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  return { d: g.getImageData(0, 0, img.width, img.height).data, w: img.width, h: img.height };
}

export function canCloud() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

export class FaceCloud {
  constructor(video) {
    this.video = video;
    this.ready = false;
    this.share = 0; this.target = 0; this.caste = null; this.stir = 0;
    this.yaw = 0; this.pitch = 0;
  }

  async load() {
    const base = new URL(CONFIG.mediapipe, location.href).href.replace(/\/$/, '');
    const faces = new URL(`${CONFIG.faces}/templates-cut`, location.href).href;
    const obj = await (await fetch(`${base}/${CONFIG.faceMesh}`)).text();
    const tris = trianglesFromObj(obj), verts = verticesFromObj(obj);
    const shapes = await (await fetch(`${faces}/shapes.json`)).json();
    const pics = await Promise.all(FACES.map(async (c) => pixels(await load(`${faces}/${c}.png`))));
    const sample = sampleMesh(tris, FACES.map((c) => shapes[c]), COUNT);
    this.templates = Object.fromEntries(FACES.map((c, i) => [c, templateCloud(shapes[c], pics[i], verts, sample)]));
    this.marks = Object.fromEntries(FACES.map((c) => [c, templateMarks(shapes[c], verts)]));
    this.sample = sample; this.rand = pointRand(sample, shapes.Invalid); this.tris = tris; this.verts = verts;
    this.palette = skinPalette(Object.values(this.templates).map((x) => x.col));
    // the wall faces' average shape: a kept visitor is fitted to it, so they sit like the rest
    try {
      const wall = Object.values(await (await fetch(new URL(`${CONFIG.faces}/wall/shapes.json`, location.href))).json());
      this.wallMean = Float32Array.from({ length: N * 2 }, (_, k) => wall.reduce((s, sh) => s + sh[k], 0) / wall.length);
    } catch { this.wallMean = null; }
    this.build(sample, this.rand);
    this.ready = true;
  }

  build(sample, rand) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(2, devicePixelRatio));
    r.setClearColor(0xf4f4f2);
    this.canvas = r.domElement; this.canvas.className = 'cloud';
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 0.75, 0.1, 20);
    this.camera.position.set(0, -0.06, 5.4);

    this.lm = new THREE.DataTexture(new Float32Array(N * 3 * 4), N, 3, THREE.RGBAFormat, THREE.FloatType);
    this.cam = new THREE.VideoTexture(this.video);
    const g = this.geo = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)); // set in the shader
    g.setAttribute('idx', new THREE.BufferAttribute(sample.idx, 3));
    g.setAttribute('bary', new THREE.BufferAttribute(sample.bary, 3));
    g.setAttribute('rand', new THREE.BufferAttribute(rand, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { lm: { value: this.lm }, cam: { value: this.cam }, share: { value: 0 }, stir: { value: 0 }, px: { value: 1 }, seen: { value: 0 } },
      vertexShader: `
        attribute vec3 idx, bary; attribute vec4 rand;
        uniform sampler2D lm, cam; uniform float share, stir, px, seen;
        varying vec4 vCol;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        vec3 W(float i) { return texelFetch(lm, ivec2(int(i), 0), 0).xyz; }
        vec2 U(float i) { return texelFetch(lm, ivec2(int(i), 1), 0).xy; }
        vec3 S(float i) { return texelFetch(lm, ivec2(int(i), 2), 0).xyz; }
        void main() {
          vec3 live = W(idx.x) * bary.x + W(idx.y) * bary.y + W(idx.z) * bary.z;
          vec2 uv = U(idx.x) * bary.x + U(idx.y) * bary.y + U(idx.z) * bary.z;
          uv = mix(uv, U(1.0), 0.07 * rand.z * rand.z); // the rim reads its colour a little inwards, off the hair and background
          vec4 own = vec4(texture(cam, vec2(uv.x, 1.0 - uv.y)).rgb, seen);
          // the features shift towards the caste face's measurements; each point a little ahead or behind
          vec3 shift = S(idx.x) * bary.x + S(idx.y) * bary.y + S(idx.z) * bary.z;
          float mine = clamp(share * (1.0 + (rand.x - 0.5) * 0.5), 0.0, 1.0);
          vec3 pos = live + shift * mine;
          vec4 c = own; // the skin stays yours, always
          // while the share moves, the points tremble, the edges most
          float fly = stir * (0.15 + 0.5 * h(rand.y * 3.0));
          float a = rand.y * 6.2832, e = rand.z;
          vec3 dir = normalize(vec3(cos(a) + pos.x * 1.5, sin(a) * 0.7 + pos.y * 0.8 + 0.35, h(rand.y * 91.0) - 0.3));
          pos += dir * fly * (0.008 + 0.12 * e * e * e) * (0.4 + h(rand.y * 13.0));
          c.rgb *= mix(1.0, 0.35, min(1.0, fly) * step(0.72, h(rand.y * 7.0)));
          vCol = c;
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = px * rand.w * (4.6 + 2.8 * min(1.0, fly)) * (5.4 / -mv.z);
        }`,
      fragmentShader: `
        varying vec4 vCol;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float g = exp(-dot(d, d) * 11.0); // a soft gaussian dot
          if (vCol.a * g < 0.02) discard;
          gl_FragColor = vec4(vCol.rgb, vCol.a * g * 0.95);
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.scale.x = -1; // shown as a mirror, like the camera picture
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  // Fits the drawing to the pane it sits in.
  fit(w, h) {
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.mat.uniforms.px.value = (h * this.renderer.getPixelRatio()) / 700;
  }

  // The latest tracked face (null keeps the last one, so the cloud holds still).
  update(face) {
    if (!this.ready || !face) return;
    const { world, uv, yaw, pitch } = liveFrame(face.points, this.video.videoWidth, this.video.videoHeight);
    this.world = world; this.uv = uv;
    const shift = this.caste ? this.shiftFor(world) : null, d = this.lm.image.data;
    for (let i = 0; i < N; i++) {
      d.set([world[i * 3], world[i * 3 + 1], world[i * 3 + 2], 1], i * 4);
      d.set([uv[i * 2], uv[i * 2 + 1], 0, 1], (N + i) * 4);
      d.set(shift ? [shift[i * 3], shift[i * 3 + 1], shift[i * 3 + 2], 1] : [0, 0, 0, 1], (2 * N + i) * 4);
    }
    this.lm.needsUpdate = true;
    this.yaw = yaw; this.pitch = pitch;
    this.mat.uniforms.seen.value = 1;
  }

  // Where the morph is heading: the caste's face, by its share (0 = all you).
  morph(caste, share) {
    this.target = caste ? share : 0;
    if (!caste || caste === this.caste || !this.ready) { if (caste) this.caste = caste; return; }
    this.caste = caste; this.anchor = null; // a new caste: measure the settled face again
    this.stir = Math.max(this.stir, 0.4); // a new face to move towards: the points stir
  }

  // One frame: the share eases towards its target, and stirs the points while it moves.
  render(dt) {
    if (!this.ready) return;
    const before = this.share;
    this.share += (this.target - this.share) * Math.min(1, dt * 0.9);
    if (Math.abs(this.target - this.share) < 0.002) this.share = this.target;
    const speed = Math.abs(this.share - before) / Math.max(dt, 1e-3);
    this.stir += (Math.min(1, speed * 3) - this.stir) * Math.min(1, dt * 3);
    this.mat.uniforms.share.value = this.share;
    this.mat.uniforms.stir.value = this.stir;
    this.renderer.render(this.scene, this.camera);
  }

  reset() { this.share = this.target = 0; this.stir = 0; this.caste = null; this.world = null; this.uv = null; this.anchor = null; this.mat && (this.mat.uniforms.seen.value = 0); }

  // The shift for this frame. Its size and direction are measured from the visitor's settled
  // face (the straight-on shift averaged over the first ANCHOR_FRAMES frames after the verdict,
  // then held), capped at SHIFT_CAP, and turned to the head's pose now. Measured once, not
  // every frame, so a smile isn't measured away: the live points keep the expression.
  shiftFor(world) {
    const marks = this.marks[this.caste];
    if (!this.anchor || this.anchor.caste !== this.caste) this.anchor = { caste: this.caste, n: 0, D: new Float32Array(N * 3) };
    const a = this.anchor;
    if (a.n < ANCHOR_FRAMES) {
      const { D } = frontalShift(world, marks);
      a.n++;
      for (let i = 0; i < N * 3; i++) a.D[i] += (D[i] * SHIFT_CAP - a.D[i]) / a.n; // running mean
    }
    return turnShift(world, marks, a.D);
  }

  // The machine's version of the visitor, for the wall (Charlie, Nov 28-30): their own face
  // shape, straight on, its features shifted as in the mirror (the caste's share, capped),
  // drawn as points in the wall faces' framing: in their own colour, coarse and cold graded,
  // never a photo (with ?wallskin=caste, or no camera picture, in the caste face's skin).
  // Returns a PNG data URL, on the same pale ground, or null.
  portrait(caste = this.caste, share = this.target, W = 240) {
    if (!this.ready || !this.world || !this.marks[caste]) return null;
    const H = Math.round((W * PIC.H) / PIC.W), { count, idx, bary } = this.sample;
    const shape = keptShape(this.world, this.marks[caste], share * SHIFT_CAP);
    const own = WALL_SKIN === 'own' && this.uv ? this.ownSkin() : null, col = own ?? this.templates[caste].col;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) for (let r = 0; r < 3; r++) {
      let v = 0; for (let j = 0; j < 3; j++) v += shape[idx[i * 3 + j] * 3 + r] * bary[i * 3 + j];
      pos[i * 3 + r] = v;
    }
    if (!this.still) {
      const r = this.still = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      r.setClearColor(0xeeeeee);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute('col', new THREE.BufferAttribute(new Float32Array(count * 4), 4));
      g.setAttribute('rand', new THREE.BufferAttribute(this.rand, 4));
      const m = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { px: { value: 1 } },
        vertexShader: `attribute vec4 col, rand; uniform float px; varying vec4 vCol;
          void main() { vCol = col; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = px * rand.w; }`,
        fragmentShader: `varying vec4 vCol;
          void main() { vec2 d = gl_PointCoord - 0.5; float g = exp(-dot(d, d) * 11.0); if (vCol.a * g < 0.02) discard; gl_FragColor = vec4(vCol.rgb, vCol.a * g * 0.95); }`,
      });
      this.stillPts = new THREE.Points(g, m); this.stillPts.frustumCulled = false;
      this.stillScene = new THREE.Scene(); this.stillScene.add(this.stillPts);
      // the same framing as the wall faces' pictures: 2 units across, eyes at EYE_Y
      this.stillCam = new THREE.OrthographicCamera(-1, 1, PIC.H / PIC.W, -PIC.H / PIC.W, -10, 10);
    }
    this.still.setSize(W, H, false);
    const g = this.stillPts.geometry;
    g.attributes.position.array.set(pos); g.attributes.position.needsUpdate = true;
    g.attributes.col.array.set(col); g.attributes.col.needsUpdate = true;
    this.stillPts.material.uniforms.px.value = (W / 240) * 3.2 * (own ? Math.sqrt(OWN_EVERY) : 1);
    this.still.render(this.stillScene, this.stillCam);
    return this.still.domElement.toDataURL('image/png');
  }

  // The wall's own-colour skin: each point's colour from the camera picture now, on one point in OWN_EVERY
  // (the rest left out), desaturated and cooled like the generated faces' cold look.
  ownSkin() {
    const v = this.video, w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) return null;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0);
    const px = g.getImageData(0, 0, w, h).data, { count, idx, bary } = this.sample, uv = this.uv;
    const col = new Float32Array(count * 4);
    for (let i = 0; i < count; i += OWN_EVERY) {
      let x = 0, y = 0;
      for (let j = 0; j < 3; j++) { const k = idx[i * 3 + j], b = bary[i * 3 + j]; x += uv[k * 2] * b; y += uv[k * 2 + 1] * b; }
      const q = (Math.min(h - 1, Math.max(0, Math.round(y * h))) * w + Math.min(w - 1, Math.max(0, Math.round(x * w)))) * 4;
      const [r, gg, bb] = [px[q] / 255, px[q + 1] / 255, px[q + 2] / 255], l = 0.3 * r + 0.59 * gg + 0.11 * bb;
      const cold = [0.93, 0.98, 1.07], sat = 0.55;
      col.set([r, gg, bb].map((v2, k) => Math.min(1, (l + (v2 - l) * sat) * cold[k] * 0.95 + 0.04)).concat(1), i * 4);
    }
    return col;
  }
}

const OWN_EVERY = 14; // coarse: about 8,000 of the 110,000 points

// The generated faces' skin, by lightness (Charlie, Nov 30): for each band of lightness, the
// average colour offset (r, g, b minus lightness) across all the template faces, so a
// visitor's skin can be given the wall's palette while keeping their own lightness. All
// castes together: the palette never follows a caste. Also the faces' lightness spread.
const BANDS = 24;
const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
function skinPalette(cols) {
  const sum = Array.from({ length: BANDS }, () => [0, 0, 0, 0]);
  let s = 0, s2 = 0, n = 0;
  for (const col of cols) for (let i = 0; i < col.length; i += 4 * 7) {
    if (col[i + 3] < 0.9) continue;
    const L = lum(col[i], col[i + 1], col[i + 2]), b = Math.min(BANDS - 1, Math.floor(L * BANDS));
    for (let c = 0; c < 3; c++) sum[b][c] += col[i + c] - L;
    sum[b][3]++; s += L; s2 += L * L; n++;
  }
  const off = sum.map((v) => (v[3] ? v.slice(0, 3).map((x) => x / v[3]) : null));
  for (let b = 0; b < BANDS; b++) if (!off[b]) { // empty bands take the nearest filled one
    for (let d = 1; d < BANDS; d++) { const o = off[b - d] ?? off[b + d]; if (o) { off[b] = o; break; } }
  }
  const mean = s / n;
  return { off, mean, sd: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}

// The visitor as one of the wall's faces (Charlie, Nov 30: "it doesn't match"): their
// straight-on shape with the capped feature shift, in the wall faces' picture frame, and
// their skin from the camera now, warped onto it. The webcam's colour cast is taken out
// (grey world on the face), their own lightness kept, its contrast brought to the wall
// faces', and the colour taken from the wall faces' palette at that lightness, with a
// little of their own left in (lips, eyes). The hairline is read a little inwards.
// Returns { url (JPEG of the picture), shape (468 x 2 pixels), mini (for the link) } or null.
FaceCloud.prototype.keptFace = function keptFace(caste = this.caste, share = this.target, { look = true } = {}) {
  if (WALL_SKIN !== 'own' || !this.ready || !this.world || !this.uv || !this.marks[caste]) return null;
  const v = this.video, vw = v.videoWidth, vh = v.videoHeight;
  if (!vw || !vh) return null;
  const W = PIC_W, H = PIC_H, s3 = keptShape(this.world, this.marks[caste], share * SHIFT_CAP);
  const dst = new Float32Array(N * 2), src = new Float32Array(N * 2), uv = this.uv;
  for (let i = 0; i < N; i++) { dst[i * 2] = (s3[i * 3] + 1) * (W / 2); dst[i * 2 + 1] = H / 2 - s3[i * 3 + 1] * (W / 2); }
  if (this.wallMean) fitTo(dst, this.wallMean); // the stand-ins' size and place; their own proportions inside
  // read the top of the oval (the hairline) from a little further in, towards the nose
  const nx = uv[1 * 2] * vw, ny = uv[1 * 2 + 1] * vh, top = new Set(OVAL.filter((i) => dst[i * 2 + 1] < H * 0.3));
  for (let i = 0; i < N; i++) {
    const x = uv[i * 2] * vw, y = uv[i * 2 + 1] * vh, k = top.has(i) ? 0.14 : 0;
    src[i * 2] = x + (nx - x) * k; src[i * 2 + 1] = y + (ny - y) * k;
  }
  const frame = new OffscreenCanvas(vw, vh); frame.getContext('2d').drawImage(v, 0, 0);
  const d = warp(frame, src, dst, this.tris, W, H).getContext('2d').getImageData(0, 0, W, H).data;
  // the face's own cast and lightness
  const m = [0, 0, 0]; let n = 0, s = 0, s2 = 0;
  for (let p = 0; p < W * H; p++) if (d[p * 4 + 3] > 250) { for (let c = 0; c < 3; c++) m[c] += d[p * 4 + c]; n++; }
  if (n < 500) return null;
  const grey = (m[0] + m[1] + m[2]) / 3, gain = m.map((x) => grey / Math.max(1, x));
  for (let p = 0; p < W * H; p++) if (d[p * 4 + 3] > 250) { const L = lum(d[p * 4] * gain[0], d[p * 4 + 1] * gain[1], d[p * 4 + 2] * gain[2]) / 255; s += L; s2 += L * L; }
  const mean = s / n, sd = Math.sqrt(Math.max(1e-6, s2 / n - mean * mean)), k = Math.min(1.5, Math.max(0.7, this.palette.sd / sd));
  const out = new ImageData(W, H), o = out.data;
  for (let p = 0; p < W * H; p++) {
    const a = d[p * 4 + 3] > 8 ? 1 : 0; // the warp's triangle seams are part-covered: take their colour, not the ground's
    const rgb = [0, 1, 2].map((c) => (d[p * 4 + c] * gain[c]) / 255), L0 = lum(...rgb);
    const L = Math.min(1, Math.max(0, mean + (L0 - mean) * k)); // their lightness, the wall's contrast
    const off = this.palette.off[Math.min(BANDS - 1, Math.floor(L * BANDS))];
    for (let c = 0; c < 3; c++) {
      const col = L + off[c] + (rgb[c] - L0) * 0.3;
      o[p * 4 + c] = Math.round(Math.min(1, Math.max(0, col)) * 255 * a + 238 * (1 - a)); // on the wall faces' pale ground
    }
    o[p * 4 + 3] = 255;
  }
  // the stand-ins' rendered look on top (offspring.js RENDERED): waxy skin, lit from the upper left, sheen and rim
  if (look) renderedLook(o, Uint8Array.from({ length: W * H }, (_, p) => (d[p * 4 + 3] > 8 ? 1 : 0)), dst, this.tris, this.verts, W, H);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d').putImageData(out, 0, 0);
  // the same face as the wall's dots, drawn large for the visitor's phone (screen.js uploads it)
  const still = this.phoneStill(templateCloud(dst, { d: o, w: W, h: H }, this.verts, this.sample));
  return { url: cv.toDataURL('image/jpeg', 0.88), shape: dst, mini: packFace(dst, { d: o, w: W, h: H }), still };
};

// The kept face as the wall draws it (the same dots from the same picture), 600 x 750 on the
// wall faces' pale ground, for the take-home page. Returns a PNG data URL.
FaceCloud.prototype.phoneStill = function phoneStill({ pos, col }, W = 600) {
  const H = Math.round((W * PIC.H) / PIC.W);
  if (!this.phone) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setClearColor(0xeeeeee);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.sample.count * 3), 3));
    g.setAttribute('col', new THREE.BufferAttribute(new Float32Array(this.sample.count * 4), 4));
    g.setAttribute('rand', new THREE.BufferAttribute(this.rand, 4));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { px: { value: 1 } },
      vertexShader: `attribute vec4 col, rand; uniform float px; varying vec4 vCol;
        void main() { vCol = col; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = px * rand.w; }`,
      fragmentShader: `varying vec4 vCol;
        void main() { vec2 d = gl_PointCoord - 0.5; float g = exp(-dot(d, d) * 11.0); if (vCol.a * g < 0.02) discard; gl_FragColor = vec4(vCol.rgb, vCol.a * g * 0.95); }`,
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(pts);
    this.phone = { r, pts, scene, cam: new THREE.OrthographicCamera(-1, 1, PIC.H / PIC.W, -PIC.H / PIC.W, -10, 10) };
  }
  const { r, pts, scene, cam } = this.phone, g = pts.geometry;
  r.setSize(W, H, false);
  g.attributes.position.array.set(pos); g.attributes.position.needsUpdate = true;
  g.attributes.col.array.set(col); g.attributes.col.needsUpdate = true;
  pts.material.uniforms.px.value = (W / 240) * 3.2 * 0.8; // the wall's fine dots, at this size
  r.render(scene, cam);
  return r.domElement.toDataURL('image/png');
};

// Landmarks that hold still whatever the face does: eye corners, nose bridge and tip, mouth
// corners, chin, cheek edges.
const STEADY = [33, 133, 362, 263, 168, 6, 1, 4, 61, 291, 152, 234, 454];
// Moves, turns and scales shape (468 x 2, in place) to sit on target as closely as it can
// on the steady landmarks: a similarity (no stretching), so the face keeps its proportions.
export function fitTo(shape, target, idx = STEADY) {
  const c = (P) => [0, 1].map((k) => idx.reduce((s, i) => s + P[i * 2 + k], 0) / idx.length);
  const [sx, sy] = c(shape), [tx, ty] = c(target);
  let a = 0, b = 0, ss = 0;
  for (const i of idx) {
    const x = shape[i * 2] - sx, y = shape[i * 2 + 1] - sy, u = target[i * 2] - tx, v = target[i * 2 + 1] - ty;
    a += x * u + y * v; b += x * v - y * u; ss += x * x + y * y;
  }
  const k = Math.hypot(a, b) / ss, th = Math.atan2(b, a), cs = Math.cos(th) * k, sn = Math.sin(th) * k;
  for (let i = 0; i < N; i++) {
    const x = shape[i * 2] - sx, y = shape[i * 2 + 1] - sy;
    shape[i * 2] = tx + cs * x - sn * y; shape[i * 2 + 1] = ty + sn * x + cs * y;
  }
  return shape;
}