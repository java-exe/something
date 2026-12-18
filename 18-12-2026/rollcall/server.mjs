// ROLLCALL server. Run: node server.mjs
// Mazed calls /turn with the call key. The live screen uses a separate admin key.
// Everything callers say stays in memory and is gone after a reset or restart.

import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createEngine } from './engine.mjs';
import { createBrain, applyChanges } from './brain.mjs';
import { loadMap } from './maps.mjs';

const file = (name) => new URL(`./${name}`, import.meta.url);
if (existsSync(file('.env'))) process.loadEnvFile(file('.env'));
if (!existsSync(file('keys.json'))) {
  writeFileSync(file('keys.json'), JSON.stringify({ call: randomBytes(12).toString('hex'), admin: randomBytes(12).toString('hex') }));
}
const KEYS = JSON.parse(readFileSync(file('keys.json'), 'utf8'));
const PORT = Number(process.env.PORT || 8788);
const world = loadMap(); // MAP=town in .env switches to the invented backup town

const brain = createBrain(world, {
  key: process.env.XAI_API_KEY,
  url: process.env.GROK_URL || 'https://api.grok.com/v1/responses',
  model: process.env.GROK_MODEL || 'grok-4.3',
  effort: process.env.GROK_EFFORT || 'none',
  timeoutMs: Number(process.env.GROK_TIMEOUT_MS || 8000),
});

let engine = createEngine(world);
let thinking = new Map(); // caller -> promise, so one person's sentences stay in order
let requests = [];

const WORDS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  eins: '1', zwei: '2', drei: '3', vier: '4', fünf: '5', sechs: '6', sieben: '7', acht: '8', neun: '9', zehn: '10' };
const NOTHING = new Set(['', 'none', 'null', 'undefined', 'n/a', 'nothing']);

function cleanCaller(value) {
  const v = String(value ?? '').toLowerCase().replace(/caller|phone|anrufer/g, '').replace(/[^\p{L}\p{N}]/gu, '');
  const id = WORDS[v] ?? v;
  return /^[1-9]\d{0,2}$/.test(id) ? id : '';
}
function cleanText(value) {
  const v = String(value ?? '').trim();
  return NOTHING.has(v.toLowerCase()) ? '' : v.slice(0, 600);
}

// Voice platforms often wrap arguments in other objects, so look at every level.
function findDeep(obj, name, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return undefined;
  if (Object.hasOwn(obj, name) && typeof obj[name] !== 'object') return obj[name];
  for (let child of Object.values(obj)) {
    if (typeof child === 'string' && child.trim().startsWith('{')) { try { child = JSON.parse(child); } catch { continue; } }
    const hit = findDeep(child, name, depth + 1);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size <= 65536) chunks.push(c); }
  if (size > 65536) throw Object.assign(new Error('Body too large'), { status: 413 });
  const raw = Buffer.concat(chunks).toString('utf8');
  if ((req.headers['content-type'] || '').includes('form-urlencoded')) return { raw, body: Object.fromEntries(new URLSearchParams(raw)) };
  try { return { raw, body: raw ? JSON.parse(raw) : {} }; } catch { return { raw, body: {} }; }
}

function same(a, b) {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

// Answers at once with whatever is waiting. Thinking about the new sentence happens
// in the background, so nobody on the phone has to wait for Grok.
function handleTurn(caller, text) {
  const e = engine;
  const waiting = e.collect(caller);
  if (text) {
    e.state.log.push({ at: Date.now(), type: 'said', from: caller, text });
    e.state.version++;
    const before = thinking.get(caller) ?? Promise.resolve();
    thinking.set(caller, before.then(async () => {
      const changes = await brain.think(e.state, caller, text);
      if (e === engine) applyChanges(e, caller, changes); // ignore answers from before a reset
    }).catch((err) => console.error('Could not apply changes:', err)));
  }
  return { has_news: waiting.length > 0, say: waiting.length ? waiting.map((m) => m.text).join(' ') : 'No new information.' };
}

const actions = {
  '/approve': (b) => engine.decide(b.id, true),
  '/reject': (b) => engine.decide(b.id, false),
  '/confirm': (b) => engine.override(b.id, 'confirmed'),
  '/false': (b) => engine.override(b.id, 'false'),
  '/gaps': () => ({ asked: engine.askAboutGaps() }),
  '/reset': () => { engine = createEngine(world); thinking = new Map(); requests = []; return true; },
  '/preset': () => { engine = createEngine(world); thinking = new Map(); engine.presetRescue(); return true; },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const given = url.searchParams.get('key') || req.headers['x-rollcall-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const path = url.pathname;
  try {
    if (path === '/turn') {
      if (!same(given, KEYS.call)) { console.log('Rejected a /turn request: wrong key'); return send(res, 401, { error: 'Wrong key' }); }
      const { raw, body } = await readBody(req);
      const caller = cleanCaller(url.searchParams.get('caller') ?? findDeep(body, 'caller'));
      const text = cleanText(url.searchParams.get('text') ?? findDeep(body, 'text'));
      const status = caller ? 200 : 400;
      const reply = caller ? handleTurn(caller, text) : { error: 'Send caller (a number from 1 to 999) and text.' };
      requests = [{ at: Date.now(), method: req.method, status, body: raw.slice(0, 800), reply: JSON.stringify(reply) }, ...requests].slice(0, 10);
      return send(res, status, reply);
    }
    if (!same(given, KEYS.admin)) return send(res, 401, { error: 'Wrong key' });
    if (path === '/' && req.method === 'GET') return send(res, 200, readFileSync(file('screen.html'), 'utf8'), 'text/html; charset=utf-8');
    if (path === '/world' && req.method === 'GET') {
      const { kind, town, places, links, drawing } = world;
      return send(res, 200, kind === 'town' ? { kind, town, places, links } : { kind, town, places, drawing });
    }
    if (path === '/state' && req.method === 'GET') {
      const s = engine.state;
      // Only send the streets the screen needs to highlight or name.
      const used = new Set([...s.facts.map((f) => f.target), ...s.tasks.flatMap((t) => t.route?.say ?? [])]);
      const roads = world.kind === 'town' ? {} : Object.fromEntries([...used].filter((id) => world.links[id]).map((id) => [id, { name: world.links[id].name, shape: s.facts.some((f) => f.target === id) ? world.shape(id) : [] }]));
      return send(res, 200, { ...s, roads, log: s.log.slice(-60), now: Date.now(), brain: { mode: brain.mode, lastError: brain.lastError }, requests });
    }
    if (actions[path] && req.method === 'POST') {
      const { body } = await readBody(req);
      const result = actions[path](body);
      return send(res, result ? 200 : 409, result && typeof result === 'object' ? result : { ok: Boolean(result) });
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
  }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy. Is ROLLCALL already running?` : e.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\nLive screen:  http://127.0.0.1:${PORT}/?key=${KEYS.admin}`);
  console.log(`For Mazed:    <your tunnel address>/turn?key=${KEYS.call}`);
  console.log(`Brain:        ${brain.mode === 'grok' ? 'Grok' : 'word rules only (no XAI_API_KEY in .env)'}\n`);
});
