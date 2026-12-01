// Inlines the modules and the CSS into one HTML file (for sharing a preview
// without a server), and copies the standalone profile page beside it.
// Usage: node tools/bundle.mjs --sim > dist/preview.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const order = ['bus', 'castes', 'stages', 'visitors', 'config', 'vendor/qrcode', 'qr', 'face', 'offspring', 'points', 'cloud', 'eye', 'visit', 'tests', 'wall', 'screen', 'sim'];
const strip = (src) => src.replace(/^import .*$/gm, '').replace(/^export default .*$/gm, '').replace(/^export /gm, '');
const js = order.map((m) => `// ---- js/${m}.js\n${strip(readFileSync(`js/${m}.js`, 'utf8'))}`).join('\n');
let html = readFileSync('exhibit.html', 'utf8');
const main = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
html = html.replace(/<link rel="stylesheet" href="greybox.css">/, `<style>\n${readFileSync('greybox.css', 'utf8')}</style>`)
  // Three.js stays a module of its own, published beside the page (three/...)
  .replace(/<script type="module">[\s\S]*?<\/script>/, () => `<script type="module">\nimport * as THREE from './three/three.module.js';\n${js}\n// ---- exhibit\n${strip(main)}</script>`);
// The shared preview always opens with the sim panel.
if (process.argv.includes('--sim')) html = html.replace("params.has('sim')", 'true');
// The preview carries MediaPipe beside it (published as mediapipe/...).
html = html.replace("mediapipe: '../web/vendor/mediapipe'", "mediapipe: './mediapipe'")
  .replace("faceModel: 'face_landmarker.task'", "faceModel: 'face_landmarker.task.wasm'") // the preview host serves only known file types
  .replace("faces: './assets/offspring'", "faces: './faces'"); // and the generated faces (published as faces/...)
mkdirSync('dist', { recursive: true });
writeFileSync('dist/profile.html', readFileSync('profile.html', 'utf8'));
process.stdout.write(html);
