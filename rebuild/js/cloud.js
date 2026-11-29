// The mirror's face as points (Charlie, Nov 29): the visitor's live face from the webcam,
// rebuilt as a 3D cloud of soft points (their tracked points for the shape and depth,
// the camera picture for the colour), drawn with Three.js. As the machine sorts them,
// the cloud moves towards their caste's face by the caste's share (castes.js FACE_BLEND):
// the shape drifts as a whole, and each point's colour turns over once the share passes
// that point's own threshold. While the share is changing, the points near their turn
// scatter, so the change shows as grain in the air, not as a fade.
//
// Nothing is kept: the cloud reads the live picture each frame and holds no copy of it.
import * as THREE from './vendor/three/three.module.js';
import { CONFIG } from './config.js';
import { trianglesFromObj, verticesFromObj } from './offspring.js';
import { N } from './offspring.js';
import { sampleMesh, templateCloud, pointRand, liveFrame } from './points.js';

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
    this.build(sample, pointRand(sample, shapes.Invalid));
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

    this.lm = new THREE.DataTexture(new Float32Array(N * 2 * 4), N, 2, THREE.RGBAFormat, THREE.FloatType);
    this.cam = new THREE.VideoTexture(this.video);
    const g = this.geo = new THREE.BufferGeometry();
    const T = this.templates.Invalid;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3)); // set in the shader
    g.setAttribute('idx', new THREE.BufferAttribute(sample.idx, 3));
    g.setAttribute('bary', new THREE.BufferAttribute(sample.bary, 3));
    g.setAttribute('posT', new THREE.BufferAttribute(T.pos.slice(), 3));
    g.setAttribute('colT', new THREE.BufferAttribute(T.col.slice(), 4));
    g.setAttribute('rand', new THREE.BufferAttribute(rand, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { lm: { value: this.lm }, cam: { value: this.cam }, share: { value: 0 }, stir: { value: 0 }, px: { value: 1 }, seen: { value: 0 } },
      vertexShader: `
        attribute vec3 idx, bary, posT; attribute vec4 colT, rand;
        uniform sampler2D lm, cam; uniform float share, stir, px, seen;
        varying vec4 vCol;
        float h(float n) { return fract(sin(n) * 43758.5453); }
        vec3 W(float i) { return texelFetch(lm, ivec2(int(i), 0), 0).xyz; }
        vec2 U(float i) { return texelFetch(lm, ivec2(int(i), 1), 0).xy; }
        void main() {
          vec3 live = W(idx.x) * bary.x + W(idx.y) * bary.y + W(idx.z) * bary.z;
          vec2 uv = U(idx.x) * bary.x + U(idx.y) * bary.y + U(idx.z) * bary.z;
          vec4 own = vec4(texture(cam, vec2(uv.x, 1.0 - uv.y)).rgb, seen);
          // the shape drifts as a whole; each point's colour turns once the share passes its threshold
          vec3 pos = mix(live, posT, smoothstep(0.0, 1.0, share));
          float turned = smoothstep(rand.x - 0.04, rand.x + 0.04, share);
          vec4 c = mix(own, colT, turned);
          // while the share moves, points near their turn are thrown about, the edges most
          float near = 1.0 - smoothstep(0.0, 0.22, abs(share - rand.x));
          float fly = stir * (0.25 + near);
          float a = rand.y * 6.2832, e = rand.z;
          vec3 dir = normalize(vec3(cos(a) + pos.x * 1.5, sin(a) * 0.7 + pos.y * 0.8 + 0.35, h(rand.y * 91.0) - 0.3));
          pos += dir * fly * (0.02 + 0.3 * e * e * e) * (0.4 + h(rand.y * 13.0));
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
    const d = this.lm.image.data;
    for (let i = 0; i < N; i++) {
      d.set([world[i * 3], world[i * 3 + 1], world[i * 3 + 2], 1], i * 4);
      d.set([uv[i * 2], uv[i * 2 + 1], 0, 1], (N + i) * 4);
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
    const T = this.templates[caste];
    this.geo.attributes.posT.array.set(T.pos); this.geo.attributes.colT.array.set(T.col);
    this.geo.attributes.posT.needsUpdate = this.geo.attributes.colT.needsUpdate = true;
    this.stir = Math.max(this.stir, 0.6); // a new face: the turned points are shaken loose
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

  reset() { this.share = this.target = 0; this.stir = 0; this.caste = null; this.mat && (this.mat.uniforms.seen.value = 0); }
}
