// ROLLCALL server. Run: node server.mjs
// Mazed calls /turn with the call key. The live screen uses a separate admin key.
// Everything callers say stays in memory and is gone after a reset or restart.

import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createEngine } from './engine.mjs';
import { createBrain, applyChanges, interpret } from './brain.mjs';
import { cleanFacts, factsToChanges } from './facts.mjs';
import { loadMap } from './maps.mjs';
import { handleMcp } from './mcp.mjs';
import { livekitReady, makeJoin } from './livekit.mjs';

const file = (name) => new URL(`./${name}`, import.meta.url);
if (existsSync(file('.env'))) process.loadEnvFile(file('.env'));
if (!existsSync(file('keys.json'))) {
  writeFileSync(file('keys.json'), JSON.stringify({ call: randomBytes(12).toString('hex'), admin: randomBytes(12).toString('hex') }));
}
const KEYS = JSON.parse(readFileSync(file('keys.json'), 'utf8'));
const PORT = Number(process.env.PORT || 8788);
// The address phones use (the tunnel), e.g. https://abc.trycloudflare.com. The join QR codes on the screen use it.
const PUBLIC_URL = /^https?:\/\/[^\s/]+/i.test(process.env.PUBLIC_URL || '') ? process.env.PUBLIC_URL.trim().replace(/\/+$/, '') : null;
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
let epoch = 1; // goes up on every reset, so browser phones know the exercise started again
let turnSeq = 0;
let turns = new Map(); // turn id -> { caller, done, summary }: lets a browser phone hear what was understood
const channels = new Map(); // caller -> { mazedAt, phone: { sid, at } }: one channel per caller number
const MAZED_HOLD_MS = 120000, PHONE_HOLD_MS = 20000;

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

// A short, honest summary of what the brain recorded from one sentence, in English and German.
const OFFER_WORDS = { vehicle: ['a vehicle', 'einem Fahrzeug'], boat: ['a boat', 'einem Boot'], medical: ['medical help', 'medizinischer Hilfe'] };
const STATUS_WORDS = {
  unconfirmed: ['unconfirmed so far, I will check with others', 'noch unbestätigt, ich frage andere'],
  confirmed: ['now confirmed', 'jetzt bestätigt'],
  disputed: ['others see it differently, so it is disputed', 'andere sehen es anders, es ist umstritten'],
  false: ['so the earlier report looks wrong', 'die frühere Meldung scheint also falsch'],
};
function summarize(e, changes, hadQuestion) {
  const en = [], de = [], add = (a, b) => { en.push(a); de.push(b); };
  const name = (id) => e.targetName(id), p = changes?.person ?? {};
  if (p.location && e.world.places[p.location]) add(`you are at ${name(p.location)}`, `Sie sind bei ${name(p.location)}`);
  if (p.needs?.includes('evacuation')) add('you need to be picked up', 'Sie müssen abgeholt werden');
  if (p.needs?.includes('medical')) add('you need medical help', 'Sie brauchen medizinische Hilfe');
  const offers = (p.offers ?? []).filter((o) => OFFER_WORDS[o]);
  if (offers.length) add(`you can help with ${offers.map((o) => OFFER_WORDS[o][0]).join(' and ')}`, `Sie können mit ${offers.map((o) => OFFER_WORDS[o][1]).join(' und ')} helfen`);
  if (p.unavailable) add('you can no longer help', 'Sie können nicht mehr helfen');
  if (p.status === 'safe' && !p.needs?.length) add('you are safe', 'Sie sind in Sicherheit');
  for (const r of changes?.reports ?? []) {
    if (r.sure === false) continue;
    const f = e.state.facts.filter((x) => x.target === r.target).at(-1);
    if (!f) continue;
    const st = STATUS_WORDS[f.status];
    add(`${name(r.target)} ${r.state === 'bad' ? 'is blocked or damaged' : 'is open or fine'}${st ? ', ' + st[0] : ''}`,
      `${name(r.target)} ${r.state === 'bad' ? 'ist gesperrt oder beschädigt' : 'ist offen oder in Ordnung'}${st ? ', ' + st[1] : ''}`);
  }
  if (en.length) return { en: `I noted: ${en.join('; ')}.`, de: `Notiert: ${de.join('; ')}.` };
  if (changes?.reports?.some((r) => r.sure === false)) return { en: '', de: '' }; // a "Did you mean ...?" question follows
  if (hadQuestion) return { en: "Okay, I won't use that. Please say the name of the place again.", de: 'Gut, das verwende ich nicht. Bitte sagen Sie den Namen des Ortes noch einmal.' };
  return { en: "I didn't record anything from that. Tell me a place and what you see there.", de: 'Daraus habe ich nichts notiert. Nennen Sie einen Ort und was Sie dort sehen.' };
}

// Answers at once with whatever is waiting. Thinking about the new sentence happens
// in the background, so nobody on the phone has to wait for Grok.
// facts: what the voice model (Percept-1) already understood. Then no keyword guessing is needed.
function handleTurn(caller, text, via = 'mazed', facts = null) {
  const e = engine;
  const waiting = e.collect(caller);
  let turn = null;
  if (facts && !text) text = facts.what || facts.place || facts.answer || facts.myLocation;
  if (text) {
    turn = ++turnSeq;
    const record = { caller, summary: null, done: null };
    e.state.log.push({ at: Date.now(), type: 'said', from: caller, text, turn, via });
    e.state.version++;
    const before = thinking.get(caller) ?? Promise.resolve();
    record.done = before.then(async () => {
      const hadQuestion = Boolean(e.state.people[caller]?.pending);
      const changes = facts
        ? await interpret(e.state, caller, facts.answer || text, async () => {
          const { changes: c, missed } = factsToChanges(world, e.state, caller, facts);
          if (missed) console.log(`Caller ${caller} named a place the map doesn't know: ${missed}`);
          return c;
        })
        : await brain.think(e.state, caller, text);
      if (e !== engine) return; // ignore answers from before a reset
      const start = e.state.log.length;
      applyChanges(e, caller, changes);
      for (const l of e.state.log.slice(start)) l.turn ??= turn; // the replay panel groups by turn
      record.summary = summarize(e, changes, hadQuestion && !changes.reports.length);
      e.state.log.push({ at: Date.now(), type: 'understood', from: caller, turn, text: record.summary.en || 'Not sure which place was meant, so the caller is asked first.' });
      e.state.version++;
    }).catch((err) => console.error('Could not apply changes:', err));
    thinking.set(caller, record.done);
    turns.set(turn, record);
    if (turns.size > 300) turns.delete(turns.keys().next().value);
  }
  const reply = { has_news: waiting.length > 0, say: waiting.length ? waiting.map((m) => m.text).join(' ') : 'No new information.' };
  return via === 'phone' ? { ...reply, turn, epoch } : reply;
}

// ---- browser phone ----
const channel = (caller) => channels.get(caller) ?? channels.set(caller, {}).get(caller);
// Mazed and a browser phone must not share a caller number, or one would take the other's news.
function phoneBlocked(caller, sid, take) {
  const c = channel(caller), now = Date.now();
  if (c.mazedAt && now - c.mazedAt < MAZED_HOLD_MS) return 'mazed';
  if (c.phone && c.phone.sid !== sid && now - c.phone.at < PHONE_HOLD_MS && !take) return 'phone';
  c.phone = { sid, at: now };
  return null;
}
const BUSY = { mazed: 'This caller number is on a real phone call right now. Please choose another number.', phone: 'Someone else is using this caller number on another phone.' };
const cleanSid = (v) => (/^[a-z0-9]{6,40}$/i.test(v || '') ? v : '');

// Sends a phone the news queued for its caller, marked delivered exactly like /turn does.
// With a turn id it first waits (briefly) for the brain, then adds what was understood.
async function phonePoll(caller, turnId, lang) {
  let understood = null;
  const t = turns.get(turnId);
  if (t && t.caller === caller) {
    await Promise.race([t.done, new Promise((r) => setTimeout(r, 12000))]);
    understood = t.summary ? t.summary[lang === 'de' ? 'de' : 'en'] || null : null;
  }
  const e = engine, p = e.join(caller);
  const waiting = e.state.messages.some((m) => m.to === caller && !m.deliveredAt) ? e.collect(caller) : [];
  p.lastSeen = Date.now();
  return { epoch, understood, messages: waiting.map(({ id, text, kind }) => ({ id, text, kind })), pending: p.pending ? e.targetName(p.pending.target) : null };
}

function phonePeople() {
  return { town: world.town, voice: livekitReady(), people: Object.entries(world.people).map(([id, r]) => ({ id, name: r.name, place: r.location ? engine.targetName(r.location) : null, card: r.card ?? '', goal: r.goal ?? '' })) };
}

function readProof() {
  try {
    const score = JSON.parse(readFileSync(file('proof-latest.json'), 'utf8'));
    if (typeof score?.total !== 'number' || typeof score?.passed !== 'number') return null;
    return score;
  } catch { return null; }
}

const actions = {
  '/approve': (b) => engine.decide(b.id, true),
  '/reject': (b) => engine.decide(b.id, false),
  '/confirm': (b) => engine.override(b.id, 'confirmed'),
  '/false': (b) => engine.override(b.id, 'false'),
  '/gaps': () => ({ asked: engine.askAboutGaps() }),
  '/everyone': (b) => engine.tellEveryone(b.id),
  '/story': () => playStory(),
  '/reset': () => { engine = createEngine(world); thinking = new Map(); requests = []; turns = new Map(); epoch++; return true; },
  '/preset': () => { engine = createEngine(world); thinking = new Map(); turns = new Map(); epoch++; engine.presetRescue(); return true; },
};
const ACTION_LABEL = { '/approve': 'Approved on the screen', '/reject': 'Rejected on the screen', '/confirm': 'Marked as confirmed on the screen',
  '/false': 'Marked as wrong on the screen', '/gaps': 'Asked about silent places', '/everyone': 'Told everyone on the screen', '/story': 'Story started: three scheduled callers',
  '/preset': world.preset ? 'New exercise: staff on duty, nothing has happened yet' : `New exercise: the ${String(world.people?.['2']?.name ?? 'driver').toLowerCase()} is already on the way` };

// "Play story" on the screen: three scheduled callers with recorded voices join real Percept-1 calls (voice-tests/run-story.ps1).
// Without voice keys (e.g. a fresh clone of the repo), the same three callers are replayed as text: same decisions, no voices.
const STORIES = {
  stadium: [
    [12, '3', "Someone right next to me just collapsed! He's not moving, I think he's unconscious. We're on the pitch, close to the stage.", { what: 'A person collapsed and is unconscious on the pitch', needs: 'medical', my_location: 'Pitch', sure: true }],
    [40, '5', "There's a guy here in Sector C, row 20, and he's got a knife! People are pushing to get away!", { what: 'A man with a knife in Sector C, row 20, people are pushing to get away', place: 'Sector C', state: 'bad', needs: 'security', my_location: 'Sector C', sure: true }],
    [80, '6', "I'm in Sector C too, row 35. Honestly, I don't see any knife. I think he was just waving his phone.", { what: 'No knife visible in Sector C, maybe someone waving a phone', place: 'Sector C', state: 'ok', my_location: 'Sector C', sure: true }],
  ],
  festival: [
    [12, '2', "Hi, it's the shuttle driver. I'm at Mexikoplatz, on my way to pick up the guest in the wheelchair at Copa Beach.", { what: 'Shuttle driver at Mexikoplatz on the way to Copa Beach', my_location: 'Shuttle stop', sure: true }],
    [30, '1', 'The storm just blew a lighting tower onto the Reichsbrücke! The bridge is blocked and people are running everywhere!', { what: 'A lighting tower fell onto the Reichsbrücke and blocks it', place: 'Reichsbrücke', state: 'bad', my_location: 'Main stage', sure: true }],
    [66, '6', "This is the U-Bahn staff. I'm standing on the Reichsbrücke right now, and it's fine. The cars are moving.", { what: 'Reichsbrücke is fine, cars are moving', place: 'Reichsbrücke', state: 'ok', my_location: 'U1 Donauinsel', sure: true }],
  ],
  flood: [
    [12, '2', "Hi, it's the van driver. I'm at Praterstern, on my way to pick someone up at Schüttauplatz.", { what: 'Van driver at Praterstern on the way to Schüttauplatz', my_location: 'Praterstern', sure: true }],
    [30, '1', "The big bridge near Mexikoplatz, the Reichsbrücke, it's gone. There are cars in the water!", { what: 'The Reichsbrücke collapsed into the river with cars in the water', place: 'Reichsbrücke', state: 'bad', my_location: 'Mexikoplatz', sure: true }],
    [66, '3', "Actually, I'm looking at the Reichsbrücke from my window, and it looks totally fine to me.", { what: 'Reichsbrücke looks fine', place: 'Reichsbrücke', state: 'ok', my_location: 'Schüttauplatz', sure: true }],
  ],
};
const storyName = () => (['festival', 'stadium'].includes(process.env.WORLD) ? process.env.WORLD : 'flood');
let story = null, replayUntil = 0;
function replayStory() {
  if (Date.now() < replayUntil) return { error: 'The story is already playing.' };
  actions['/preset']();
  const steps = STORIES[storyName()], at = epoch;
  replayUntil = Date.now() + (steps.at(-1)[0] + 5) * 1000;
  for (const [sec, caller, text, facts] of steps) setTimeout(() => { if (epoch === at) handleTurn(caller, text, 'replay', cleanFacts(facts)); }, sec * 1000);
  return { started: true, replay: true };
}
function playStory() {
  if (story && story.exitCode === null) return { error: 'The story is already playing.' };
  if (process.platform !== 'win32' || !livekitReady(process.env) || !existsSync(new URL('./percept/.venv/Scripts/python.exe', import.meta.url))) return replayStory();
  const script = new URL('./voice-tests/run-story.ps1', import.meta.url);
  story = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', decodeURIComponent(script.pathname.slice(1)), '-Fresh', '-Story', storyName()],
    { cwd: decodeURIComponent(new URL('.', import.meta.url).pathname.slice(1)), stdio: 'ignore', windowsHide: true });
  story.on('error', () => { story = null; });
  return { started: true };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const given = url.searchParams.get('key') || req.headers['x-rollcall-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const path = url.pathname;
  try {
    if (path === '/qr.mjs' && req.method === 'GET') return send(res, 200, readFileSync(file('qr.mjs'), 'utf8'), 'text/javascript; charset=utf-8'); // code only, no secrets
    if (path === '/turn') {
      if (!same(given, KEYS.call)) { console.log('Rejected a /turn request: wrong key'); return send(res, 401, { error: 'Wrong key' }); }
      const { raw, body } = await readBody(req);
      const caller = cleanCaller(url.searchParams.get('caller') ?? findDeep(body, 'caller'));
      const text = cleanText(url.searchParams.get('text') ?? findDeep(body, 'text'));
      if (url.searchParams.get('via') === 'phone') {
        if (!caller) return send(res, 400, { error: 'Choose a caller number from 1 to 999.' });
        const busy = phoneBlocked(caller, cleanSid(url.searchParams.get('sid')), false);
        if (busy) return send(res, 200, { busy, error: BUSY[busy] }); // 200 so phones don't log errors
        return send(res, 200, handleTurn(caller, text, 'phone'));
      }
      if (caller) channel(caller).mazedAt = Date.now();
      const status = caller ? 200 : 400;
      const reply = caller ? handleTurn(caller, text, url.searchParams.get('via') === 'percept' ? 'percept' : 'mazed', cleanFacts(body?.facts)) : { error: 'Send caller (a number from 1 to 999) and text.' };
      // The Percept-1 agent checks for news every second; don't flood the technical list with those.
      if (url.searchParams.get('via') === 'percept' && !text && status === 200) return send(res, status, reply);
      requests = [{ at: Date.now(), method: req.method, status, body: raw.slice(0, 800), reply: JSON.stringify(reply) }, ...requests].slice(0, 10);
      return send(res, status, reply);
    }
    // MCP for voice platforms that use tools that way. Same call key and same effect as /turn.
    if (path === '/mcp') {
      if (!same(given, KEYS.call)) return send(res, 401, { error: 'Wrong key' });
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); return res.end(); }
      const { body } = await readBody(req);
      const out = await handleMcp(body, async (c, t) => {
        const caller = cleanCaller(c);
        if (!caller) throw new Error('Send caller (a number from 1 to 999).');
        channel(caller).mazedAt = Date.now();
        return handleTurn(caller, cleanText(t), 'mcp');
      });
      if (out.status === 202) { res.writeHead(202); return res.end(); }
      return send(res, out.status, out.body);
    }
    // The browser phone for callers. It only ever accepts the call key, never the admin key.
    if (path === '/phone' || path.startsWith('/phone/')) {
      if (!same(given, KEYS.call)) {
        if (path === '/phone') return send(res, 401, '<!doctype html><meta name="viewport" content="width=device-width"><title>ROLLCALL</title><p style="font:20px system-ui;padding:20px">This link is missing its key. Please scan the QR code on the ROLLCALL screen again.</p>', 'text/html; charset=utf-8');
        return send(res, 401, { error: 'Wrong key' });
      }
      if (path === '/phone' && req.method === 'GET') return send(res, 200, readFileSync(file('phone.html'), 'utf8'), 'text/html; charset=utf-8');
      if (path === '/phone/people' && req.method === 'GET') return send(res, 200, phonePeople());
      if (path === '/phone/voice' && req.method === 'GET') return send(res, 200, readFileSync(file('voice.html'), 'utf8'), 'text/html; charset=utf-8');
      // A LiveKit room for this caller, where the Percept-1 (Mazed) agent talks with them.
      if (path === '/phone/livekit' && req.method === 'GET') {
        const caller = cleanCaller(url.searchParams.get('caller'));
        if (!caller) return send(res, 400, { error: 'Choose a caller number from 1 to 999.' });
        if (!livekitReady()) return send(res, 200, { ready: false });
        channel(caller).mazedAt = Date.now(); // the agent takes this caller's news, so the text phone must not
        return send(res, 200, { ready: true, ...makeJoin(caller) });
      }
      if (path === '/phone/poll' && req.method === 'GET') {
        const caller = cleanCaller(url.searchParams.get('caller'));
        if (!caller) return send(res, 400, { error: 'Choose a caller number from 1 to 999.' });
        const busy = phoneBlocked(caller, cleanSid(url.searchParams.get('sid')), url.searchParams.get('take') === '1');
        if (busy) return send(res, 200, { busy, error: BUSY[busy], epoch });
        return send(res, 200, await phonePoll(caller, Number(url.searchParams.get('turn')) || null, url.searchParams.get('lang')));
      }
      return send(res, 404, { error: 'Not found' });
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
      return send(res, 200, { ...s, roads, log: s.log.slice(-250), now: Date.now(), brain: { mode: brain.mode, lastError: brain.lastError }, requests, epoch });
    }
    // For the join panel: the call key goes into the QR codes. The admin key never does.
    if (path === '/join' && req.method === 'GET') return send(res, 200, { call: KEYS.call, publicUrl: PUBLIC_URL, people: phonePeople().people.map(({ id, name, place }) => ({ id, name, place })) });
    if (path === '/proof-score' && req.method === 'GET') return send(res, 200, { score: readProof(), page: existsSync(file('proof.html')) });
    if (path === '/proof-latest.json' && req.method === 'GET') {
      const score = readProof();
      return score ? send(res, 200, score) : send(res, 404, { error: 'No proof run yet' });
    }
    if (path === '/proof' && req.method === 'GET') {
      if (!existsSync(file('proof.html'))) return send(res, 404, { error: 'No proof page yet' });
      return send(res, 200, readFileSync(file('proof.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    if (actions[path] && req.method === 'POST') {
      const { body } = await readBody(req);
      const before = engine, start = before.state.log.length;
      const result = actions[path](body);
      // Group what this button caused, so the replay panel can show it as one step.
      const e = engine, added = e.state.log.slice(e === before ? start : 0).filter((l) => l.turn == null);
      if (result && added.length && ACTION_LABEL[path]) {
        const turn = ++turnSeq;
        for (const l of added) l.turn = turn;
        e.state.log.splice(e.state.log.indexOf(added[0]), 0, { at: added[0].at, type: 'screen', text: ACTION_LABEL[path], turn });
        e.state.version++;
      }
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
  console.log(`For Mazed:    ${PUBLIC_URL ?? '<your tunnel address>'}/turn?key=${KEYS.call}`);
  console.log(`Phones join:  ${PUBLIC_URL ? `${PUBLIC_URL}/phone?key=${KEYS.call}` : `http://127.0.0.1:${PORT}/phone?key=${KEYS.call}  (this computer only; set PUBLIC_URL to the tunnel address for real phones)`}`);
  console.log(`Brain:        ${brain.mode === 'grok' ? 'Grok' : 'word rules only (no XAI_API_KEY in .env)'}\n`);
});
