// The camera: the visitor's webcam, read by MediaPipe's Face Landmarker
// (vendored in web/vendor/mediapipe, so it runs offline). It shows the live
// picture in the mirror's face pane with the tracker's box on it, and turns
// each face into bus events through FaceReader (face.js).
//
// While the visitor scrolls it also keeps a few small face frames and an
// average of their expression, for the Beta and Gamma tests. Those live in
// memory only and are dropped at the wipe. Nothing is saved or sent.
//
// What the wall keeps (Charlie, Nov 28): the machine's version of the visitor,
// drawn from the tracker's points only (the shape it measured, no pixels of the
// photo). It is handed to the wall at the proof and lives there until the show ends.
//
// The mirror shows the face as points (cloud.js) when the browser can: the live
// picture is hidden and only feeds the points' colours, and the tracker box becomes a
// fixed frame with the head's readouts.
import { FaceReader, box, interest, restingRead, yaw } from './face.js';
import { CONFIG } from './config.js';
import { FACE_BLEND } from './castes.js';
import { FaceCloud, canCloud } from './cloud.js';

const KEEP_FRAMES = 18, FRAME_EVERY = 2.5, FRAME_W = 120, FRAME_H = 150;

export class Eye {
  constructor(bus) {
    this.bus = bus;
    this.status = 'off';
    this.reader = new FaceReader({ mirrored: CONFIG.camera.mirrored });
    this.face = null; this.stage = 'idle';
    this.clear();
    bus.on('stage', (s) => {
      this.stage = s.stage;
      // the wall's version of the visitor: one of its faces, made from theirs (cloud.keptFace:
      // a picture and a shape the wall draws as dots, and a small copy for the take-home link);
      // with ?wallskin=caste, or no cloud, a flat picture as before
      if (['sorted', 'proof'].includes(s.stage) && this.lastFace) {
        const caste = s.stage === 'proof' ? s.outcome?.to : s.verdict?.caste, share = FACE_BLEND[caste] ?? 1;
        const kept = this.cloud?.ready ? this.cloud.keptFace(caste, share) : null;
        if (kept) this.bus.emit('face.kept', { url: kept.url, shape: Array.from(kept.shape, (v) => Math.round(v * 10) / 10), mini: kept.mini, still: kept.still });
        else {
          const url = this.cloud?.ready ? this.cloud.portrait(caste, share) : null;
          this.bus.emit('face.kept', { url: url ?? this.sketch(this.lastFace) });
        }
      }
      if (['wipe', 'reset', 'idle'].includes(s.stage)) this.clear();
      if (['reset', 'idle'].includes(s.stage)) this.cloud?.reset();
    });
    bus.on('face.anchor', () => this.reader.reanchor());
  }

  clear() { this.kept = []; this.lastKept = -Infinity; this.sum = {}; this.samples = 0; this.lastFace = null; }

  // The machine's drawing of a face: its tracked points as dots, mirrored, no photo.
  sketch(face, W = 90, H = 120) {
    const b = box(face.points), k = Math.min((W * 0.8) / b.w, (H * 0.8) / b.h);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#d8d8d8';
    for (let i = 0; i < face.points.length; i += 3) {
      const x = W / 2 - (face.points[i] - (b.x + b.w / 2)) * k, y = H / 2 + (face.points[i + 1] - (b.y + b.h / 2)) * k;
      g.fillRect(x, y, 1, 1);
    }
    return c.toDataURL('image/png');
  }

  setStatus(status) { this.status = status; this.bus.emit('eye.status', { status }); }

  // Puts the live picture and the tracker box into the mirror's face pane.
  attach(pane, outline) { this.pane = pane; this.outline = outline; if (this.video) this.place(); }

  place() {
    if (!this.pane || this.video.parentNode === this.pane) return;
    this.video.className = 'live';
    this.pane.prepend(this.video);
    if (CONFIG.cloud && canCloud()) this.startCloud();
  }

  async startCloud() {
    try {
      this.cloud = new FaceCloud(this.video);
      await this.cloud.load();
      this.pane.prepend(this.cloud.canvas);
      this.pane.parentNode.classList.add('cloud-on');
      if (this.outline) { this.outline.removeAttribute('style'); this.outline.classList.add('tracking'); }
      this.readout = document.createElement('span'); this.readout.className = 'readout';
      this.outline?.append(this.readout);
      if (this.pending) this.cloud.morph(...this.pending);
    } catch (e) {
      console.error('Face as points could not start; showing the camera picture:', e);
      this.cloud = null;
    }
  }

  // Where the mirror's face is heading (from the screen's blend): the caste's face, by its share.
  morph(caste, share) {
    this.pending = [caste, share];
    this.cloud?.ready && this.cloud.morph(caste, share);
  }

  async start() {
    if (this.status === 'on' || this.status === 'starting') return;
    this.setStatus('starting');
    try {
      if (!navigator.mediaDevices) throw new Error('the camera needs this page opened from localhost or https');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }, audio: false }); // wide: most webcams see more of the room at 16:9 (Charlie, Nov 30)
      this.video = document.createElement('video');
      Object.assign(this.video, { muted: true, playsInline: true, srcObject: stream });
      await this.video.play();
      this.place();
      const base = new URL(CONFIG.mediapipe, location.href).href.replace(/\/$/, '');
      const { FaceLandmarker, FilesetResolver } = await import(`${base}/vision_bundle.mjs`);
      const files = await FilesetResolver.forVisionTasks(`${base}/wasm`);
      const options = (delegate) => ({
        baseOptions: { modelAssetPath: `${base}/${CONFIG.faceModel}`, delegate },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
        // hold on to the face through bigger turns and near the frame's edges (defaults are 0.5)
        minFaceDetectionConfidence: 0.3, minFacePresenceConfidence: 0.3, minTrackingConfidence: 0.3,
      });
      try { this.landmarker = await FaceLandmarker.createFromOptions(files, options('GPU')); }
      catch { this.landmarker = await FaceLandmarker.createFromOptions(files, options('CPU')); }
      this.setStatus('on');
      this.loop();
    } catch (e) {
      console.error('Camera could not start:', e);
      this.setStatus(`failed: ${e?.name === 'NotAllowedError' ? 'camera not allowed' : e?.message ?? e}`);
    }
  }

  loop() {
    let last = 0, lastT = 0, lastDraw = performance.now();
    const step = () => {
      requestAnimationFrame(step);
      const now = performance.now();
      if (this.cloud?.ready) { // the points draw every frame; the tracker runs at its own pace below
        this.cloud.fit(this.pane.clientWidth, this.pane.clientHeight);
        this.cloud.render((now - lastDraw) / 1000); lastDraw = now;
      }
      if (now - last < 45 || this.video.readyState < 2) return; // about 20 a second is plenty
      last = now;
      const t = Math.max(now, lastT + 1); lastT = t; // MediaPipe wants its clock to move forward
      const result = this.landmarker.detectForVideo(this.video, t);
      const found = result.faceLandmarks?.[0];
      let face = null;
      if (found) {
        const points = new Float32Array(found.length * 3);
        found.forEach(({ x, y, z }, i) => points.set([x, y, z], i * 3));
        const shapes = {};
        for (const { categoryName, score } of result.faceBlendshapes?.[0]?.categories ?? []) shapes[categoryName] = score;
        face = { points, shapes };
      }
      this.face = face;
      if (face && ['you', 'assessing', 'sorted', 'task'].includes(this.stage)) this.lastFace = face;
      for (const { type, data } of this.reader.feed(face, now / 1000)) this.bus.emit(type, data);
      if (this.cloud?.ready) { this.cloud.update(face); this.showReadout(); } else this.drawBox(face);
      if (face && this.stage === 'assessing') this.keep(face, now / 1000);
    };
    requestAnimationFrame(step);
  }

  // Beside the fixed frame: what the machine reads off the head, and how far it has gone.
  showReadout() {
    if (!this.readout) return;
    const f = (v) => `${v < 0 ? '-' : '+'}${Math.abs(v).toFixed(1).padStart(5, '0')}°`, c = this.cloud;
    const name = c.caste && c.share > 0.005 ? `you → ${c.caste.toLowerCase()}` : 'you';
    this.readout.textContent = `${name}\nyaw   ${f(c.yaw)}\npitch ${f(c.pitch)}\nmorph ${c.share.toFixed(2)}`;
  }

  // The box around the face, mapped from the picture onto the pane (the picture fills
  // the pane, cropped, and is shown mirrored).
  drawBox(face) {
    const o = this.outline;
    if (!o) return;
    o.classList.toggle('tracking', !!face);
    if (!face || !this.pane) return;
    const b = box(face.points), W = this.pane.clientWidth, H = this.pane.clientHeight;
    const w = this.video.videoWidth, h = this.video.videoHeight, k = Math.max(W / w, H / h);
    const ox = (W - w * k) / 2, oy = (H - h * k) / 2;
    const left = W - (ox + (b.x + b.w) * w * k);
    Object.assign(o.style, { left: `${left}px`, top: `${oy + b.y * h * k}px`, width: `${b.w * w * k}px`, height: `${b.h * h * k}px` });
  }

  // A small frame of the face every few seconds while scrolling, with how interested it looks.
  keep(face, t) {
    for (const [k, v] of Object.entries(face.shapes)) this.sum[k] = (this.sum[k] ?? 0) + v;
    this.samples++;
    if (t - this.lastKept < FRAME_EVERY) return;
    this.lastKept = t;
    const b = box(face.points), w = this.video.videoWidth, h = this.video.videoHeight;
    const cx = (b.x + b.w / 2) * w, cy = (b.y + b.h / 2) * h, sh = b.h * h * 1.5, sw = sh * (FRAME_W / FRAME_H);
    const c = document.createElement('canvas'); c.width = FRAME_W; c.height = FRAME_H;
    const g = c.getContext('2d');
    g.translate(FRAME_W, 0); g.scale(-1, 1); // mirrored, as the visitor saw themselves
    g.drawImage(this.video, cx - sw / 2, cy - sh / 2, sw, sh, 0, 0, FRAME_W, FRAME_H);
    this.kept.push({ url: c.toDataURL('image/jpeg', 0.7), interest: interest(face.shapes, yaw(face.points)) });
    if (this.kept.length > KEEP_FRAMES) this.kept.splice(0, this.kept.length - KEEP_FRAMES);
  }

  // Nine frames spread across the scroll, for the Beta test.
  frames(n = 9) {
    if (this.kept.length < n) return [];
    return Array.from({ length: n }, (_, i) => this.kept[Math.round((i * (this.kept.length - 1)) / (n - 1))]);
  }

  // The resting face while scrolling, labelled, for the Gamma test.
  resting() {
    if (this.samples < 10) return null;
    const avg = Object.fromEntries(Object.entries(this.sum).map(([k, v]) => [k, v / this.samples]));
    return restingRead(avg);
  }
}
