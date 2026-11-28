// Inlines the modules and the CSS into one HTML file (for sharing a preview
// without a server). Usage: node tools/bundle.mjs --sim > dist/preview.html
import { readFileSync } from 'node:fs';
const order = ['bus', 'castes', 'stages', 'visitors', 'visit', 'tasks', 'screen', 'sim'];
const strip = (src) => src.replace(/^import .*$/gm, '').replace(/^export /gm, '');
const js = order.map((m) => `// ---- js/${m}.js\n${strip(readFileSync(`js/${m}.js`, 'utf8'))}`).join('\n');
let html = readFileSync('exhibit.html', 'utf8');
const main = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
html = html.replace(/<link rel="stylesheet" href="greybox.css">/, `<style>\n${readFileSync('greybox.css', 'utf8')}</style>`)
  .replace(/<script type="module">[\s\S]*?<\/script>/, () => `<script type="module">\n${js}\n// ---- exhibit\n${strip(main)}</script>`);
// The shared preview always opens with the sim panel.
if (process.argv.includes('--sim')) html = html.replace("new URLSearchParams(location.search).has('sim')", 'true');
process.stdout.write(html);
