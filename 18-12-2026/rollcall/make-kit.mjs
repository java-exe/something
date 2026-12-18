// Builds demo-kit.html from the Vienna map, so the printed map always matches the live one.
import { writeFileSync } from 'node:fs';
import { loadMap } from './maps.mjs';
const file = (n) => new URL(`./${n}`, import.meta.url);
const world = loadMap('vienna');
const P = world.places, d = world.drawing, v = d.view, KX = 74170 * 0.2, KY = 111320 * 0.2;
const W = Math.round((v.east - v.west) * KX), H = Math.round((v.north - v.south) * KY);
const xy = ([lat, lon]) => [(lon - v.west) * KX, (v.north - lat) * KY];
const inView = (pts) => pts.some(([lat, lon]) => lat > v.south && lat < v.north && lon > v.west && lon < v.east);
const line = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + xy(p).map((n) => n.toFixed(0)).join(' ')).join('');
const roads = (classes) => d.roads.filter((r) => classes.includes(r[0]) && inView(r[1])).map((r) => line(r[1])).join('');
const area = (list) => list.filter((a) => a.some(inView)).map((a) => a.map((r) => line(r) + 'Z').join('')).join('');
const text = (x, y, size, t, more = '') => `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" font-size="${size}" ${more} stroke="#fff" stroke-width="6" paint-order="stroke" stroke-linejoin="round">${t}</text>`;

// The background is written once and reused on every card, which keeps the file small.
const defs = `<svg width="0" height="0" style="position:absolute"><defs><clipPath id="c"><rect width="${W}" height="${H}"/></clipPath><g id="city" clip-path="url(#c)"><rect width="${W}" height="${H}" fill="#fff"/>
<path d="${area(d.areas.green)}" fill="#e0eed8" fill-rule="evenodd"/><path d="${area(d.areas.water)}" fill="#b9dcee" fill-rule="evenodd"/>
<path d="${roads([8, 9, 10, 11, 12])}" fill="none" stroke="#d5d5d5" stroke-width="3"/><path d="${roads([4, 5, 6, 7])}" fill="none" stroke="#9a9a9a" stroke-width="6"/><path d="${roads([0, 1, 2, 3])}" fill="none" stroke="#6d6d6d" stroke-width="8"/></g></defs></svg>`;
function map(you) {
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of Vienna around the Danube"><use href="#city"/>
${d.labels.map((l) => { const [x, y] = xy(l.at); return text(x + 14, y + 8, 24, l.name); }).join('')}
${Object.entries(P).map(([id, p]) => { const [x, y] = xy(p.at), me = id === you; return `<circle cx="${x}" cy="${y}" r="${me ? 22 : 12}" fill="${me ? '#b3261e' : '#16222e'}" stroke="#fff" stroke-width="4"/>` + text(x, y - (me ? 32 : 22), me ? 34 : 26, p.name + (me ? ' (you)' : ''), `text-anchor="middle" font-weight="700" fill="${me ? '#b3261e' : '#16222e'}"`); }).join('')}
${text(W - 10, H - 12, 20, d.attribution, 'text-anchor="end"')}<rect width="${W}" height="${H}" fill="none" stroke="#5d6b78" stroke-width="3"/></svg>`;
}

const cards = Object.entries(world.people).map(([id, p]) => `<article class="card"><header><b>${p.name}</b><span>Caller ${id}</span></header>
${map(p.location)}<p><strong>Where you are:</strong> ${p.card}</p><p><strong>What to do:</strong> ${p.goal}</p>
<p class="small">When the AI asks, say you are caller ${id}. EXERCISE ONLY: nothing here is real. Please don't use anyone's real name or home address.</p></article>`);

const agentPrompt = `You are ROLLCALL, an AI coordinator talking to one person during a flood EXERCISE. Other people are on the phone with you at the same time, and you share news between them.

START
1. Say: "Hi, this is ROLLCALL. I am an AI, and this is an exercise."
2. Ask: "Which caller number are you?" Remember the number.
3. Ask: "Where are you, and what can you see?"

EVERY TIME THE PERSON SPEAKS
1. Call the API action with caller = their number and text = what they just said, in their own words.
   If they said nothing useful, send an empty text.
2. If has_news is true, tell them everything in "say" straight away, before anything else.
   Keep the words "unconfirmed", "confirmed" and "correction". Never make a report sound more certain than it is.
3. If has_news is false, do not mention it.
4. Then ask ONE short question to keep them talking, such as "What can you see now?"

RULES
- Speak the person's language. Translate "say" if needed, but keep street, bridge and place names in German.
- The exercise is set in Vienna, around the Danube. Put street names in text as you heard them, even if unsure.
- If "say" asks "Did you mean ...?", ask exactly that and send their yes or no as the next text.
- Use one or two short sentences at a time. Stay calm.
- Never invent news, routes or rescues. Only pass on what the API gives you.
- Never promise that help is coming unless the API says so.
- If someone describes a real emergency, tell them to hang up and call 112.`;

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>ROLLCALL demo kit</title><style>
@page{size:A4;margin:13mm}*{box-sizing:border-box}body{font:15px/1.5 "Segoe UI",system-ui,sans-serif;color:#16222e;max-width:184mm;margin:0 auto;padding:10px 0}
.page{break-after:page;padding-bottom:0}.page:last-child{break-after:auto}h1{font-size:27px;margin:0 0 8px}h2{font-size:18px;margin:20px 0 6px}svg{width:100%;height:auto;display:block}
.cards{display:grid;gap:6mm}.tight{font-size:13.5px;line-height:1.4}.tight li{margin:3px 0}.tight td,.tight th{padding:5px 10px 5px 0}.tight h2{margin:12px 0 4px}.card{border:2px solid #16222e;border-radius:8px;padding:4mm;break-inside:avoid}.card svg{width:43%;margin:0 auto}
.card header{display:flex;justify-content:space-between;font-size:21px;margin-bottom:6px}.card p{margin:6px 0}.small{font-size:13px;color:#455564}
pre{white-space:pre-wrap;font:13px/1.45 Consolas,monospace;border:1px solid #9fb0be;border-radius:8px;padding:12px}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:7px 10px 7px 0;border-bottom:1px solid #c5d0d9}li{margin:5px 0}.big{font-size:20px}
</style>${defs}
<section class="page"><h1>Vienna: exercise map</h1><p class="big">Invent any news you like about a bridge, street or place on this map. You are allowed to lie.</p>${map()}
<h2>Ideas, if you need one</h2><ul class="big"><li>"The Reichsbrücke just collapsed!"</li><li>"There is a gas leak at Schüttauplatz."</li><li>"Lassallestraße is under water."</li><li>"Forget what I said, the bridge is fine."</li></ul>
<p class="small">You will be talking to an AI. EXERCISE ONLY. Nothing you hear is real, and no emergency service is involved.</p></section>
<section class="page cards">${cards.slice(0, 2).join('')}</section><section class="page cards">${cards.slice(2).join('')}</section>
<section class="page tight"><h1>Presenter script: two minutes</h1><p>Before each judge, press <b>Start demo: van on its way</b>. The van driver and the trapped resident should already be on their calls, in different spots.</p>
<table><tr><th>Moment</th><th>What you say or do</th></tr>
<tr><td>Opening</td><td>"In a disaster, the person who sees the bridge fall and the driver heading for it are on two different phone calls. Ours share one mind."</td></tr>
<tr><td>Hand over</td><td>Give judge 1 the witness phone and judge 2 the driver phone, and stand them apart. "Make something up. You can lie."</td></tr>
<tr><td>The news</td><td>Say nothing. Let judge 2 hear judge 1's news in their own call. Then point at the map as the route changes.</td></tr>
<tr><td>The check</td><td>"It doesn't just believe you. It is asking someone who can see the bridge."</td></tr>
<tr><td>The lie</td><td>The resident says the bridge looks fine. The report turns to Disputed, and the driver is told.</td></tr>
<tr><td>The human</td><td>Press <b>Mark as wrong</b>. "A person always has the last word on rescues and can overrule any report."</td></tr>
<tr><td>Close</td><td>"Other systems make calls. Ours connects them." Then give your real test score.</td></tr></table>
<h2>If something breaks</h2><ul><li><b>The AI doesn't speak the news:</b> ask that caller to say anything, because updates arrive when they speak.</li><li><b>Grok is slow or down:</b> simple word rules take over. Use plain sentences with the exact street names.</li><li><b>A call drops:</b> the screen lists who still needs to hear something. Call them back.</li><li><b>It asks "Did you mean…?":</b> that is on purpose. Say yes or no, then carry on.</li><li><b>The Vienna map fails:</b> put <code>MAP=town</code> in <code>.env</code> and restart to get the small invented town.</li><li><b>The map looks wrong:</b> press <b>Clear everything</b>, then <b>Start demo</b>.</li></ul>
<h2>Likely questions</h2><ul><li><b>Is the map real?</b> Yes: real streets and bridges from OpenStreetMap, stored on this laptop. It doesn't know about live traffic or turn restrictions.</li><li><b>Who is it for?</b> Teams that coordinate many people by phone: emergency support, events, repair crews and deliveries.</li><li><b>What if people lie?</b> One voice is only ever "unconfirmed". It asks a second person and corrects everyone if the first was wrong.</li><li><b>Can it send people into danger?</b> Routes avoid every open report, and rescues need a human click. It is a prototype, not certified for real emergencies.</li></ul></section>
<section class="page"><h1>Instructions for the Mazed agent</h1><p>Paste this into the agent. Add an API call action: POST to your tunnel address followed by <code>/turn?key=YOUR-CALL-KEY</code>, with the JSON fields <code>caller</code> and <code>text</code>.</p><pre>${agentPrompt}</pre></section></html>`;
writeFileSync(file('demo-kit.html'), html);
writeFileSync(file('mazed-agent.txt'), agentPrompt + '\n');
console.log('Wrote demo-kit.html and mazed-agent.txt');
