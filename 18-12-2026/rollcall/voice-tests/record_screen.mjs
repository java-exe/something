// Records a web page as numbered JPEG frames with wall-clock timestamps, using headless Edge over the DevTools protocol.
// Usage: node record_screen.mjs <url> <out dir> <seconds> [width] [height]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [url, out, seconds, width = '1600', height = '900'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const edge = process.env.EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9333 + Math.floor(Math.random() * 500);
const profile = join(out, 'profile');
const browser = spawn(edge, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  `--window-size=${width},${height}`, '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await wait(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
const frames = [];
let recording = false;
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); }
  if (m.method === 'Page.screencastFrame') {
    ws.send(JSON.stringify({ id: ++id, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } }));
    if (!recording) return;
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(join(out, file), Buffer.from(m.params.data, 'base64'));
    frames.push({ file, at: Date.now() });
  }
});
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });

await send('Emulation.setDeviceMetricsOverride', { width: Number(width), height: Number(height), deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await wait(4000);
// Never show the join QR codes in a recording: they carry the call key.
await send('Runtime.evaluate', { expression: "document.head.insertAdjacentHTML('beforeend', '<style>#join{display:none!important}</style>')" });
recording = true;
const start = Date.now();
// One screenshot after another (about 1 frame a second at 1600x900). Screencast stalls in headless mode.
while (Date.now() - start < Number(seconds) * 1000) {
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
  writeFileSync(join(out, file), Buffer.from(shot.data, 'base64'));
  frames.push({ file, at: Date.now() });
}
recording = false;
writeFileSync(join(out, 'frames.json'), JSON.stringify(frames));
ws.close(); browser.kill();
console.log(`recorded ${frames.length} frames from ${new Date(start).toISOString()}`);
