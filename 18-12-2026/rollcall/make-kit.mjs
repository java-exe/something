// Builds the printable demo kits from the map, so the printed maps always match the live ones.
//   demo-kit.html           flood exercise: map, the 4 core role cards, 6 crowd cards, presenter script, Mazed instructions
//   demo-kit-festival.html  the festival story (WORLD=festival): map and its 6 role cards
// The Mazed instructions are printed from mazed-agent.txt as they are: edit that file, then run this again.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadMap } from './maps.mjs';
const file = (n) => new URL(`./${n}`, import.meta.url);
const agentPrompt = readFileSync(file('mazed-agent.txt'), 'utf8').trim();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Printed positions of street and bridge labels: [lat, lon, angle in degrees]. The live screen places its own.
const LABELS = {
  flood: {
    'Reichsbrücke': [48.2286, 16.4087, -42], 'Brigittenauer Brücke': [48.2372, 16.3946, -30], 'Praterbrücke': [48.2068, 16.4402, 0],
    'Handelskai': [48.2205, 16.4155, 46], 'Lassallestraße': [48.2213, 16.4004, -42],
  },
  festival: {
    'Reichsbrücke': [48.2262, 16.4060, -42], 'Brigittenauer Brücke': [48.2398, 16.4012, -30],
    'Handelskai': [48.2324, 16.3957, 50], 'Lassallestraße': [48.2207, 16.3968, -42],
  },
};
// Names of the water and the island, in blue: [text, lat, lon, angle].
const WATER = {
  flood: [['Danube', 48.2190, 16.4245, 41], ['Neue Donau', 48.2178, 16.4405, 41]],
  festival: [['Danube', 48.2298, 16.4040, 45], ['Neue Donau', 48.2235, 16.4190, 45], ['Donauinsel', 48.2321, 16.4050, 45]],
};
// Where a place name goes when "above the dot" would cover something else.
const SIDE = {
  flood: { handelskai_shop: 'left', millennium: 'left', unocity: 'right', schuettauplatz: 'right', mexikoplatz: 'left', marina: 'right' },
  festival: { medictent: 'left', northexit: 'left', ubahn: 'right', copa: 'right', shuttle: 'left', stage: 'left', donauturm: 'right' },
};

function drawer(world, story) {
  const d = world.drawing, v = d.view, P = world.places;
  const S = 1200 / ((v.east - v.west) * 74170), KX = 74170 * S, KY = 111320 * S;
  const W = Math.round((v.east - v.west) * KX), H = Math.round((v.north - v.south) * KY);
  const xy = ([lat, lon]) => [(lon - v.west) * KX, (v.north - lat) * KY];
  const inView = (pts) => pts.some(([lat, lon]) => lat > v.south && lat < v.north && lon > v.west && lon < v.east);
  const line = (pts) => pts.map((p, i) => (i ? 'L' : 'M') + xy(p).map((n) => n.toFixed(0)).join(' ')).join('');
  const roads = (classes) => d.roads.filter((r) => classes.includes(r[0]) && inView(r[1])).map((r) => line(r[1])).join('');
  const area = (list) => list.filter((a) => a.some(inView)).map((a) => a.map((r) => line(r) + 'Z').join('')).join('');
  const text = (x, y, size, t, more = '') => `<text x="${x.toFixed(0)}" y="${y.toFixed(0)}" font-size="${size}" ${more} stroke="#fff" stroke-width="${size / 4}" paint-order="stroke" stroke-linejoin="round">${esc(t)}</text>`;
  const turned = (lat, lon, angle, size, t, more) => { const [x, y] = xy([lat, lon]); return text(x, y, size, t, `text-anchor="middle" transform="rotate(${angle} ${x.toFixed(0)} ${y.toFixed(0)})" ${more}`); };

  // The background is written once and reused on every map, which keeps the file small.
  const defs = `<svg width="0" height="0" style="position:absolute"><defs><clipPath id="c"><rect width="${W}" height="${H}"/></clipPath><g id="city" clip-path="url(#c)"><rect width="${W}" height="${H}" fill="#fff"/>
<path d="${area(d.areas.green)}" fill="#e0eed8" fill-rule="evenodd"/><path d="${area(d.areas.water)}" fill="#b9dcee" fill-rule="evenodd"/>
<path d="${roads([8, 9, 10, 11, 12])}" fill="none" stroke="#d5d5d5" stroke-width="3"/><path d="${roads([4, 5, 6, 7])}" fill="none" stroke="#9a9a9a" stroke-width="6"/><path d="${roads([0, 1, 2, 3])}" fill="none" stroke="#6d6d6d" stroke-width="8"/>
${WATER[story].map(([t, lat, lon, a]) => turned(lat, lon, a, 30, t, 'font-style="italic" fill="#2f6f95" stroke-opacity="0"')).join('')}
${d.labels.map((l) => { const at = LABELS[story][l.name]; return at ? turned(at[0], at[1], at[2], 24, l.name, 'fill="#3d4d5b"') : ''; }).join('')}</g></defs></svg>`;

  // you: the reader's place, drawn in red. zoom: show only the part of the map around it, for small cards.
  function map(you, zoom = false) {
    const big = zoom ? 1.45 : 1;
    let box = [0, 0, W, H];
    if (zoom) {
      const w = W * 0.6, h = H * 0.6, [x, y] = xy(P[you].at);
      box = [Math.min(Math.max(x - w / 2, 0), W - w), Math.min(Math.max(y - h / 2, 0), H - h), w, h];
    }
    const [bx, by, bw, bh] = box.map((n) => Math.round(n));
    // Your own place first, so its name always gets a spot. On small maps, names that would collide are left out.
    const order = Object.keys(P).sort((a, b) => (b === you) - (a === you)), dots = [], names = [];
    // Already used: the credit line in the corner and your own dot.
    const [ux, uy] = P[you] ? xy(P[you].at) : [-1e4, -1e4], ur = 20 * big;
    const taken = [[bx + bw - 330 * big, by + bh - 34 * big, bx + bw, by + bh], [ux - ur, uy - ur, ux + ur, uy + ur]];
    for (const id of order) {
      const p = P[id], [x, y] = xy(p.at), me = id === you, size = me ? (zoom ? 40 : 34) : 25 * big, r = (me ? 20 : 11) * big;
      const name = p.name + (me ? ' (you)' : ''), wide = name.length * size * 0.6;
      dots.push(`<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r}" fill="${me ? '#b3261e' : '#16222e'}" stroke="#fff" stroke-width="4"/>`);
      // Keep the name inside the map: try the other side of the dot, else put it above and slide it along.
      const level = (s) => s === 'above' ? y - r - 10 - size >= by : y - size / 2 >= by && y + size / 3 <= by + bh;
      const fits = (s) => level(s) && (s === 'left' ? x - r - 8 - wide >= bx : s === 'right' ? x + r + 8 + wide <= bx + bw : x - wide / 2 >= bx && x + wide / 2 <= bx + bw);
      const inside = x > bx && x < bx + bw && y > by && y < by + bh;
      const wish = me && zoom ? 'above' : SIDE[story][id] ?? 'above';
      const side = [wish, { left: 'right', right: 'left' }[wish], 'above'].find((s) => s && fits(s)) ?? 'above';
      const mid = Math.min(Math.max(x, bx + wide / 2 + 6), bx + bw - wide / 2 - 6);
      const [tx, ty, anchor] = side === 'left' ? [x - r - 8, y + size / 3, 'end'] : side === 'right' ? [x + r + 8, y + size / 3, 'start'] : [mid, y - r - 10, 'middle'];
      const left = anchor === 'end' ? tx - wide : anchor === 'start' ? tx : tx - wide / 2, box = [left, ty - size * 0.8, left + wide, ty + size * 0.2];
      if (zoom && !me && (!inside || !fits(side) || taken.some((b) => box[0] < b[2] && b[0] < box[2] && box[1] < b[3] && b[1] < box[3]))) continue;
      taken.push(box);
      names.push(text(tx, ty, size, name, `text-anchor="${anchor}" font-weight="700" fill="${me ? '#b3261e' : '#16222e'}"`));
    }
    dots.push(dots.shift()); // your dot on top
    return `<svg viewBox="${bx} ${by} ${bw} ${bh}" role="img" aria-label="Map of Vienna around the Danube"><use href="#city"/>${dots.join('')}${names.join('')}
${text(bx + bw - 10, by + bh - 12, 20 * big, d.attribution, 'text-anchor="end"')}<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="#5d6b78" stroke-width="3"/></svg>`;
  }
  return { defs, map };
}

const CSS = `@page{size:A4;margin:13mm}*{box-sizing:border-box}body{font:15px/1.5 "Segoe UI",system-ui,sans-serif;color:#16222e;max-width:184mm;margin:0 auto;padding:10px 0}
.page{break-after:page;padding-bottom:0}.page:last-child{break-after:auto}h1{font-size:27px;margin:0 0 8px}h2{font-size:18px;margin:20px 0 6px}svg{width:100%;height:auto;display:block}
.cards{display:grid;gap:6mm}.tight{font-size:12.5px;line-height:1.33}.tight li{margin:2px 0}.tight td,.tight th{padding:3px 10px 3px 0}.tight h2{margin:9px 0 3px}.card{border:2px solid #16222e;border-radius:8px;padding:4mm;break-inside:avoid}.card svg{width:47%;margin:0 auto}
.card header{display:flex;justify-content:space-between;font-size:21px;margin-bottom:6px}.card p{margin:6px 0}.small{font-size:13px;color:#455564}
.crowd h1{font-size:21px;margin:0 0 1mm}.crowd .lead{margin:0 0 3mm;font-size:13px;color:#455564}.grid{display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.mini{border:1.5px dashed #16222e;border-radius:6px;padding:3mm;font-size:12.5px;line-height:1.38;break-inside:avoid;height:77mm;overflow:hidden}
.mini header{display:flex;justify-content:space-between;font-size:16px;margin-bottom:2mm}.mini svg{width:48%;float:left;margin:0 3mm 1mm 0}.mini p{margin:0 0 1.6mm}.mini .small{font-size:10.5px;clear:both}
pre{white-space:pre-wrap;font:13px/1.45 Consolas,monospace;border:1px solid #9fb0be;border-radius:8px;padding:12px}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:7px 10px 7px 0;border-bottom:1px solid #c5d0d9}li{margin:5px 0}.big{font-size:20px}
.fmap svg{width:88%;margin:0 auto}.ideas{font-size:16px;columns:2;column-gap:8mm;margin:0}.ideas li{margin:2px 0}`;

const WORDS = {
  en: { where: 'Where you are', what: 'What to do', caller: 'Caller', note: (id) => `When the AI asks, say you are caller ${id}. EXERCISE ONLY: nothing here is real. Please don't use anyone's real name or home address.`, short: (id) => `Say you are caller ${id}. EXERCISE ONLY: nothing here is real.` },
  de: { where: 'Wo Sie sind', what: 'Was Sie tun', caller: 'Anrufer', note: (id) => `Wenn die KI fragt: Sie sind Anrufer ${id}. NUR EINE ÜBUNG: nichts davon ist echt.`, short: (id) => `Sagen Sie, Sie sind Anrufer ${id}. NUR EINE ÜBUNG: nichts davon ist echt.` },
};
const cardText = (id, p) => { const w = WORDS[p.lang] ?? WORDS.en; return { w, body: `<p><strong>${w.where}:</strong> ${esc(p.card)}</p><p><strong>${w.what}:</strong> ${esc(p.goal)}</p>` }; };
const bigCard = (draw, id, p) => { const { w, body } = cardText(id, p); return `<article class="card"><header><b>${esc(p.name)}</b><span>${w.caller} ${id}</span></header>${draw.map(p.location)}${body}<p class="small">${w.note(id)}</p></article>`; };
const miniCard = (draw, id, p) => { const { w, body } = cardText(id, p); return `<article class="mini"><header><b>${esc(p.name)}</b><span>${w.caller} ${id}</span></header>${draw.map(p.location, true)}${body}<p class="small">${w.short(id)}</p></article>`; };
const page = (title, defs, sections) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><style>${CSS}</style>${defs}\n${sections.join('\n')}</html>`;

// ---------- flood exercise ----------
{
  const world = loadMap('vienna', 'flood'), draw = drawer(world, 'flood');
  const people = Object.entries(world.people), core = people.filter(([id]) => Number(id) <= 4), crowd = people.filter(([id]) => Number(id) > 4);
  const html = page('ROLLCALL demo kit', draw.defs, [
    `<section class="page"><h1>Vienna: exercise map</h1><p class="big">Invent any news you like about a bridge, street or place on this map. You are allowed to lie.</p>${draw.map()}
<h2>Ideas, if you need one</h2><ul class="big"><li>"The Reichsbrücke just collapsed!"</li><li>"There is a gas leak at Schüttauplatz."</li><li>"Lassallestraße is under water."</li><li>"Der Handelskai ist überflutet."</li><li>"Forget what I said, the bridge is fine."</li></ul>
<p class="small">You will be talking to an AI. EXERCISE ONLY. Nothing you hear is real, and no emergency service is involved.</p></section>`,
    `<section class="page cards">${core.slice(0, 2).map(([id, p]) => bigCard(draw, id, p)).join('')}</section>`,
    `<section class="page cards">${core.slice(2).map(([id, p]) => bigCard(draw, id, p)).join('')}</section>`,
    `<section class="page crowd"><h1>Crowd roles: callers ${crowd[0][0]} to ${crowd.at(-1)[0]}</h1><p class="lead">Only if more people want to play. Cut along the dashed lines. The four cards before this page are the ones that matter for the demo.</p>
<div class="grid">${crowd.map(([id, p]) => miniCard(draw, id, p)).join('')}</div></section>`,
    `<section class="page tight"><h1>Presenter script: two minutes</h1><p>Before each judge, press <b>New exercise</b> (it puts the van on its way). The van driver and the trapped resident should already be on their calls, in different spots.</p>
<table><tr><th>Moment</th><th>What you say or do</th></tr>
<tr><td>Opening</td><td>"In a disaster, the person who sees the bridge fall and the driver heading for it are on two different phone calls. Ours share one mind."</td></tr>
<tr><td>Hand over</td><td>Give judge 1 the witness phone and judge 2 the driver phone, and stand them apart. "Make something up. You can lie."</td></tr>
<tr><td>The news</td><td>Say nothing. Let judge 2 hear judge 1's news in their own call. Then point at the map as the route changes.</td></tr>
<tr><td>The check</td><td>"It doesn't just believe you. It is asking someone who can see the bridge."</td></tr>
<tr><td>The lie</td><td>The resident says the bridge looks fine. The report turns to Disputed, and the driver is told.</td></tr>
<tr><td>Show it</td><td>On the Percept-1 voice call, the witness turns on the camera and points it at a picture of a flooded street. "It sees what you see, and that counts as evidence."</td></tr>
<tr><td>Everyone</td><td>Press <b>Join codes</b>. "Scan this. You're a caller now." Every judge's phone becomes part of the same mind.</td></tr>
<tr><td>The human</td><td>Press <b>Mark as wrong</b>. "A person always has the last word on rescues and can overrule any report."</td></tr>
<tr><td>Close</td><td>"Other systems make calls. Ours connects them." Then give your real test score.</td></tr></table>
<h2>More players, or another story</h2><ul><li><b>Crowd:</b> hand out the crowd cards (callers 5 to 10). Nothing changes on the screen; more callers just means more witnesses to ask and more helpers to choose from.</li><li><b>Festival:</b> put <code>WORLD=festival</code> in <code>.env</code> and restart. Same map and brain, an open-air festival on the Donauinsel instead of a flood. Print <code>demo-kit-festival.pdf</code>.</li></ul>
<h2>If something breaks</h2><ul><li><b>The AI doesn't speak the news:</b> on browser phones news arrives by itself within about 2 seconds; on Percept-1 voice calls the AI says it about 10 seconds after the witness stops talking. If nothing comes after 15 seconds, ask "anything new?". On other voice platforms, ask the caller to say anything.</li><li><b>Percept-1 or LiveKit fails:</b> use the browser phone (Join codes). Same brain, same screen.</li><li><b>Grok is slow or down:</b> simple word rules take over. Use plain sentences with the exact street names.</li><li><b>A call drops:</b> the screen lists who still needs to hear something. Call them back.</li><li><b>It asks "Did you mean…?":</b> that is on purpose. Say yes or no, then carry on.</li><li><b>The Vienna map fails:</b> put <code>MAP=town</code> in <code>.env</code> and restart to get the small invented town.</li><li><b>The map looks wrong:</b> press <b>Clear everything</b>, then <b>New exercise</b>.</li></ul>
<h2>Likely questions</h2><ul><li><b>Is the map real?</b> Yes: real streets and bridges from OpenStreetMap, stored on this laptop. It doesn't know about live traffic or turn restrictions.</li><li><b>Who is it for?</b> Teams that coordinate many people by phone: emergency support, events, repair crews and deliveries.</li><li><b>What if people lie?</b> One voice is only ever "unconfirmed". It asks a second person and corrects everyone if the first was wrong.</li><li><b>Can it send people into danger?</b> Routes avoid every open report, and rescues need a human click. It is a prototype, not certified for real emergencies.</li></ul></section>`,
    `<section class="page"><h1>Instructions for the Mazed agent</h1><p>Paste this into the agent. Add an API call action: POST to your tunnel address followed by <code>/turn?key=YOUR-CALL-KEY</code>, with the JSON fields <code>caller</code> and <code>text</code>.</p><pre>${esc(agentPrompt)}</pre></section>`,
  ]);
  writeFileSync(file('demo-kit.html'), html);
}

// ---------- festival story ----------
{
  const world = loadMap('vienna', 'festival'), draw = drawer(world, 'festival');
  const html = page('ROLLCALL festival kit', draw.defs, [
    `<section class="page"><h1>Donauinsel festival: exercise map</h1><p class="big">An evening open-air festival on the Donauinsel. A storm is coming. Invent any news you like about the stage, the exits, the bridges or the U-Bahn. You are allowed to lie.</p><div class="fmap">${draw.map()}</div>
<h2>Ideas, if you need one</h2><ul class="ideas"><li>"People are pushing on the Reichsbrücke!"</li><li>"The roof of the main stage is swaying."</li><li>"Die U1 Station ist gesperrt."</li><li>"Lightning hit Copa Beach."</li></ul>
<p class="small">Start the server with <code>WORLD=festival</code> in <code>.env</code>. <b>New exercise</b> sends the shuttle van from the shuttle stop to the guest in a wheelchair at Copa Beach. You will be talking to an AI. EXERCISE ONLY. Nothing you hear is real, and no emergency service is involved.</p></section>`,
    `<section class="page crowd"><h1>Festival roles: callers 1 to ${Object.keys(world.people).length}</h1><p class="lead">Callers 1 to 4 matter most: the guest makes news, the shuttle driver hears it, the guest in a wheelchair waits for the shuttle, the doctor tells the truth. Cut along the dashed lines.</p>
<div class="grid">${Object.entries(world.people).map(([id, p]) => miniCard(draw, id, p)).join('')}</div></section>`,
  ]);
  writeFileSync(file('demo-kit-festival.html'), html);
}
console.log('Wrote demo-kit.html and demo-kit-festival.html');
