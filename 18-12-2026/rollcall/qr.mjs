// A small QR code encoder with no dependencies. Works in Node and in the browser.
//   qrMatrix(text, { ecl: 'M' })  ->  array of rows, true = dark module
//   qrSvgPath(matrix)             ->  SVG path data, one unit per module, 4-module quiet zone
// Byte mode (UTF-8), error correction L or M, versions 1 to 40, automatic mask choice.
// Self-test: node qr.mjs --test

const ECL = { L: { bits: 1, i: 0 }, M: { bits: 0, i: 1 } };
// Index 0 unused. From ISO/IEC 18004 table 9.
const EC_PER_BLOCK = [
  [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
];
const BLOCKS = [
  [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
];

const rawModules = (v) => {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; if (v >= 7) n -= 36; }
  return n;
};
const totalCodewords = (v) => Math.floor(rawModules(v) / 8);
export const dataCodewords = (v, ecl) => totalCodewords(v) - EC_PER_BLOCK[ECL[ecl].i][v] * BLOCKS[ECL[ecl].i][v];

// ---- Reed-Solomon over GF(256), polynomial 0x11D ----
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 0x80 ? 0x11d : 0); }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function generator(degree) {
  let g = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
    g = next;
  }
  return g; // highest power first, g[0] = 1
}
export function rsRemainder(data, degree) {
  const g = generator(degree), rem = new Array(degree).fill(0);
  for (const b of data) {
    const f = b ^ rem.shift();
    rem.push(0);
    for (let j = 0; j < degree; j++) rem[j] ^= mul(g[j + 1], f);
  }
  return rem;
}

// ---- bits ----
class Bits {
  constructor() { this.a = []; }
  put(value, n) { for (let i = n - 1; i >= 0; i--) this.a.push((value >>> i) & 1); }
}
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

function segment(text, mode, v) {
  const b = new Bits();
  if (mode === 'alnum') {
    b.put(0b0010, 4); b.put(text.length, v < 10 ? 9 : v < 27 ? 11 : 13);
    for (let i = 0; i < text.length; i += 2) {
      const a = ALNUM.indexOf(text[i]);
      if (i + 1 < text.length) b.put(a * 45 + ALNUM.indexOf(text[i + 1]), 11); else b.put(a, 6);
    }
  } else {
    const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
    b.put(0b0100, 4); b.put(bytes.length, v < 10 ? 8 : 16);
    for (const x of bytes) b.put(x, 8);
  }
  return b.a;
}

export function encodeData(text, v, ecl, mode = 'byte') {
  const cap = dataCodewords(v, ecl) * 8, bits = segment(text, mode, v);
  if (bits.length > cap) return null;
  bits.push(...new Array(Math.min(4, cap - bits.length)).fill(0));
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, x) => (a << 1) | x, 0));
  for (let pad = 0xec; out.length < cap / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

// Split into blocks, add error correction, interleave.
export function codewords(data, v, ecl) {
  const ec = EC_PER_BLOCK[ECL[ecl].i][v], n = BLOCKS[ECL[ecl].i][v];
  const total = totalCodewords(v), short = n - (total % n), shortData = Math.floor(total / n) - ec;
  const blocks = [];
  for (let i = 0, k = 0; i < n; i++) {
    const len = shortData + (i < short ? 0 : 1);
    const d = data.slice(k, k + len); k += len;
    blocks.push({ d, e: rsRemainder(d, ec) });
  }
  const out = [];
  for (let i = 0; i <= shortData; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

// ---- format and version information ----
export function formatBits(ecl, mask) {
  const data = (ECL[ecl].bits << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
export function versionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (v << 12) | rem;
}
export function alignmentPositions(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, size = v * 4 + 17;
  const step = v === 32 ? 26 : Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let p = size - 7; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// Fixed patterns (finders, timing, alignment, format and version information). fixed[y][x] marks them.
function layout(v, ecl, mask) {
  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fixed[y][x] = true; };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  }
  const al = alignmentPositions(v), last = al.length - 1;
  for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const f = formatBits(ecl, mask), bit = (x, i) => ((x >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(f, i));
  set(8, 7, bit(f, 6)); set(8, 8, bit(f, 7)); set(7, 8, bit(f, 8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(f, i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(f, i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(f, i));
  set(8, size - 8, true); // the dark module
  if (v >= 7) {
    const vb = versionBits(v);
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, bit(vb, i)); set(b, a, bit(vb, i)); }
  }
  return { m, fixed, size };
}

function build(v, ecl, words, mask) {
  const { m, fixed, size } = layout(v, ecl, mask);
  // Data in two-column zigzags from the bottom right, skipping the vertical timing column.
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - k : k;
      if (fixed[y][x]) continue;
      const dark = i < words.length * 8 && ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
      i++;
      m[y][x] = dark !== MASKS[mask](x, y);
    }
  }
  return m;
}

export function penalty(m) {
  const size = m.length;
  let score = 0, dark = 0;
  const lines = [];
  for (let y = 0; y < size; y++) { lines.push(m[y]); lines.push(m.map((r) => r[y])); }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else { if (run >= 5) score += 3 + run - 5; run = 1; }
    }
    const s = line.map((d) => (d ? '1' : '0')).join('');
    for (const p of ['10111010000', '00001011101']) for (let at = s.indexOf(p); at !== -1; at = s.indexOf(p, at + 1)) score += 40;
  }
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
    const c = m[y][x];
    if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) score += 3;
  }
  for (const r of m) for (const d of r) if (d) dark++;
  score += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
  return score;
}

export function qrMatrix(text, { ecl = 'M', minVersion = 1, maxVersion = 40, mask = null, mode = 'byte' } = {}) {
  if (!ECL[ecl]) throw new Error('Error correction must be L or M');
  for (let v = minVersion; v <= maxVersion; v++) {
    const data = encodeData(text, v, ecl, mode);
    if (!data) continue;
    const words = codewords(data, v, ecl);
    if (mask != null) return Object.assign(build(v, ecl, words, mask), { version: v, mask, ecl });
    let best = null;
    for (let k = 0; k < 8; k++) {
      const m = build(v, ecl, words, k), p = penalty(m);
      if (!best || p < best.p) best = { m, p, k };
    }
    return Object.assign(best.m, { version: v, mask: best.k, ecl });
  }
  throw new Error('Text is too long for a QR code');
}

export function qrSvgPath(m, border = 4) {
  let d = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + border} ${y + border}h1v1h-1z`; }));
  return d;
}

export function qrSvg(text, opts = {}) {
  const m = qrMatrix(text, opts), n = m.length + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path fill="#000" d="${qrSvgPath(m)}"/></svg>`;
}

// ---- self-test: reads the symbol back the way a scanner would ----
function readBack(m) {
  const size = m.length, v = (size - 17) / 4;
  let f = 0;
  const g = (x, y) => (m[y][x] ? 1 : 0);
  // First copy of the format bits, read independently of how they were written.
  const pos = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  pos.forEach(([x, y], i) => { f |= g(x, y) << i; });
  let f2 = 0;
  for (let i = 0; i < 8; i++) f2 |= g(size - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) f2 |= g(8, size - 15 + i) << i;
  let ecl = null, mask = null;
  for (const e of ['L', 'M']) for (let k = 0; k < 8; k++) if (formatBits(e, k) === f) { ecl = e; mask = k; }
  if (ecl == null || f !== f2) throw new Error('format bits unreadable');
  const { fixed } = layout(v, ecl, mask);
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
      if (!fixed[y][x]) bits.push(g(x, y) ^ (MASKS[mask](x, y) ? 1 : 0));
    }
  }
  // The free modules must match the capacity formula exactly (the last 0-7 are remainder bits).
  if (bits.length !== rawModules(v)) throw new Error(`layout leaves ${bits.length} data modules, expected ${rawModules(v)}`);
  const total = totalCodewords(v), words = [];
  for (let i = 0; i < total; i++) words.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | b, 0));
  const ec = EC_PER_BLOCK[ECL[ecl].i][v], n = BLOCKS[ECL[ecl].i][v], short = n - (total % n), shortData = Math.floor(total / n) - ec;
  const lens = Array.from({ length: n }, (_, i) => shortData + (i < short ? 0 : 1));
  const blocks = lens.map(() => []);
  let k = 0;
  for (let i = 0; i <= shortData; i++) for (let b = 0; b < n; b++) if (i < lens[b]) blocks[b].push(words[k++]);
  for (let i = 0; i < ec; i++) for (let b = 0; b < n; b++) blocks[b].push(words[k++]);
  // Every block, data plus error correction, must be divisible by the generator (all syndromes zero).
  for (const blk of blocks) for (let i = 0; i < ec; i++) {
    let s = 0;
    for (const w of blk) s = mul(s, EXP[i]) ^ w;
    if (s) throw new Error('Reed-Solomon check failed');
  }
  const data = blocks.flatMap((blk, b) => blk.slice(0, lens[b]));
  const db = data.flatMap((w) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (w >>> i) & 1));
  const take = (n) => db.splice(0, n).reduce((a, b) => (a << 1) | b, 0);
  if (take(4) !== 0b0100) throw new Error('not byte mode');
  const len = take(v < 10 ? 8 : 16);
  return { text: new TextDecoder().decode(new Uint8Array(Array.from({ length: len }, () => take(8)))), version: v, ecl, mask };
}

function selfTest() {
  let fails = 0;
  const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`); if (!ok) fails++; };
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  const data = encodeData('HELLO WORLD', 1, 'M', 'alnum');
  const wantData = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  check('HELLO WORLD 1-M data codewords', same(data, wantData), data.join(' '));
  const ec = rsRemainder(wantData, 10), wantEc = [196, 35, 39, 119, 235, 215, 231, 226, 93, 23];
  check('HELLO WORLD 1-M error correction codewords', same(ec, wantEc), ec.join(' '));

  const TABLE = {
    L: ['111011111000100', '111001011110011', '111110110101010', '111100010011101', '110011000101111', '110001100011000', '110110001000001', '110100101110110'],
    M: ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'],
  };
  for (const e of ['L', 'M']) {
    const got = TABLE[e].map((_, k) => formatBits(e, k).toString(2).padStart(15, '0'));
    check(`format information table, level ${e}`, same(got, TABLE[e]), got.join(' '));
  }
  const VERSION = { 7: '000111110010010100', 8: '001000010110111100', 10: '001010010011010011', 20: '010100100110100110' };
  for (const [v, want] of Object.entries(VERSION)) check(`version information, version ${v}`, versionBits(Number(v)).toString(2).padStart(18, '0') === want);
  check('capacity 1-M 16, 5-M 86, 10-M 216, 10-L 274, 40-L 2956', [dataCodewords(1, 'M'), dataCodewords(5, 'M'), dataCodewords(10, 'M'), dataCodewords(10, 'L'), dataCodewords(40, 'L')].join() === '16,86,216,274,2956');
  check('alignment positions v2, v7, v10, v32', JSON.stringify([2, 7, 10, 32].map(alignmentPositions)) === JSON.stringify([[6, 18], [6, 22, 38], [6, 28, 50], [6, 34, 60, 86, 112, 138]]));

  const samples = ['https://example.trycloudflare.com/phone?key=0123456789abcdef01234567&caller=1',
    'https://a-much-longer-tunnel-name-for-testing.trycloudflare.com/phone?key=0123456789abcdef01234567&caller=12&lang=de',
    'Grüße aus Wien – ROLLCALL', 'x'.repeat(200), 'y'.repeat(600)];
  for (const s of samples) for (const e of ['L', 'M']) for (let k = 0; k < 8; k++) {
    try {
      const m = qrMatrix(s, { ecl: e, mask: k });
      const r = readBack(m);
      if (r.text !== s || r.ecl !== e || r.mask !== k) throw new Error(`read back "${r.text.slice(0, 30)}" ${r.ecl} ${r.mask}`);
    } catch (err) { check(`round trip ${e} mask ${k} len ${s.length}`, false, err.message); }
  }
  const m = qrMatrix(samples[0]);
  check(`round trips (${samples.length} texts x 2 levels x 8 masks) read back intact; tunnel link uses version ${m.version}-${m.ecl}, mask ${m.mask}`, fails === 0);
  console.log(fails ? `\n${fails} check(s) failed` : '\nAll QR checks passed');
  return fails;
}

const isMain = typeof process !== 'undefined' && process.argv?.[1] && /qr\.mjs$/i.test(process.argv[1]) && import.meta.url.toLowerCase().endsWith('/qr.mjs');
if (isMain && process.argv.includes('--test')) process.exitCode = selfTest() ? 1 : 0;
