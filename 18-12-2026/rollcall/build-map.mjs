// Turns OpenStreetMap data into vienna-roads.json (road network + water and parks for drawing).
// Only needed again if you want another area:  node build-map.mjs [already-downloaded.json]
// Map data: © OpenStreetMap contributors, ODbL.
import { readFileSync, writeFileSync } from 'node:fs';

const BBOX = { south: 48.193, west: 16.355, north: 48.256, east: 16.45 };
const SPEED = { motorway: 75, motorway_link: 45, trunk: 50, trunk_link: 40, primary: 38, primary_link: 32, secondary: 32, secondary_link: 28, tertiary: 28, tertiary_link: 25, unclassified: 24, residential: 20, living_street: 8 };
const query = `[out:json][timeout:90][bbox:${BBOX.south},${BBOX.west},${BBOX.north},${BBOX.east}];
(way["highway"~"^(${Object.keys(SPEED).join('|')})$"];way["natural"="water"];relation["natural"="water"];way["leisure"="park"];relation["leisure"="park"];way["landuse"="forest"];way["natural"="wood"];relation["natural"="wood"];);out body geom qt;`;

async function load() {
  if (process.argv[2]) return JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'user-agent': 'hackathon-map-prototype/1.0' } });
  if (!r.ok) throw new Error(`OpenStreetMap server answered ${r.status}. Try again in a minute.`);
  return r.json();
}

const round = (v) => Math.round(v * 1e5) / 1e5;
const rad = Math.PI / 180;
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * Math.cos(48.22 * rad));

// Douglas-Peucker: drop points that don't change the shape by more than `tol` metres.
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts.at(-1)], k = Math.cos(48.22 * rad);
  const dx = (b[1] - a[1]) * k, dy = b[0] - a[0], len = Math.hypot(dx, dy);
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const px = (pts[i][1] - a[1]) * k, py = pts[i][0] - a[0];
    const d = (len ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py)) * 111320;
    if (d > far) { far = d; at = i; }
  }
  return far <= tol ? [a, b] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

// Multipolygon outlines arrive in pieces. Join them end to end.
function rings(parts) {
  const open = parts.map((p) => p.slice()), out = [], k = (p) => p.join();
  while (open.length) {
    const ring = open.pop();
    while (k(ring[0]) !== k(ring.at(-1))) {
      const i = open.findIndex((p) => k(p[0]) === k(ring.at(-1)) || k(p.at(-1)) === k(ring.at(-1)));
      if (i < 0) break;
      const [next] = open.splice(i, 1);
      ring.push(...(k(next[0]) === k(ring.at(-1)) ? next : next.reverse()).slice(1));
    }
    if (ring.length > 3) out.push(ring);
  }
  return out;
}

const osm = await load();
const line = (g) => g.filter(Boolean).map((p) => [round(p.lat), round(p.lon)]);
const roads = osm.elements.filter((e) => e.type === 'way' && SPEED[e.tags?.highway] && !['no', 'private'].includes(e.tags.motor_vehicle ?? e.tags.vehicle ?? e.tags.access) && e.tags.area !== 'yes');

const uses = new Map();
for (const w of roads) w.nodes.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));
const names = [], nameId = new Map(), nodes = [], nodeId = new Map(), edges = [];
const idOf = (map, list, key, value) => { if (!map.has(key)) { map.set(key, list.length); list.push(value); } return map.get(key); };

for (const w of roads) {
  const pts = line(w.geometry);
  if (pts.length !== w.nodes.length) continue;
  const t = w.tags, label = t['bridge:name'] ?? t.name;
  const name = label ? idOf(nameId, names, label, { name: label, bridge: 0 }) : -1;
  if (name >= 0 && t.bridge && /brücke|steg/i.test(label)) names[name].bridge = 1;
  const way = t.oneway === '-1' ? -1 : ['yes', '1', 'true'].includes(t.oneway) || t.junction === 'roundabout' || t.highway === 'motorway' ? 1 : 0;
  let start = 0;
  for (let i = 1; i < pts.length; i++) {
    if (uses.get(w.nodes[i]) < 2) continue;
    let g = pts.slice(start, i + 1), a = w.nodes[start], b = w.nodes[i];
    start = i;
    if (way === -1) { g = g.reverse(); [a, b] = [b, a]; }
    const len = g.slice(1).reduce((s, p, j) => s + metres(g[j], p), 0);
    edges.push([idOf(nodeId, nodes, a, g[0]), idOf(nodeId, nodes, b, g.at(-1)), Math.round(len), Math.round(len / SPEED[t.highway] * 3.6 * 10) / 10, name, way ? 1 : 0, Object.keys(SPEED).indexOf(t.highway), simplify(g, 2)]);
  }
}

// Keep only the part where every place can reach every other place.
const fwd = nodes.map(() => []), back = nodes.map(() => []);
for (const [a, b, , , , one] of edges) { fwd[a].push(b); back[b].push(a); if (!one) { fwd[b].push(a); back[a].push(b); } }
const reach = (adj, from) => { const seen = new Set([from]), todo = [from]; while (todo.length) for (const n of adj[todo.pop()]) if (!seen.has(n)) { seen.add(n); todo.push(n); } return seen; };
const centre = nodes.map((p, i) => [metres(p, [48.2185, 16.392]), i]).sort((a, b) => a[0] - b[0]);
let core;
for (const [, i] of centre) { const a = reach(fwd, i), b = reach(back, i); core = new Set([...a].filter((x) => b.has(x))); if (core.size > nodes.length / 2) break; }

const areas = { water: [], green: [] };
for (const e of osm.elements) {
  const t = e.tags ?? {};
  const kind = t.natural === 'water' ? 'water' : t.leisure === 'park' || t.landuse === 'forest' || t.natural === 'wood' ? 'green' : null;
  if (!kind) continue;
  const parts = e.type === 'way' ? [line(e.geometry)] : rings(e.members.filter((m) => m.type === 'way' && m.geometry).map((m) => line(m.geometry)));
  const shape = parts.map((p) => simplify(p.slice(0, -1), 4)).filter((p) => p.length > 2);
  if (shape.length) areas[kind].push(shape);
}

writeFileSync(new URL('./vienna-roads.json', import.meta.url), JSON.stringify({ attribution: '© OpenStreetMap contributors', bbox: BBOX, classes: Object.keys(SPEED), names, nodes, core: [...core], edges, areas }));
console.log(`${edges.length} road pieces, ${names.length} names, ${core.size} of ${nodes.length} junctions connected, ${areas.water.length} water and ${areas.green.length} green areas`);
