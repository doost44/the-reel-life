// The wall's faces as living points (Charlie, Nov 30): each stand-in face is rebuilt as a
// cloud of soft dots, the same kind as the mirror's (points.js templateCloud: x, y from its
// picture's landmarks, depth from the canonical face, colour from its skin), and the head
// sways slowly on its own clock while the dots tremble a little in place. One WebGL canvas
// lies over the whole wall; every face is in one geometry and drawn in one call, each point
// placed into its tile's picture box by the shader, so the wall costs one draw a frame next
// to the mirror. The grid, labels and your tile stay plain HTML (wall.js). Without WebGL2
// the pictures stay as they are.
import * as THREE from './vendor/three/three.module.js';
import { CONFIG } from './config.js';
import { trianglesFromObj, verticesFromObj, seeded } from './offspring.js';
import { sampleMesh, templateCloud, pointRand } from './points.js';
import { canCloud } from './cloud.js';

const COUNT = Number(new URLSearchParams(location.search).get('wallpoints')) || 32000; // per face: fine dots, so the faces can be told apart (Charlie, Nov 30)
const MAX = 72;     // faces the shader can hold: the 48, plus the visitors (Invalid keeps 20)
const FPS = 30;     // the sway is slow; half rate leaves the GPU to the mirror
// Now and then one face jolts its head left or right (Charlie, Nov 30): snaps 10-15 degrees in
// 0.15 s, holds, eases back. One somewhere on the wall every 20-40 s, never two at once.
const JOLT = { every: [20, 40], deg: [10, 15], snap: 0.15, hold: 0.6, back: 1.4 };
const JOLT_TEST = Number(new URLSearchParams(location.search).get('jolt')) || 0; // ?jolt=3: one every 3 s, to see it
// The tiles crop into the picture (greybox.css .tile.pic b: auto 128%, at 50% 46%); the same
// framing in the cloud's frame (picture 2 wide, 2.5 tall, centred on the origin):
const CROP = 1.28, HALF_H = 2.5 / 2 / CROP, HALF_W = HALF_H * 0.75, CENTRE_Y = 1.25 - 2.5 * ((0.5 + 0.46 * (CROP - 1)) / CROP);
// dot size per pixel of tile width: the mirror's dots (3.2 px per 240 px of picture at 110k
// points), thinned out to COUNT; about a quarter of the first wall's dots (7000 at 0.8): fine
// grain, so the faces read (Charlie, Nov 30, twice)
const DOT = 0.45 * 3.2 * (CROP / 0.75 / 1.25 / 240) * Math.sqrt(110000 / COUNT);

const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
function pixels(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  return { d: g.getImageData(0, 0, img.width, img.height).data, w: img.width, h: img.height };
}

const vertexShader = `
  attribute vec4 col, rand; attribute float face;
  uniform vec4 rects[${MAX}], amp[${MAX}], freq[${MAX}];  // tile box (px, from bottom-left); sway sizes; sway speeds
  uniform vec2 screen; uniform float time, dpr;
  uniform vec3 jolt;  // the jolting face, its start time, its angle (radians, signed)
  varying vec4 vCol; varying vec4 vRect;
  const vec4 FRAME = vec4(${HALF_W.toFixed(5)}, ${HALF_H.toFixed(5)}, ${CENTRE_Y.toFixed(5)}, ${DOT.toFixed(6)});
  void main() {
    int f = int(face + 0.5);
    vec4 r = rects[f], A = amp[f], F = freq[f];
    if (r.z < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }  // not on the wall now
    // the head's own slow sway: turning, nodding a little, tilting a little
    float yaw = sin(time * F.x + A.w) * A.x + sin(time * F.x * 2.3 + A.w * 0.7) * A.x * 0.25;
    // the rare jolt: a fast snap, a hold, an eased return
    if (int(jolt.x + 0.5) == f) {
      float j = time - jolt.y;
      yaw += jolt.z * (smoothstep(0.0, ${JOLT.snap.toFixed(2)}, j) - smoothstep(${(JOLT.snap + JOLT.hold).toFixed(2)}, ${(JOLT.snap + JOLT.hold + JOLT.back).toFixed(2)}, j));
    }
    float pitch = sin(time * F.y + A.w * 1.3) * A.y, roll = sin(time * F.z + A.w * 2.1) * A.z;
    // each dot trembles on its own, the edges a little more: the face is read, not printed
    float a = rand.y * 6.2832, s = time * (0.7 + rand.x * 0.9) + F.w;
    vec3 p = position + vec3(cos(a + s), sin(a * 1.7 + s * 1.3), 0.0) * (0.004 + 0.012 * rand.z * rand.z);
    float cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch), cr = cos(roll), sr = sin(roll);
    p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
    p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);
    p = vec3(cr * p.x - sr * p.y, sr * p.x + cr * p.y, p.z);
    // into the tile's box, framed like its picture
    vec2 local = vec2(p.x / FRAME.x, (p.y - FRAME.z) / FRAME.y) * 0.5 + 0.5;
    vec2 px = r.xy + local * r.zw;
    gl_Position = vec4(px / screen * 2.0 - 1.0, 0.0, 1.0);
    gl_PointSize = max(1.0, FRAME.w * r.z * dpr * rand.w);  // never below a pixel, or dots vanish
    vCol = col; vRect = r * dpr;
  }`;
const fragmentShader = `
  varying vec4 vCol; varying vec4 vRect;
  void main() {
    vec2 q = gl_FragCoord.xy - vRect.xy;
    if (q.x < 0.0 || q.y < 0.0 || q.x > vRect.z || q.y > vRect.w) discard;  // stay inside the tile
    vec2 d = gl_PointCoord - 0.5;
    float g = exp(-dot(d, d) * 11.0); // a soft gaussian dot
    if (vCol.a * g < 0.02) discard;
    gl_FragColor = vec4(vCol.rgb, vCol.a * g * 0.95);
  }`;

export class WallCloud {
  constructor(root) { this.root = root; }

  async start() {
    if (!canCloud()) return false;
    const base = new URL(CONFIG.mediapipe, location.href).href.replace(/\/$/, '');
    const dir = new URL(`${CONFIG.faces}/wall`, location.href).href;
    const obj = await (await fetch(`${base}/${CONFIG.faceMesh}`)).text();
    const tris = trianglesFromObj(obj), verts = verticesFromObj(obj);
    const shapes = await (await fetch(`${dir}/shapes.json`)).json();
    const names = Object.keys(shapes);
    // one sample for every face, the visitors' too: the same spots, the same dots
    this.sample = sampleMesh(tris, names.map((k) => shapes[k]), COUNT);
    this.rand = pointRand(this.sample, shapes[names[0]]);
    this.verts = verts;
    this.faces = new Map(); // key -> { pos, col }: every face loaded, stand-ins and visitors
    this.loading = new Set();
    const clouds = await Promise.all(names.map(async (k) => templateCloud(shapes[k], pixels(await load(`${dir}/${k}.png`)), verts, this.sample)));
    names.forEach((k, i) => this.faces.set(k, clouds[i]));

    // each head's sway, per slot: sizes (yaw, pitch, roll in radians, a phase) and speeds (rad/s, a tremble phase)
    const r = seeded(30), v = () => new THREE.Vector4();
    const amp = Array.from({ length: MAX }, () => new THREE.Vector4(0.07 + r() * 0.06, 0.025 + r() * 0.025, 0.015 + r() * 0.02, r() * 100));
    const freq = Array.from({ length: MAX }, () => new THREE.Vector4(0.09 + r() * 0.07, 0.06 + r() * 0.06, 0.05 + r() * 0.05, r() * 100));
    this.rects = Array.from({ length: MAX }, v);
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, vertexShader, fragmentShader,
      uniforms: { rects: { value: this.rects }, amp: { value: amp }, freq: { value: freq }, screen: { value: new THREE.Vector2() }, time: { value: 0 }, dpr: { value: 1 }, jolt: { value: new THREE.Vector3(-1, -100, 0) } } });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.mat); this.points.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.points);
    this.camera = new THREE.Camera();
    this.rebuild();

    const rd = this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, premultipliedAlpha: false });
    rd.setPixelRatio(Math.min(2, devicePixelRatio));
    rd.setClearColor(0x000000, 0);
    rd.domElement.className = 'wall-cloud';
    document.body.append(rd.domElement);
    this.root.classList.add('clouded');
    this.t0 = performance.now(); this.last = 0;
    const loop = (now) => { if (now - this.last >= 1000 / FPS - 2) { this.last = now; this.draw(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    return true;
  }

  // The faces on the wall now (a tile in the page) go into one geometry, a slot each; faces
  // no longer on the wall are let go. Runs when a visitor's face arrives, not every frame.
  rebuild() {
    const shown = new Set([...this.root.querySelectorAll('.tile[data-face]')].map((t) => t.dataset.face));
    for (const k of this.faces.keys()) if (!shown.has(k)) this.faces.delete(k);
    const keys = [...this.faces.keys()].slice(0, MAX), n = keys.length;
    const pos = new Float32Array(n * COUNT * 3), col = new Float32Array(n * COUNT * 4), rnd4 = new Float32Array(n * COUNT * 4), face = new Float32Array(n * COUNT);
    keys.forEach((k, i) => { const c = this.faces.get(k); pos.set(c.pos, i * COUNT * 3); col.set(c.col, i * COUNT * 4); rnd4.set(this.rand, i * COUNT * 4); face.fill(i, i * COUNT, (i + 1) * COUNT); });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('col', new THREE.BufferAttribute(col, 4));
    g.setAttribute('rand', new THREE.BufferAttribute(rnd4, 4));
    g.setAttribute('face', new THREE.BufferAttribute(face, 1));
    this.points.geometry.dispose(); this.points.geometry = g;
    this.index = new Map(keys.map((k, i) => [k, i]));
  }

  // A visitor's face (wall.js faceData: their picture and shape, made like a stand-in's),
  // turned into dots exactly as the stand-ins are.
  async addFace(key, { url, shape }) {
    if (this.loading.has(key)) return;
    this.loading.add(key);
    try {
      const cloud = templateCloud(Float32Array.from(shape), pixels(await load(url)), this.verts, this.sample);
      this.faces.set(key, cloud);
      this.rebuild();
    } catch (e) { console.warn('wall: a visitor face could not be drawn', e); }
    this.loading.delete(key);
  }
  // seconds to the next jolt, counted from the end of the last one
  gap() { return JOLT_TEST || JOLT.every[0] + Math.random() * (JOLT.every[1] - JOLT.every[0]); }

  draw() {
    const rd = this.renderer, W = innerWidth, H = innerHeight, u = this.mat.uniforms;
    if (W !== this.w || H !== this.h) { this.w = W; this.h = H; rd.setSize(W, H); }
    for (const q of this.rects) q.set(0, 0, 0, 0);
    for (const tile of this.root.querySelectorAll('.tile[data-face]')) {
      const i = this.index.get(tile.dataset.face), b = tile.querySelector('b');
      if (i === undefined) { if (tile.face) this.addFace(tile.dataset.face, tile.face); continue; }
      if (!b) continue;
      const q = b.getBoundingClientRect();
      if (q.bottom > 0 && q.top < H) this.rects[i].set(q.left, H - q.bottom, q.width, q.height);
    }
    u.screen.value.set(W, H); u.dpr.value = rd.getPixelRatio();
    const t = u.time.value = (performance.now() - this.t0) / 1000;
    this.nextJolt ??= t + this.gap();
    if (t >= this.nextJolt) {
      const on = [...this.rects.keys()].filter((i) => this.rects[i].z > 0);
      if (on.length) {
        const deg = JOLT.deg[0] + Math.random() * (JOLT.deg[1] - JOLT.deg[0]);
        u.jolt.value.set(on[Math.floor(Math.random() * on.length)], t, (Math.random() < 0.5 ? -1 : 1) * deg * Math.PI / 180);
      }
      this.nextJolt = t + JOLT.snap + JOLT.hold + JOLT.back + this.gap(); // the last one finishes first
    }
    rd.render(this.scene, this.camera);
  }
}
