// Test helper: a fake Grok Responses API on http://127.0.0.1:8792, so the Grok plumbing of proof.mjs and
// server.mjs can be tested without a key. It is NOT Grok and proves nothing about Grok's understanding.
//   node mock-grok.mjs
//   GROK_URL=http://127.0.0.1:8792/v1/responses XAI_API_KEY=mock GROK_MODEL=mock-grok node proof.mjs --out <folder>
// Actor requests (schema "caller_line") get the scripted line back with light noise.
// Brain requests (schema "changes") are answered with brain.mjs's word rules, as valid schema JSON.
// The key "bad-key" gets 401. MOCK_DELAY_MS (default 120) adds a delay; MOCK_FAIL_EVERY=n answers every n-th request with 503 to test retries.

import http from 'node:http';
import { useRules } from './brain.mjs';
import { loadMap } from './maps.mjs';

const PORT = Number(process.env.MOCK_PORT || 8792);
const DELAY = Number(process.env.MOCK_DELAY_MS ?? 120), FAIL_EVERY = Number(process.env.MOCK_FAIL_EVERY || 0);
const maps = {};
const mapFor = (memory) => (maps[memory.places?.praterstern ? 'vienna' : 'town'] ??= loadMap(memory.places?.praterstern ? 'vienna' : 'town'));
let count = 0;
const counts = { actor: 0, brain: 0, failed: 0, bad: 0 };

function bad(res, why) { counts.bad++; res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: why })); }
function answer(res, obj) {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ id: `mock_${Date.now()}`, model: 'mock-grok', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(obj) }] }] }));
}

function actor(input) {
  const line = String(input.scripted_line ?? '').trim();
  if (/^\W*(yes|yeah|no|ja|nein|genau)\b/i.test(line)) return { said: line.replace(/^(\W*\p{L}+),?/u, '$1, uh,') };
  const lead = input.language === 'German' ? 'äh, also' : 'uh, okay so';
  return { said: `${lead} ${line[0]?.toLowerCase() ?? ''}${line.slice(1)}`.replace(/!$/, '.') };
}

function brain(input) {
  const { memory, speaker, said } = input;
  const world = mapFor(memory);
  // Rebuild just enough of the shared memory for the word rules.
  const state = {
    people: Object.fromEntries(memory.callers.map((c) => [c.id, { ...c }])),
    facts: memory.reports.map((r) => ({ ...r })), tasks: [],
  };
  if (!state.people[speaker.id]) state.people[speaker.id] = { id: speaker.id, location: speaker.location, needs: [], offers: [] };
  return useRules(world, state, speaker.id, said);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ mock: true, ...counts })); }
  let raw = '';
  for await (const c of req) raw += c;
  const n = ++count;
  if (!/^Bearer \S+/.test(req.headers.authorization || '')) return bad(res, 'missing Bearer key');
  if (req.headers.authorization === 'Bearer bad-key') { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"Incorrect API key"}'); }
  let body;
  try { body = JSON.parse(raw); } catch { return bad(res, 'body is not JSON'); }
  const format = body.text?.format;
  if (typeof body.model !== 'string' || !Array.isArray(body.input) || body.input.length !== 2 || body.input[0].role !== 'system' || body.input[1].role !== 'user') return bad(res, 'expected model and input [system, user]');
  if (format?.type !== 'json_schema' || !format.schema || format.strict !== true) return bad(res, 'expected text.format json_schema, strict');
  let input;
  try { input = JSON.parse(body.input[1].content); } catch { return bad(res, 'user content is not JSON'); }
  await new Promise((r) => setTimeout(r, DELAY + Math.random() * DELAY));
  if (FAIL_EVERY && n % FAIL_EVERY === 0) { counts.failed++; res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('mock: try again'); }
  try {
    if (format.name === 'caller_line') { counts.actor++; return answer(res, actor(input)); }
    if (format.name === 'changes') { counts.brain++; return answer(res, brain(input)); }
    return bad(res, `unknown schema ${format.name}`);
  } catch (e) { console.error(e); res.writeHead(500); res.end(String(e.message)); }
});
server.listen(PORT, '127.0.0.1', () => console.log(`Mock Grok (NOT real Grok) on http://127.0.0.1:${PORT}/v1/responses`));
