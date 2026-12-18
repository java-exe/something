// Makes phone-join QR codes that need no tunnel: each phone joins its call room on LiveKit's own
// meeting page (meet.livekit.io) with a ticket made here; the ROLLCALL voice agent joins it too.
// Use when the venue blocks tunnels. Writes wildcard-phones.html (NOT for sharing: each code is a
// 2-hour ticket into a call). Usage: node make-wildcard-links.mjs [caller ...]
//   default: 1 2 (fan in Sector A, paramedic) when WORLD=stadium, 5 4 when festival, else 10 5. Set WORLD the same as the server.
import { readFileSync, writeFileSync } from 'node:fs';
import { makeJoin } from './livekit.mjs';
import { qrMatrix, qrSvgPath } from './qr.mjs';

process.loadEnvFile('.env');
const story = process.env.WORLD || 'flood';
const callers = process.argv.slice(2).length ? process.argv.slice(2) : { festival: ['5', '4'], stadium: ['1', '2'] }[story] ?? ['10', '5'];
const world = JSON.parse(readFileSync({ festival: 'world-festival.json', stadium: 'world-stadium.json' }[story] ?? 'world-vienna.json', 'utf8'));
const people = Array.isArray(world.people) ? world.people : Object.entries(world.people).map(([id, p]) => ({ id, ...p }));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const cards = callers.map((c, i) => {
  const join = makeJoin(c);
  if (!join) throw new Error('LiveKit is not set up in .env');
  const link = `https://meet.livekit.io/custom?liveKitUrl=${encodeURIComponent(join.url)}&token=${encodeURIComponent(join.token)}`;
  const m = qrMatrix(link, { ecl: 'L' });
  const p = people.find((x) => String(x.id) === String(c)) ?? {};
  return `<section><h2>Phone ${'AB'[i] ?? i + 1} · caller ${esc(c)} · ${esc(p.name)}</h2>
<svg viewBox="0 0 ${m.length + 8} ${m.length + 8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${qrSvgPath(m)}"/></svg>
<p class="where">You are: <b>${esc(p.name)}</b> at <b>${esc(world.places?.[p.location]?.name ?? p.location)}</b></p><p>${esc(p.card)}</p>
<p class="how">Scan, tap <b>Join room</b>, allow the microphone, wait for the AI to greet you, then speak English.</p></section>`;
});
writeFileSync('wildcard-phones.html', `<!doctype html><meta charset="utf-8"><title>ROLLCALL wildcard phones</title>
<style>body{font:16px system-ui;margin:24px;background:#f4f6f8}main{display:flex;gap:24px;flex-wrap:wrap}section{background:#fff;border-radius:12px;padding:20px;width:420px}
svg{width:380px;height:380px}h2{margin:0 0 8px;font-size:20px}.where{font-size:18px}.how{color:#5a6876}.warn{color:#9a3412}</style>
<h1>ROLLCALL · wildcard phones (exercise)</h1><p class="warn">Private: each code lets one phone into a call for 2 hours. Don't show this on the projector or in photos. Made ${new Date().toLocaleTimeString('de-AT')}.</p>
<main>${cards.join('\n')}</main>`);
console.log(`wrote wildcard-phones.html for callers ${callers.join(', ')} (codes valid 2 hours)`);
