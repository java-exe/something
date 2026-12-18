// THROWAWAY test: can news from one Mazed call reach another live call?
// Run: node server.mjs   (no dependencies, Node 18+)
// What callers say is kept in memory only and is gone when the server stops.

import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const PORT = Number(process.env.PORT || 8787);
const KEY_FILE = new URL('./test-key.txt', import.meta.url);

// The key stays the same across restarts so the Mazed setup keeps working.
if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, randomBytes(12).toString('hex'));
const KEY = readFileSync(KEY_FILE, 'utf8').trim();
if (!KEY) throw new Error('test-key.txt is empty. Delete it and start again.');

let reports = [];  // { id, from, text, at, deliveredTo: { caller: timestamp } }
let requests = []; // latest raw requests, to see exactly what Mazed sends
let nextId = 1;

const WORDS = { one: '1', two: '2', three: '3', four: '4', five: '5', eins: '1', zwei: '2', drei: '3' };
const EMPTY = new Set(['', 'none', 'null', 'undefined', 'n/a', 'nothing']);

// "Caller One", "caller_1" and 1 all become "1".
function cleanCaller(value) {
  const v = String(value ?? '').toLowerCase().replace(/caller|phone|anrufer/g, '').replace(/[^\p{L}\p{N}+]/gu, '');
  return WORDS[v] ?? v;
}

function cleanText(value) {
  const v = String(value ?? '').trim();
  return EMPTY.has(v.toLowerCase()) ? '' : v.slice(0, 1000);
}

// Platforms often wrap arguments in other objects, so look at every level.
function findDeep(obj, name, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return undefined;
  if (Object.hasOwn(obj, name) && typeof obj[name] !== 'object') return obj[name];
  for (let child of Object.values(obj)) {
    if (typeof child === 'string' && child.trim().startsWith('{')) {
      try { child = JSON.parse(child); } catch { continue; }
    }
    const hit = findDeep(child, name, depth + 1);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= 64 * 1024) chunks.push(c);
    });
    req.on('end', () => size > 64 * 1024 ? reject(new Error('Body too large')) : resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseBody(raw, type = '') {
  if (!raw) return {};
  if (type.includes('form-urlencoded')) return Object.fromEntries(new URLSearchParams(raw));
  try { return JSON.parse(raw); } catch { return {}; }
}

function keyOk(req, url) {
  const given = String(
    url.searchParams.get('key') || req.headers['x-test-key'] ||
    (req.headers.authorization || '').replace(/^Bearer\s+/i, '')
  );
  const a = Buffer.from(given), b = Buffer.from(KEY);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

// One request does both jobs: save what this caller said, return what they haven't heard.
function handleTurn(caller, text) {
  const now = Date.now();
  if (text) {
    reports.push({ id: nextId++, from: caller, text, at: now, deliveredTo: {} });
    console.log(`[caller ${caller}] said: ${text}`);
  }
  const fresh = reports.filter((r) => r.from !== caller && !r.deliveredTo[caller]);
  for (const r of fresh) {
    r.deliveredTo[caller] = now;
    console.log(`   -> passed to caller ${caller} after ${((now - r.at) / 1000).toFixed(1)}s: ${r.text}`);
  }
  return {
    has_news: fresh.length > 0,
    say: fresh.length
      ? 'Breaking news from another caller: ' + fresh.map((r) => r.text).join('. Also: ')
      : 'No new information from other callers.',
  };
}

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Mazed two-call test</title>
<style>
body{font:17px/1.5 system-ui,sans-serif;max-width:900px;margin:32px auto;padding:0 20px;background:#fff;color:#1b1f24}
h1{font-size:26px}h2{font-size:19px;margin-top:32px}
.r{border:1px solid #cfd6dd;border-radius:8px;padding:12px 16px;margin:10px 0}
.t{font-size:21px}.ok{color:#116329;font-weight:600}.wait{color:#7a4b00}
pre{background:#f3f5f7;padding:12px;border-radius:8px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
button{font:inherit;padding:6px 14px}
</style>
<h1>Mazed two-call test</h1><button id="reset">Clear everything</button>
<h2>News</h2><div id="news"></div><h2>Latest requests from Mazed</h2><div id="reqs"></div>
<script>
const q='?key='+encodeURIComponent(new URLSearchParams(location.search).get('key'));
const el=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e};
async function tick(){
  try{
    const s=await(await fetch('/state'+q)).json();
    news.replaceChildren(...(s.reports.length?s.reports.slice().reverse().map(r=>{
      const d=el('div','r','');d.append(el('div','t','Caller '+r.from+': '+r.text));
      const got=Object.entries(r.deliveredTo);
      if(!got.length)d.append(el('div','wait','Not passed on yet'));
      for(const [c,t] of got)d.append(el('div','ok','Sent to caller '+c+' after '+((t-r.at)/1000).toFixed(1)+' s'));
      return d}):[el('p','','Nothing yet.')]));
    reqs.replaceChildren(...(s.requests.length?s.requests.map(r=>el('pre','',r.time+'  '+r.method+' '+r.path+'  ->  '+r.status+'\\n'+r.detail)):[el('p','','Nothing yet. If you are on a call, Mazed is not reaching this server.')]));
  }catch{}
}
document.getElementById('reset').onclick=async()=>{await fetch('/reset'+q,{method:'POST'});tick()};
const news=document.getElementById('news'),reqs=document.getElementById('reqs');
tick();setInterval(tick,1000);
</script></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!keyOk(req, url)) {
    if (url.pathname === '/turn') console.log('Rejected a /turn request: missing or wrong key');
    return send(res, 401, { error: 'Missing or wrong key' });
  }
  if (url.pathname === '/' && req.method === 'GET') return send(res, 200, PAGE, 'text/html; charset=utf-8');
  if (url.pathname === '/state' && req.method === 'GET') return send(res, 200, { reports, requests });
  if (url.pathname === '/reset' && req.method === 'POST') {
    reports = []; requests = [];
    return send(res, 200, { ok: true });
  }
  if (url.pathname !== '/turn') return send(res, 404, { error: 'Use /turn' });

  let raw = '', status = 200, reply;
  try {
    raw = await readBody(req);
    const body = parseBody(raw, req.headers['content-type']);
    const caller = cleanCaller(url.searchParams.get('caller') ?? findDeep(body, 'caller'));
    const text = cleanText(url.searchParams.get('text') ?? findDeep(body, 'text'));
    if (caller) reply = handleTurn(caller, text);
    else { status = 400; reply = { error: 'Missing "caller". Send caller (1 or 2) and text.' }; }
  } catch (e) {
    status = 413; reply = { error: e.message };
  }
  const query = [...url.searchParams].filter(([k]) => k !== 'key').map(([k, v]) => `${k}=${v}`).join(' ');
  requests.unshift({
    time: new Date().toLocaleTimeString(), method: req.method, path: url.pathname, status,
    detail: `query: ${query || '-'}\nbody: ${raw.slice(0, 1500) || '-'}\nreply: ${JSON.stringify(reply)}`,
  });
  requests = requests.slice(0, 15);
  send(res, status, reply);
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Is the server already running?` : e.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\nDashboard:  http://127.0.0.1:${PORT}/?key=${KEY}`);
  console.log(`For Mazed:  <your tunnel address>/turn?key=${KEY}\n`);
});
