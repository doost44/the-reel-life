// The mirror's face as points (Charlie, Nov 29): the visitor's live face from the webcam,
// rebuilt as a 3D cloud of soft points (their tracked points for the shape and depth,
// the camera picture for the colour), drawn with Three.js. As the machine sorts them,
// their features shift towards their caste's face by the caste's share (castes.js
// FACE_BLEND), Charlie, Nov 29: the eyes, nose, mouth and jaw take the other face's
// measurements while the head keeps its own place and turn, and the skin stays theirs
// (each point carries its own pixel as it moves). Points move unevenly, a little ahead
// or behind, so the change shows as small shifts in the grain, not a swap. Only past
// half does the caste face's tone start to seep into the skin.
//
// Nothing is kept: the cloud reads the live picture each frame and holds no copy of it.
import * as THREE from './vendor/three/three.module.js';
import { CONFIG } from './config.js';
import { trianglesFromObj, verticesFromObj } from './offspring.js';
import { N } from './offspring.js';
import { sampleMesh, templateCloud, templateMarks, featureShift, keptShape, pointRand, liveFrame, PIC } from './points.js';

const COUNT = Number(new URLSearchParams(location.search).get('points')) || 110000; // ?points= for slow machines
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
    this.sample = sample; this.rand = pointRand(sample, shapes.Invalid);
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
    const T = this.templates.Invalid;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)); // set in the shader
    g.setAttribute('idx', new THREE.BufferAttribute(sample.idx, 3));
    g.setAttribute('bary', new THREE.BufferAttribute(sample.bary, 3));
    g.setAttribute('colT', new THREE.BufferAttribute(T.col.slice(), 4));
    g.setAttribute('rand', new THREE.BufferAttribute(rand, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { lm: { value: this.lm }, cam: { value: this.cam }, share: { value: 0 }, stir: { value: 0 }, px: { value: 1 }, seen: { value: 0 } },
      vertexShader: `
        attribute vec3 idx, bary; attribute vec4 colT, rand;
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
          // the skin stays yours; past half, the caste face's tone seeps in
          vec4 c = mix(own, vec4(colT.rgb, own.a), 0.45 * smoothstep(0.5, 1.0, share) * step(rand.x, share));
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
    this.world = world;
    const shift = this.caste ? featureShift(world, this.marks[this.caste]) : null, d = this.lm.image.data;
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
    this.caste = caste;
    this.geo.attributes.colT.array.set(this.templates[caste].col);
    this.geo.attributes.colT.needsUpdate = true;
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

  reset() { this.share = this.target = 0; this.stir = 0; this.caste = null; this.world = null; this.mat && (this.mat.uniforms.seen.value = 0); }

  // The machine's version of the visitor, for the wall (Charlie, Nov 28-29): their own face
  // shape, straight on and shifted by the caste's share, drawn as points in the caste face's
  // skin. No camera colour is used, so no photo of them leaves the mirror. Returns a PNG
  // data URL the size of a wall face's picture, on the same pale ground, or null.
  portrait(caste = this.caste, share = this.target, W = 240) {
    if (!this.ready || !this.world || !this.marks[caste]) return null;
    const H = Math.round((W * PIC.H) / PIC.W), { count, idx, bary } = this.sample;
    const shape = keptShape(this.world, this.marks[caste], share), col = this.templates[caste].col;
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
    this.stillPts.material.uniforms.px.value = (W / 240) * 3.2;
    this.still.render(this.stillScene, this.stillCam);
    return this.still.domElement.toDataURL('image/png');
  }
}
