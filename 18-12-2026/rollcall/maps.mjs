// Two kinds of map behind one interface, so the rest of ROLLCALL doesn't care which is used.
//   town:   the small invented town in world.json
//   vienna: real streets from OpenStreetMap, stored locally, so no internet is needed
// Each map offers: places, links, route(), touches(), distance(), reach, hear()

import { readFileSync } from 'node:fs';
const json = (name) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8'));

// On the Vienna map, WORLD picks the story: the flood (default) or WORLD=festival for world-festival.json.
export function loadMap(which = process.env.MAP || 'vienna', story = process.env.WORLD || 'flood') {
  if (which === 'town') return town(json('world.json'));
  if (story === 'stadium') return town(json('world-stadium.json')); // a concert in the Ernst Happel Stadion, drawn by hand
  if (which === 'vienna') {
    if (!['flood', 'vienna', 'festival'].includes(story)) throw new Error(`Unknown WORLD "${story}". Use flood, festival or stadium.`);
    const w = json(story === 'festival' ? 'world-festival.json' : 'world-vienna.json');
    return city(w, json(w.roads));
  }
  throw new Error(`Unknown MAP "${which}". Use vienna or town.`);
}

// ---------- invented town ----------
function town(world) {
  const route = (from, to, closed = new Set()) => {
    if (!world.places[from] || !world.places[to]) return null;
    const best = { [from]: { minutes: 0, links: [] } }, done = new Set();
    for (;;) {
      const here = Object.keys(best).filter((p) => !done.has(p)).sort((a, b) => best[a].minutes - best[b].minutes)[0];
      if (!here) return null;
      if (here === to) return { by: 'road', ...best[to], say: best[to].links };
      done.add(here);
      if (here !== from && closed.has(here)) continue; // never drive through a danger area
      for (const [id, l] of Object.entries(world.links)) {
        const next = closed.has(id) ? null : l.from === here ? l.to : l.to === here ? l.from : null;
        if (!next || done.has(next)) continue;
        const minutes = best[here].minutes + l.minutes;
        if (!best[next] || minutes < best[next].minutes) best[next] = { minutes, links: [...best[here].links, id] };
      }
    }
  };
  return {
    ...world, kind: 'town', route, reach: Infinity,
    touches: (r, place) => r.links.some((l) => world.links[l].from === place || world.links[l].to === place),
    distance: (place, target) => Math.min(...(world.links[target] ? [world.links[target].from, world.links[target].to] : [target]).map((e) => route(place, e)?.minutes ?? 999)),
    hear(text) {
      const t = text.toLowerCase(), hit = ([id, x]) => x.words.some((w) => t.includes(w)) && id;
      // Road names can contain place words ("Station Street"), so roads come first.
      const id = Object.entries(world.links).map(hit).find(Boolean) ?? Object.entries(world.places).map(hit).find(Boolean);
      return id ? [{ id, sure: true }] : [];
    },
  };
}

// ---------- real city ----------
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 74170);

function city(world, data) {
  const { nodes, edges, names } = data;
  const links = Object.fromEntries(names.map((n, i) => [`r${i}`, { name: n.name, bridge: Boolean(n.bridge) }]));
  const core = new Set(data.core);
  const out = nodes.map(() => []);
  const byName = names.map(() => []);
  edges.forEach(([a, b, , , name, oneway], i) => {
    if (core.has(a) && core.has(b)) { out[a].push([i, b]); if (!oneway) out[b].push([i, a]); }
    if (name >= 0) byName[name].push(i);
  });
  const nearNode = (p) => data.core.reduce((best, n) => { const d = metres(nodes[n], p); return d < best[1] ? [n, d] : best; }, [-1, Infinity])[0];
  const places = Object.fromEntries(Object.entries(world.places).map(([id, p]) => [id, { ...p, node: nearNode(p.at) }]));
  const DANGER_RADIUS = 140;

  // Dijkstra with a small binary heap. Times are seconds at realistic city speeds.
  function search(from, to, shut) {
    const time = new Float64Array(nodes.length).fill(Infinity), via = new Int32Array(nodes.length).fill(-1), prev = new Int32Array(nodes.length).fill(-1);
    const heap = [[0, from]];
    const push = (x) => { let i = heap.push(x) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) { heap[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
      return top;
    };
    time[from] = 0;
    while (heap.length) {
      const [t, n] = pop();
      if (t > time[n]) continue;
      if (n === to) break;
      for (const [e, next] of out[n]) {
        if (shut(e)) continue;
        const arrive = t + edges[e][3] + 4; // a few seconds per junction
        if (arrive < time[next]) { time[next] = arrive; via[next] = e; prev[next] = n; push([arrive, next]); }
      }
    }
    if (time[to] === Infinity) return null;
    const list = [];
    for (let n = to; n !== from; n = prev[n]) list.push([via[n], prev[n]]);
    return { seconds: time[to], list: list.reverse() };
  }

  function route(from, to, closed = new Set()) {
    const a = places[from], b = places[to];
    if (!a || !b) return null;
    if (a.node === b.node) return { by: 'road', minutes: 0, links: [], say: [], path: [] };
    const areas = [...closed].filter((c) => places[c] && c !== from && c !== to).map((c) => places[c].at);
    const shut = (e) => closed.has(`r${edges[e][4]}`) || areas.some((p) => metres(nodes[edges[e][0]], p) < DANGER_RADIUS || metres(nodes[edges[e][1]], p) < DANGER_RADIUS);
    const found = search(a.node, b.node, shut);
    if (!found) return null;

    const path = [], parts = [];
    for (const [e, start] of found.list) {
      const [x, , len, , name, , , shape] = edges[e];
      path.push(...(x === start ? shape : shape.slice().reverse()).slice(path.length ? 1 : 0));
      if (name < 0) continue;
      if (parts.at(-1)?.name === name) parts.at(-1).len += len; else parts.push({ name, len });
    }
    // Say at most four names: bridges first, then the longest stretches, in driving order.
    const spoken = [];
    for (const p of parts) if ((names[p.name].bridge || p.len > 220) && !spoken.some((s) => s.name === p.name)) spoken.push(p);
    const keep = new Set(spoken.slice().sort((p, q) => names[q.name].bridge - names[p.name].bridge || q.len - p.len).slice(0, 4));
    return {
      by: 'road', minutes: Math.max(1, Math.round(found.seconds / 60)), links: [...new Set(parts.map((p) => `r${p.name}`))],
      say: spoken.filter((p) => keep.has(p)).map((p) => `r${p.name}`), path,
    };
  }

  const roadDistance = (p, link) => Math.min(...byName[Number(link.slice(1))].flatMap((e) => edges[e][7].map((q) => metres(p, q))));
  const distance = (place, target) => links[target] ? roadDistance(places[place].at, target) : metres(places[place].at, places[target].at);

  // ---- hearing street names, even when speech recognition gets them slightly wrong ----
  const squash = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/strasse|street|strase/g, 'str').replace(/bridge|bruecke|brucke|bruke/g, 'bruk').replace(/square/g, 'platz')
    .replace(/ph/g, 'f').replace(/tz/g, 'z').replace(/ck/g, 'k').replace(/([a-z])\1/g, '$1').trim();
  const join = (s) => squash(s).replace(/ /g, '');
  function likeness(a, b) {
    if (a === b) return 1;
    if (Math.abs(a.length - b.length) > 4) return 0;
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; }
    return 1 - row[b.length] / Math.max(a.length, b.length);
  }
  const ending = (s) => s.match(/(str|bruk|gase|plaz|weg|kai)$/)?.[0] ?? '';
  function score(heard, name) {
    const full = likeness(heard, name), e = ending(name);
    if (full === 1 || !e || ending(heard) !== e) return full;
    return (full + likeness(heard.slice(0, -e.length), name.slice(0, -e.length))) / 2; // "-straße" alone proves nothing
  }
  const placeWords = Object.entries(places).flatMap(([id, p]) => p.words.map((w) => [join(w), id]));
  const taken = new Set(placeWords.map(([w]) => w));
  const vocabulary = [...placeWords, ...names.map((n, i) => [join(n.name), `r${i}`]).filter(([w]) => !taken.has(w))].map(([w, id]) => [w, id, letters(w)]);
  // Cheap check first: if the letters alone differ too much, the spelling can't be close.
  function letters(w) { const c = new Uint8Array(36); for (const ch of w) c[ch < 'a' ? ch.charCodeAt(0) - 48 : ch.charCodeAt(0) - 87]++; return c; }
  function canMatch(a, b, la, lb, min) {
    const longest = Math.max(la, lb), allowed = longest * (1 - min) * 2 + 1e-6;
    let diff = Math.abs(la - lb);
    for (let i = 0; i < 36; i++) { diff += Math.abs(a[i] - b[i]); if (diff > allowed) return false; }
    return true;
  }
  const SMALL = new Set('the a an this that on at of in to is was just and near over under by from i you we it der die das den dem des am im an auf ist war gerade alte old my our all'.split(' '));

  function hear(text, { near, likely = [] } = {}) {
    const words = squash(text).split(/ +/).filter(Boolean), hits = [];
    for (let i = 0; i < words.length; i++) {
      for (let n = 1; n <= 5 && i + n <= words.length; n++) {
        const w = words.slice(i, i + n).join('');
        const weak = words.slice(i, i + n).some((x) => SMALL.has(x)); // "no, the bridge" is not Hohe Brücke
        if (w.length < 2 || /^(str|bruk|plaz)$/.test(w)) continue;
        const mine = letters(w), need = weak ? 0.93 : 0.66;
        for (const [name, id, theirs] of vocabulary) {
          if (!canMatch(mine, theirs, w.length, name.length, need)) continue;
          const s = name.length < 6 || w.length < 6 ? Number(name === w) : score(w, name);
          if (s >= need) hits.push({ id, s, i, n, d: near && links[id] ? roadDistance(places[near].at, id) : 0 });
        }
      }
    }
    hits.sort((a, b) => b.s - a.s || b.n - a.n || a.d - b.d);
    const picked = [];
    for (const h of hits) if (!picked.some((p) => p.id === h.id || (h.i < p.i + p.n && p.i < h.i + h.n))) picked.push(h);
    const found = picked.slice(0, 4).map((h) => ({ id: h.id, sure: h.s >= 0.86 }));
    // "the bridge" without a name: the one being discussed, or the closest big one.
    if (words.includes('bruk') && !found.some((f) => links[f.id]?.bridge)) {
      const id = likely.find((l) => links[l]?.bridge) ?? (near && Object.keys(links).filter((l) => links[l].bridge && byName[Number(l.slice(1))].some((e) => edges[e][6] <= 4))
        .sort((a, b) => roadDistance(places[near].at, a) - roadDistance(places[near].at, b))[0]);
      if (id) found.unshift({ id, sure: true });
    }
    return found;
  }

  const shape = (id) => links[id] ? byName[Number(id.slice(1))].map((e) => edges[e][7]) : [];
  const middle = (id) => { const p = shape(id).reduce((a, b) => (b.length > a.length ? b : a), []); return p[p.length >> 1]; };
  const labels = (world.labels ?? []).map((name) => ({ name, at: middle(`r${names.findIndex((n) => n.name === name)}`) }));
  const drawing = { view: world.view, labels, attribution: data.attribution, areas: data.areas, roads: edges.map((e) => [e[6], e[7]]) };
  return { ...world, kind: 'city', places, links, route, distance, reach: 1500, hear, shape, drawing,
    boatPlaces: Object.keys(places).filter((p) => places[p].boat),
    touches: (r, place) => (r.path ?? []).some((p) => metres(p, places[place].at) < DANGER_RADIUS) };
}
