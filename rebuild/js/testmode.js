// Test mode (Charlie, Nov 30): exhibit.html?test and wall.html?test record a walkthrough
// into rebuild/data/tests/<session>/ through the local server (tools/serve.py). Without
// ?test none of this loads, so the exhibit and the wall behave exactly as before.
//
// Exhibit: every bus event goes to events.jsonl (time from the session's start, the stage
// it happened in); at each new stage a picture of the mirror goes to shots/NN-stage.png;
// N, T and B open a note (an observation, something still to add, a bug), Enter saves it
// to notes.jsonl and Esc drops it; E, or the visit going back to idle, writes report.md.
// Wall: at each stage the exhibit announces, a picture of the wall goes to shots/NN-stage-wall.png.
import { CONFIG } from './config.js';

const API = '/api/test';
const TAGS = { n: ['note', 'Observation'], t: ['todo', 'Still to add'], b: ['bug', 'Bug'] };
const SHOT_DELAY = 700; // ms after a stage change: the screen has drawn it

const post = (path, body, type = 'application/x-ndjson') => fetch(`${API}/${path}`, { method: 'POST', headers: { 'Content-Type': type }, body });

// Bus data can carry big picture URLs and live objects: keep it small and plain.
function plain(v, depth = 0) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length > 300 ? `<${v.length} chars omitted>` : v;
  if (depth > 5 || typeof v === 'function') return undefined;
  if (Array.isArray(v)) return v.length > 50 ? `<${v.length} items omitted>` : v.map((x) => plain(x, depth + 1));
  if (typeof v === 'object') {
    if (v instanceof Node || ArrayBuffer.isView(v)) return '<omitted>';
    const o = {}; for (const [k, x] of Object.entries(v)) { const p = plain(x, depth + 1); if (p !== undefined) o[k] = p; }
    return o;
  }
  return undefined;
}

function badge(text) {
  const b = document.createElement('div');
  b.className = 'test-badge'; b.textContent = text;
  document.body.append(b);
  return b;
}

function toast(text) {
  const t = document.createElement('div');
  t.className = 'test-toast'; t.textContent = text;
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

function sendCanvas(session, name, canvas) {
  return new Promise((ok) => canvas.toBlob((blob) => {
    if (!blob) return ok(false);
    post(`${session}/shot/${name}.png`, blob, 'image/png').then((r) => ok(r.ok), () => ok(false));
  }, 'image/png'));
}

// ---- the exhibit
export async function startExhibitTest({ bus, visit, mirror }) {
  const r = await post('start', '').catch(() => null);
  if (!r?.ok) { badge('TEST · no recording: run py rebuild/tools/serve.py').classList.add('off'); return; }
  const { session } = await r.json();
  const t0 = performance.now(), now = () => +((performance.now() - t0) / 1000).toFixed(2);
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel(CONFIG.channel) : null;
  badge(`TEST · ${session} · N note  T to add  B bug  E report`);

  let n = 0, stage = visit.stage, queue = [];
  const flush = () => { if (!queue.length) return Promise.resolve(); const body = queue.join('\n'); queue = []; return post(`${session}/events`, body).catch(() => {}); };
  setInterval(flush, 500);
  addEventListener('pagehide', () => { if (queue.length) navigator.sendBeacon(`${API}/${session}/events`, queue.join('\n')); });

  const report = async (why) => { await flush(); const ok = (await post(`${session}/report`, '').catch(() => null))?.ok; toast(ok ? `report.md written (${why})` : 'report failed'); };

  // a new stage: count it, picture the mirror, tell the wall to picture itself
  bus.on('stage', (s) => {
    if (s.stage === stage && n > 0) return;
    stage = s.stage; n++;
    const k = n, name = `${String(k).padStart(2, '0')}-${s.stage}`;
    channel?.postMessage({ type: 'test.stage', session, n: k, stage: s.stage });
    setTimeout(() => { const c = mirror(); if (c) sendCanvas(session, name, c); }, SHOT_DELAY);
    if (s.stage === 'idle' && k > 1) setTimeout(() => report('back to idle'), SHOT_DELAY + 2500); // after the last pictures land
  });
  // the wall's picture of the visitor, as it was kept
  bus.on('face.kept', ({ url }) => {
    if (!url?.startsWith('data:image/png')) return;
    fetch(url).then((r) => r.blob()).then((b) => post(`${session}/shot/${String(n).padStart(2, '0')}-${stage}-portrait.png`, b, 'image/png')).catch(() => {});
  });
  bus.on('*', (data, type) => queue.push(JSON.stringify({ t: now(), n, stage, type, data: plain(data) })));
  queue.push(JSON.stringify({ t: 0, n, stage, type: 'test.start', data: { session, page: location.href, size: [innerWidth, innerHeight] } }));

  // notes: a small box; while it's open no key reaches the exhibit (S would press STOP)
  let box = null;
  const open = (key) => {
    const [tag, label] = TAGS[key];
    box = document.createElement('div');
    box.className = `test-note ${tag}`;
    box.innerHTML = `<label>${label} · ${stage}</label><input type="text" placeholder="Enter saves, Esc cancels">`;
    box.tag = tag; box.n = n; box.stage = stage; box.t = now();
    document.body.append(box);
    box.querySelector('input').focus();
  };
  const close = () => { box?.remove(); box = null; };
  addEventListener('keydown', (e) => {
    if (box) {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if (e.key === 'Enter') {
        const text = box.querySelector('input').value.trim();
        if (text) {
          post(`${session}/notes`, JSON.stringify({ t: box.t, n: box.n, stage: box.stage, tag: box.tag, text })).then((r) => toast(r.ok ? 'saved' : 'note not saved'), () => toast('note not saved'));
        }
        close();
      }
      return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (TAGS[k]) { e.preventDefault(); e.stopPropagation(); open(k); }
    else if (k === 'e') { e.stopPropagation(); report('E pressed'); }
  }, true);
}

// ---- the wall: pictures itself when the exhibit says a stage began
export function startWallTest({ root, cloud }) {
  const b = badge('TEST · waiting for the exhibit (exhibit.html?test)');
  const channel = new BroadcastChannel(CONFIG.channel);
  const imgs = new Map();
  const image = (url) => {
    if (!imgs.has(url)) { const i = new Image(); i.src = url; imgs.set(url, i); }
    return imgs.get(url);
  };
  channel.addEventListener('message', (e) => {
    if (e.data?.type !== 'test.stage') return;
    const { session, n, stage } = e.data;
    b.textContent = `TEST · ${session} · wall`;
    setTimeout(() => sendCanvas(session, `${String(n).padStart(2, '0')}-${stage}-wall`, picture(root, cloud, image)), SHOT_DELAY);
  });
}

// The wall as one picture: dark ground, each tile's box and label, the kept faces' pictures,
// and the dot faces drawn fresh on top (the cloud canvas only holds a frame just after a draw).
function picture(root, cloud, image) {
  const W = innerWidth, H = innerHeight, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
  g.font = '9px system-ui, sans-serif'; g.textBaseline = 'bottom';
  for (const h of root.querySelectorAll('h4')) { const q = h.getBoundingClientRect(); g.fillStyle = '#888'; g.fillText(h.textContent, q.left, q.bottom); }
  for (const t of root.querySelectorAll('.tile')) {
    const q = t.getBoundingClientRect();
    if (!q.width) continue;
    g.globalAlpha = Number(getComputedStyle(t).opacity) || 1;
    g.strokeStyle = t.classList.contains('you') ? '#d33' : '#444'; g.strokeRect(q.left + 0.5, q.top + 0.5, q.width - 1, q.height - 1);
    const pic = t.querySelector('b'), p = pic.getBoundingClientRect(), s = getComputedStyle(pic);
    g.fillStyle = s.backgroundColor; g.fillRect(p.left, p.top, p.width, p.height);
    const url = /url\("?([^")]+)"?\)/.exec(s.backgroundImage)?.[1]; // none for the dot faces: the cloud draws them
    if (url && image(url).complete && image(url).naturalWidth) { // as greybox.css draws it: auto 128% tall, at 50% 46%, cropped to the box
      const im = image(url), dh = p.height * 1.28, dw = (dh * im.naturalWidth) / im.naturalHeight;
      g.save(); g.beginPath(); g.rect(p.left, p.top, p.width, p.height); g.clip();
      g.drawImage(im, p.left + (p.width - dw) * 0.5, p.top + (p.height - dh) * 0.46, dw, dh);
      g.restore();
    }
    g.fillStyle = '#888'; g.fillText(t.querySelector('span')?.textContent ?? '', q.left + 3, q.bottom - 2);
    g.globalAlpha = 1;
  }
  if (cloud?.renderer) { cloud.draw(); g.drawImage(cloud.renderer.domElement, 0, 0, W, H); }
  return c;
}
