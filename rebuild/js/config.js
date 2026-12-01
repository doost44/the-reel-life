// Settings that change per install. The profile page is static and public; the
// visitor's profile travels inside the link (after the #) and never reaches it.
export const CONFIG = {
  profileBase: 'https://doost44.github.io/the-reel-life/rebuild/profile.html',
  wallColumns: { Alpha: 4, Beta: 8, Gamma: 10, Delta: 12, Epsilon: 14 },   // 48 faces
  channel: 'reel-life',
  mediapipe: '../web/vendor/mediapipe', // relative to the page; the preview bundle carries its own copy
  faceModel: 'face_landmarker.task',
  faceMesh: 'canonical_face_model.obj',  // MediaPipe's face mesh (triangles and depth), beside the model
  cloud: true,                          // the mirror shows the face as points (cloud.js); false keeps the plain camera picture
  camera: { mirrored: false },          // true if the webcam already mirrors its picture
  faces: './assets/offspring',          // generated faces (tools/faces): wall/, templates/, templates-cut/; relative to the page
};
export const WALL_FACES = Object.values(CONFIG.wallColumns).reduce((a, b) => a + b, 0);
