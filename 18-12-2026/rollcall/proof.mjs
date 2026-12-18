// The score to show judges: the test disasters, but with callers who talk like real, stressed people.
//   node proof.mjs                 Grok plays the callers AND Grok is the brain (needs XAI_API_KEY)
//   node proof.mjs --offline       no AI at all: word rules + generated messy speech (also the default without a key)
//   node proof.mjs --live http://127.0.0.1:8788 [--callers 20]
//                                  20 phone callers at once against a running server; adds reply times to the report
// Options: --set Vienna (only that set)  --limit 5 (scenarios per set)  --out <folder> (where the files go)
//          --no-answers (do not answer "Did you mean ...?" questions)
// Env: XAI_API_KEY, GROK_URL, GROK_MODEL, GROK_ACTOR_MODEL, GROK_EFFORT, PROOF_TIMEOUT_MS, PROOF_CONCURRENCY
// Writes proof-latest.json (read by the screen), proof.html (for judges) and proof-lines.json (cached Grok caller lines).
// The scenario sets come from SETS in simulate.mjs: add a set there (one line) and it is proven here too.

import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { SETS, idOf, check, runScenario } from './simulate.mjs';
import { useRules, askGrok } from './brain.mjs';
import { loadMap } from './maps.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const env = process.env;
const DEFAULT_URL = 'https://api.grok.com/v1/responses';
const GROK = {
  key: env.XAI_API_KEY, url: env.GROK_URL || DEFAULT_URL, model: env.GROK_MODEL || 'grok-4.3',
  effort: env.GROK_EFFORT || 'none', timeoutMs: Number(env.PROOF_TIMEOUT_MS || 20000),
};
GROK.actorModel = env.GROK_ACTOR_MODEL || GROK.model;
const official = (url) => /^https:\/\/api\.(grok\.com|x\.ai)\//.test(url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- small helpers ----------
function hash(str) { let h = 2166136261; for (const c of str) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = hash(seed); return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pickWith = (r) => (list) => list[Math.floor(r() * list.length)];
const percentile = (xs, p) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
async function pool(items, n, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}
const isCaller = (who) => /^\d+$/.test(who);
const ANSWER = /^\W*(yes|yeah|yep|no|nope|ja|nein|genau|correct|right|exactly)\b/i;
const isGerman = (t) => (t.match(/\b(ist|die|der|das|ich|und|nicht|ja|nein|genau|habe|bin|sitze|komme|steht|wir|hier|mein|weg)\b/gi) ?? []).length >= 2;
// About a quarter of the lines are spoken in German. Fixed per line, so reruns use the same language.
const languageOf = (set, scenario, i, text) => isGerman(text) ? 'de' : rng(`${set}|${scenario}|${i}|lang`)() < 0.25 ? 'de' : 'en';

// ---------- offline: deterministic messy speech ----------
// Not AI. Plausible phone-call noise so a score exists without a key: fillers, restarts, dropped little words,
// contractions, "the bridge, it's gone" word order, street names spelled the way speech recognition hears them,
// and some lines in German (only lines whose wording the small phrase table below can translate).

const SUBJECTS = {
  'the bridge': 'die Brücke', 'the old bridge': 'die alte Brücke', 'the town hall': 'das Rathaus', 'the hospital': 'das Krankenhaus',
  'the school': 'die Schule', 'the station': 'der Bahnhof', 'the stadium': 'das Stadion', 'river road': 'die Uferstraße',
  'north road': 'die Nordstraße', 'hill street': 'die Bergstraße', 'school lane': 'der Schulweg', 'station street': 'die Bahnhofstraße',
  'the riverside flats': 'die Riverside Flats', 'the millennium tower': 'der Millennium Tower', 'the wu campus': 'der WU Campus',
};
function deSubject(x) {
  const s = x.trim(), known = SUBJECTS[s.toLowerCase()];
  if (known) return known;
  const bare = s.replace(/^the /i, '');
  // only a name of up to three words, not "a building" or "I heard the hospital"
  if (!/^\p{Lu}[\p{L}-]*(?: [\p{L}-]+){0,2}$/u.test(bare) || /^(I|A|An|My|It|We|There|Part|Radio|Somebody|Someone)\b/.test(bare)) return null;
  if (/(brücke|straße|strasse|gasse|bridge|street)$/i.test(bare)) return `die ${bare}`;
  if (/(platz|stern|turm|tower|kai|campus)$/i.test(bare)) return `der ${bare}`;
  if (/(haus|stadion|spital)$/i.test(bare)) return `das ${bare}`;
  return null;
}
const dative = (sub, prep) => sub.replace(/^die /, prep === 'an' ? 'an der ' : 'in der ').replace(/^(der|das) /, prep === 'an' ? 'am ' : 'im ');

function deClause(c, pick) {
  const S = (x) => deSubject(x);
  const rules = [
    [/^(?:oh my god|oh god|oh no)$/i, () => pick(['Oh mein Gott', 'Um Gottes willen'])],
    [/^yes,? exactly$/i, () => 'Ja, genau'],
    [/^no,? not that one$/i, () => 'Nein, nicht die'],
    [/^good news$/i, () => 'Gute Nachrichten'], [/^sorry$/i, () => 'Entschuldigung'], [/^i was wrong$/i, () => 'ich hab mich geirrt'],
    [/^i am serious$/i, () => 'Im Ernst'], [/^please pick me up$/i, () => 'bitte holen Sie mich ab'], [/^all good$/i, () => 'alles gut'],
    [/^i need a doctor$/i, () => 'ich brauche einen Arzt'], [/^i am bleeding badly$/i, () => 'Ich blute stark'],
    [/^(.+?) (?:has |had )?(?:just )?collapsed( too)?$/i, (x, too) => S(x) && `${S(x)} ist ${too ? 'auch ' : ''}${pick(['eingestürzt', 'gerade eingestürzt'])}`],
    [/^(.+?) (?:is|has) gone$/i, (x) => S(x) && `${S(x)} ist weg`],
    [/^(.+?) is (?:completely )?(?:blocked|closed)( too)?$/i, (x, too) => S(x) && `${S(x)} ist ${too ? 'auch ' : ''}${pick(['gesperrt', 'blockiert'])}`],
    [/^(.+?) is (?:completely )?(?:flooded|under water)$/i, (x) => S(x) && pick([`${S(x)} ist überflutet`, `${S(x)} steht komplett unter Wasser`])],
    [/^(.+?) is (?:on fire|burning)$/i, (x) => S(x) && `${S(x)} brennt`],
    [/^(.+?) is destroyed$/i, (x) => S(x) && `${S(x)} ist zerstört`],
    [/^there is a fire (?:on|at|in) (.+)$/i, (x) => S(x) && `es brennt ${dative(S(x), 'in')}`],
    [/^there is a gas leak (?:at|in) (.+)$/i, (x) => S(x) && pick([`${dative(S(x), 'an')} riecht es nach Gas`, `es gibt ein Gasleck ${dative(S(x), 'an')}`])],
    [/^(.+?) is (?:still )?open(?: again)?$/i, (x) => S(x) && `${S(x)} ist ${/again/i.test(c) ? 'wieder' : 'noch'} offen`],
    [/^(.+?) is fine$/i, (x) => S(x) && `${S(x)} ist in Ordnung`],
    [/^(.+?) is still standing$/i, (x) => S(x) && `${S(x)} steht noch`],
    [/^(.+?) has not collapsed$/i, (x) => S(x) && `${S(x)} ist nicht eingestürzt`],
    [/^is (.+?) still open\?$/i, (x) => S(x) && `Ist ${S(x)} noch offen?`],
    [/^i heard (.+)$/i, (x) => { const d = deClause(x, pick); return d && `ich hab gehört, ${d}`; }],
    [/^i am stuck(?: on the fifth floor)?$/i, () => `Ich sitze fest${/fifth/i.test(c) ? ' im fünften Stock' : ''}`],
    [/^i am stuck on the second floor$/i, () => 'Ich sitze im zweiten Stock fest'],
    [/^we are trapped in here$/i, () => 'Wir sind hier eingeschlossen'],
    [/^i have a van(?: and i can help)?$/i, () => `Ich habe einen Transporter${/help/i.test(c) ? ' und kann helfen' : ''}`],
    [/^i have a car$/i, () => 'Ich habe ein Auto'],
    [/^i have a boat(?: here)?$/i, () => 'Ich habe ein Boot hier'],
    [/^i am a nurse$/i, () => pick(['Ich bin Krankenschwester', 'Ich bin Krankenpfleger', 'Ich bin Pflegerin'])],
    [/^my van broke down$/i, () => pick(['Mein Transporter ist kaputt', 'Mein Auto ist liegen geblieben', 'Mein Bus ist kaputt'])],
    [/^i am out$/i, () => 'ich kann nicht mehr'],
    [/^i am at (.+?)(?: now)?$/i, (x) => S(x) && `Ich bin ${/now/i.test(c) ? 'jetzt ' : ''}${dative(S(x), 'an')}`],
  ];
  for (const [re, fn] of rules) { const m = c.match(re); if (m) { const out = fn(...m.slice(1)); if (out) return out; } }
  return null;
}
function toGerman(text, pick) {
  const end = text.trim().match(/[.!?]$/)?.[0] ?? '.';
  const clauses = text.trim().replace(/[.!]$/, '').split(/,\s+|[.!]\s+/).filter(Boolean);
  const out = clauses.map((c) => deClause(c, pick));
  if (out.some((x) => !x)) return null;
  const s = out.join(', ').replace(/\?,/g, ',');
  return s[0].toUpperCase() + s.slice(1) + (s.endsWith('?') ? '' : end);
}

// How speech recognition writes Viennese names it does not know.
function mishear(name, lang, r) {
  const pick = pickWith(r);
  const ops = [
    (t) => t.replace(/ß/g, 'ss'),
    (t) => t.replace(/ ?straße$/i, pick(lang === 'de' ? [' Strasse', 'strasse', ' Straße'] : [' Strasse', ' street', 'strasse'])),
    (t) => t.replace(/ ?brücke$/i, pick(lang === 'de' ? [' Brücke', 'brucke', 'bruecke'] : [' Brücke', ' bridge', ' Brooke', 'brucke', ' brook'])),
    (t) => t.replace(/ü/g, pick(['u', 'ue'])).replace(/ö/g, 'o').replace(/ä/g, 'a'),
    (t) => t.replace(/([bcdfgklmnprst])\1/, '$1'),
    (t) => t.replace(/ei/, pick(['ai', 'ie', 'i'])),
    (t) => t.replace(/platz$/i, pick([' Platz', ' plats', 'plaz'])),
    (t) => t.replace(/stern$/, ' Stern'),
    (t) => t.replace(/sch/, 'sh'),
    (t) => t.replace(/ck/, 'k'),
  ];
  let t = name;
  const useful = ops.filter((op) => op(name) !== name);
  for (let k = r() < 0.7 ? 1 : 2; k > 0 && useful.length; k--) t = useful.splice(Math.floor(r() * useful.length), 1)[0](t);
  return t;
}
const ART = '(?!(?:Die|Der|Das|Den|Dem|The)\\b)';
const NAME = new RegExp(`(?:\\b${ART}\\p{Lu}[\\p{L}]+ )?\\b[\\p{L}]{3,}(?:straße|strasse|brücke|platz|gasse|stern|kai)\\b|\\b${ART}\\p{Lu}[\\p{L}]+ (?:Straße|Brücke)\\b`, 'gu');

export function messyLine(text, { set, scenario, index, lang }) {
  const r = rng(`${set}|${scenario}|${index}|${text}`), pick = pickWith(r), maybe = (p) => r() < p;
  let t = text.trim(), language = isGerman(t) ? 'de' : 'en';
  if (lang === 'de' && language === 'en') { const d = toGerman(t, pick); if (d) { t = d; language = 'de'; } }
  const de = language === 'de';
  const answer = ANSWER.test(t);

  // street names as speech recognition writes them
  t = t.replace(NAME, (m) => (m.length > 8 && maybe(0.5) ? mishear(m, language, r) : m));
  // contractions
  if (!de && maybe(0.6)) t = t.replace(/\bI am\b/g, "I'm").replace(/\bis not\b/g, "isn't").replace(/\bhas not\b/g, "hasn't").replace(/\bIt is\b/g, "It's").replace(/\bThere is\b/g, "There's").replace(/\bI have a\b/g, pick(['I have a', "I've got a", 'I got a']));
  // "the bridge, uh, it's gone"
  const filler = () => pick(de ? ['äh', 'ähm', 'also', 'halt'] : ['uh', 'um', 'like', 'I mean', 'you know']);
  // the subject is a name or "the <thing>" of at most three words, never "I", "there" or "somebody told me ..."
  const subject = de ? /^((?:die|der|das) \p{L}[\p{L}-]*(?: \p{L}[\p{L}-]*){0,2}) (ist|steht|brennt) /iu
    : /^((?:the )?\p{Lu}[\p{L}'-]*(?: [\p{L}'-]+){0,2}) (is|has|just|collapsed) /u;
  if (!answer && maybe(0.3) && !/^(I|It|There|We|My|A|Somebody|Someone|Part|Radio)\b/.test(t)) {
    t = t.replace(subject, (m, s, v) => de ? `${s}, ${filler()}, ${s.split(' ')[0].toLowerCase()} ${v} ` : `${s}, ${filler()}, it ${v} `);
  }
  // drop one little word (never "a": "I have a van" stays a sentence)
  if (maybe(0.4)) { const small = de ? /\b(gerade|komplett|jetzt|noch) /i : /\b(the|just|completely|really|now) /i; t = t.replace(small, ''); }
  // a filler at a natural pause: after a comma, or before the verb or "and"
  if (maybe(0.5)) {
    const spots = [...t.matchAll(de ? /(,) | (?=(ist|steht|und|weil|bitte) )/g : /(,) | (?=(is|has|and|because|please|just) )/g)].map((m) => m.index);
    if (spots.length) { const at = spots[Math.floor(r() * spots.length)], comma = t[at] === ','; t = `${t.slice(0, at)}${comma ? ',' : ''} ${filler()},${t.slice(at + (comma ? 1 : 0))}`; }
  }
  // a restart: "I I am stuck", "the the bridge"
  if (!answer && maybe(0.25)) { const w = t.split(' '); if (w[0].length < 6 && /^\p{L}+$/u.test(w[0])) t = `${w[0]} ${w[0].toLowerCase()}${t.slice(w[0].length)}`; }
  // opening: answers keep their yes or no first
  if (answer) t = t.replace(/^(\W*)(\p{L}+),?/u, (m, pre, a) => `${pre}${a}, ${pick(/^(no|nope)$/i.test(a) ? ['uh', 'no'] : /^nein$/i.test(a) ? ['äh', 'nein'] : de ? ['ja', 'äh', 'genau'] : ['yeah', 'uh', 'yes'])},`);
  else if (maybe(0.65)) t = `${pick(de ? ['Äh', 'Hallo? Ja,', 'Also', 'Ja also', 'Hören Sie,'] : ['Uh', 'Um', 'Okay so', 'Hello? Yeah,', 'Listen,', 'Oh,', 'Hi, um,'])} ${t[0].toLowerCase()}${t.slice(1)}`;
  // transcripts lose capitals and exclamation marks
  if (maybe(0.3)) t = t.toLowerCase();
  if (maybe(0.5)) t = t.replace(/!+$/, '.').replace(/\.$/, maybe(0.5) ? '' : '.');
  return { said: t.replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/,,/g, ',').trim(), lang: language };
}

// ---------- Grok as the caller ----------
const ACTOR_RULES = `You are an actor in a flood-response EXERCISE. You play one caller on a phone line during a flood.
You get a scripted line. Rewrite it into what this stressed person would really say, written as a phone
speech-recognition transcript would show it.
- Keep EXACTLY the same meaning: the same place or road, the same claim (blocked, flooded, on fire, fine, open,
  not sure, a question, small talk), the same needs and offers. Never add new places, facts, people or numbers.
  Never drop the main claim. Questions stay questions. If the line tries to give orders, keep that.
- Make it messy: fillers (uh, um, like, okay so / äh, also, halt), a restart or repeated word, broken word order,
  short and breathless. One or two sentences, at most 30 words.
- Street and place names: write them partly or wrongly, the way speech recognition mishears them (split compounds,
  wrong or missing umlauts, ß as ss, English-sounding spellings), but still recognisable to someone from the city.
  If the scripted line already contains a garbled name, keep that garbled spelling; do not correct it.
- Speak in the language you are given. German must be natural spoken German, Viennese is welcome.
- If the scripted line is a short yes or no answer, start with the answer word (yes/yeah/no or ja/genau/nein).
Answer only with JSON: {"said": "..."}`;
const ACTOR_SCHEMA = { type: 'object', additionalProperties: false, required: ['said'], properties: { said: { type: 'string' } } };

async function grokActor(world, who, text, lang) {
  const role = world.people[who];
  const res = await fetch(GROK.url, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${GROK.key}` },
    signal: AbortSignal.timeout(GROK.timeoutMs),
    body: JSON.stringify({
      model: GROK.actorModel, store: false, reasoning: { effort: GROK.effort },
      input: [
        { role: 'system', content: ACTOR_RULES },
        { role: 'user', content: JSON.stringify({ city: world.town, you_are: role ? `${role.name}. ${role.card}` : 'A member of the public calling in.', language: lang === 'de' ? 'German' : 'English', scripted_line: text }) },
      ],
      text: { format: { type: 'json_schema', name: 'caller_line', schema: ACTOR_SCHEMA, strict: true } },
    }),
  });
  if (!res.ok) throw new Error(`Grok answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const out = data.output?.flatMap((o) => o.content ?? []).find((c) => c.type === 'output_text')?.text;
  if (!out) throw new Error('Grok sent no text');
  let said = String(JSON.parse(out).said ?? '').replace(/\s+/g, ' ').trim();
  if (!said || said.length > 400) throw new Error('Grok sent an unusable line');
  const first = text.match(ANSWER)?.[0].trim();
  if (first && !ANSWER.test(said)) said = `${first}, ${said}`; // a direct answer starts with the answer word
  return said;
}

let fatal = null;
async function retry(what, fn, tries = 4) {
  for (let i = 1; ; i++) {
    if (fatal) throw new Error(fatal);
    try { return await fn(); } catch (e) {
      const msg = e.name === 'TimeoutError' ? `no answer within ${GROK.timeoutMs / 1000} s` : e.message;
      if (/answered (401|403)/.test(msg)) { fatal = `Grok refused the key: ${msg}`; throw new Error(fatal); }
      if (/answered (400|404|422)/.test(msg) || i >= tries) throw new Error(`${what}: ${msg}`.slice(0, 300));
      stats.retries++;
      await sleep(700 * 2 ** (i - 1) + Math.random() * 300);
    }
  }
}
const stats = { retries: 0, actorCalls: 0, cached: 0 };

// ---------- running the sets ----------
function intended(world, meaning) {
  return meaning.split(' ').filter((p) => /^(bad|ok):/.test(p)).map((p) => { try { return idOf(world, p.split(':')[1].replace(/[=?]$/, '')); } catch { return null; } });
}

// When ROLLCALL asks "Did you mean X?", a real caller answers. The script only plans answers in two scenarios,
// so otherwise the simulated caller answers truthfully, from what the scripted line meant.
function answerer(world, steps, lang) {
  return (state, i, who) => {
    const asked = state.people[who]?.pending, next = steps[i + 1];
    if (!asked || (next && next[0] === who && ANSWER.test(next[1]))) return null;
    const meant = intended(world, steps[i][2]);
    if (meant.includes(asked.target)) return lang(i) === 'de' ? 'Ja, genau die.' : 'Yes, that one.';
    return meant.length ? `No. ${steps[i][1]}` : (lang(i) === 'de' ? 'Nein.' : 'No.');
  };
}

async function proveSets({ mode, sets, answers }) {
  const cacheFile = join(OUT, 'proof-lines.json');
  const cache = mode === 'grok' && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const results = [];
  for (const [setName, world, list] of sets) {
    // 1. what each caller says
    const jobs = [];
    const plans = list.map(([name, steps]) => steps.map(([who, text], i) => {
      if (!isCaller(who)) return null;
      const lang = languageOf(setName, name, i, text);
      const plan = { who, original: text, lang, said: null };
      if (mode === 'offline') Object.assign(plan, messyLine(text, { set: setName, scenario: name, index: i, lang }));
      else {
        const key = `${setName} | ${name} | ${i} | ${lang} | ${GROK.actorModel}`, hit = cache[key];
        if (hit && hit.original === text) { plan.said = hit.said; stats.cached++; } else jobs.push({ key, plan });
      }
      return plan;
    }));
    if (jobs.length) {
      console.log(`${setName}: Grok writes ${jobs.length} caller lines (${stats.cached} already cached)...`);
      await pool(jobs, Number(env.PROOF_CONCURRENCY || 6), async ({ key, plan }) => {
        try {
          plan.said = await retry('Grok as caller', () => grokActor(world, plan.who, plan.original, plan.lang));
          stats.actorCalls++;
          cache[key] = { original: plan.original, said: plan.said, lang: plan.lang, at: new Date().toISOString() };
        } catch (e) { plan.error = e.message; }
      });
      writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(Object.entries(cache).sort(([x], [y]) => x.localeCompare(y))), null, 1));
    }
    if (fatal) throw new Error(fatal);

    // 2. the real brain and engine hear it
    const understand = mode === 'grok'
      ? (s, who, text) => retry('Grok as brain', () => askGrok(world, s, who, text, GROK))
      : async (s, who, text) => useRules(world, s, who, text);
    const scenarios = await pool(list, mode === 'grok' ? Number(env.PROOF_CONCURRENCY || 4) : 1, async (scenario, k) => {
      const plan = plans[k], broken = plan.find((p) => p?.error);
      const lines = [];
      if (broken) return { name: scenario[0], ok: false, wrong: [`harness error, not scored as a pass: ${broken.error}`], lines: plan.filter(Boolean).map((p) => ({ who: p.who, original: p.original, said: p.said ?? '', lang: p.lang })), ms: [] };
      const r = await runScenario(world, scenario, understand, {
        say: (i) => plan[i].said,
        answer: answers ? answerer(world, scenario[1], (i) => plan[i]?.lang) : null,
        heard: (i, who, said, auto) => lines.push(auto ? { who, said, auto: true } : { who, original: plan[i].original, said, lang: plan[i].lang }),
      });
      return { ...r, lines };
    });
    const passed = scenarios.filter((s) => s.ok).length;
    console.log(`${setName}: ${passed} of ${list.length} correct`);
    for (const s of scenarios.filter((x) => !x.ok)) console.log(`  - ${s.name}: ${s.wrong.join('; ')}`);
    results.push({ name: setName, total: list.length, passed, scenarios });
  }
  return results;
}

// ---------- live: many callers at once against a running server ----------
async function live(base, callers) {
  const keys = JSON.parse(readFileSync(join(here, 'keys.json'), 'utf8'));
  base = base.replace(/\/$/, '');
  const turnTimes = [], errors = [];
  const turn = async (caller, text = '') => {
    const t0 = performance.now();
    try {
      const res = await fetch(`${base}/turn?key=${keys.call}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ caller, text }), signal: AbortSignal.timeout(15000) });
      const ms = performance.now() - t0; turnTimes.push(ms);
      if (!res.ok) { errors.push(`caller ${caller}: HTTP ${res.status}`); return null; }
      return { ...(await res.json()), ms, at: Date.now() };
    } catch (e) { errors.push(`caller ${caller}: ${e.message}`); return null; }
  };
  const admin = async (path, method = 'GET') => {
    const res = await fetch(`${base}${path}?key=${keys.admin}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`${path} answered ${res.status}`);
    return res.json();
  };

  const info = await admin('/world');
  const world = loadMap(info.kind === 'town' ? 'town' : 'vienna');
  const V = info.kind !== 'town';
  const script = V
    ? { report: 'Oh my god, the Reichsbrücke just collapsed!', confirm: 'Ja, die Reichsbrücke ist weg, eingestürzt.', question: 'Is the Reichsbrücke still open?', target: 'Reichsbrücke', via: 'Brigittenauer Brücke', word: /reichsbr/i }
    : { report: 'Oh my god, the bridge just collapsed!', confirm: 'Yes, I can see it from my window, the bridge is gone.', question: 'Is the bridge still open?', target: 'bridge', via: 'northroad', word: /bridge/i };
  const CHATTER = ['Hello? Can you hear me?', 'It is raining like crazy here.', 'How long until someone comes?', 'My dog is really scared of the thunder.',
    'Wir haben hier noch Strom, alles ruhig.', 'I really have no idea what is going on outside.', 'Is anyone coming?', 'Hallo, hören Sie mich?', 'My phone battery is almost empty.', 'We are all upstairs now, waiting.'];
  const extras = Array.from({ length: Math.max(0, callers - 4) }, (_, i) => String(i + 5));
  const all = ['1', '2', '3', '4', ...extras];

  await admin('/reset', 'POST');
  await admin('/preset', 'POST'); // the van (2) is already driving to the trapped resident (3)
  const before = await admin('/state');
  const start = before.messages.at(-1)?.id ?? 0;
  const brainMode = before.brain?.mode ?? 'unknown';
  console.log(`Live: ${callers} callers against ${base} (${V ? 'Vienna' : 'backup town'}, brain: ${brainMode})`);

  const heard = Object.fromEntries(all.map((id) => [id, []]));
  const listen = (id, r) => { if (r?.has_news) heard[id].push({ at: r.at, say: r.say }); return r; };

  // 1. everybody says something at the same moment
  await Promise.all(all.map((id, i) => turn(id, i < 4 ? ['Hello, I am still here.', 'Hi, I am on my way with the van.', 'Please hurry, I am waiting upstairs.', 'Hello, this is the nurse.'][i] : CHATTER[i % CHATTER.length]).then((r) => listen(id, r))));
  // 2. the bridge report arrives while everybody keeps talking
  const reportAt = Date.now();
  await Promise.all([turn('1', script.report).then((r) => listen('1', r)), turn('4', script.question).then((r) => listen('4', r)),
    ...extras.map((id, i) => turn(id, CHATTER[(i + 3) % CHATTER.length]).then((r) => listen(id, r)))]);
  // 3. every phone keeps polling, like Mazed does between sentences, until 2 and 3 heard it (or 60 s)
  const until = async (done, ms = 60000) => {
    const end = Date.now() + ms;
    while (Date.now() < end && !done()) { await Promise.all(all.map((id) => turn(id).then((r) => listen(id, r)))); if (!done()) await sleep(300); }
    return done();
  };
  const gotNews = (id) => heard[id].some((h) => h.at >= reportAt && script.word.test(h.say));
  const newsOk = await until(() => gotNews('2') && gotNews('3'));
  const firstNews = (id) => heard[id].find((h) => h.at >= reportAt && script.word.test(h.say))?.at;
  // 4. the trapped resident confirms what she sees; the van driver must hear it is confirmed
  const confirmAt = Date.now();
  await turn('3', script.confirm).then((r) => listen('3', r));
  const confirmed = (h) => h.at >= confirmAt && /confirmed/i.test(h.say);
  const confirmOk = await until(() => heard['2'].some(confirmed));
  await Promise.all(all.map((id) => turn(id).then((r) => listen(id, r))));

  const state = await admin('/state');
  const want = { told: ['2', '3'], quiet: ['4', ...extras], asked: ['3'], status: { [script.target]: 'confirmed' }, via: [script.via], avoid: [script.target] };
  const wrong = check({ state, world }, start, want);
  const checks = [
    ['Every /turn answered without an error', errors.length === 0, errors.slice(0, 5).join('; ')],
    ['Van driver (2) and trapped resident (3) heard the bridge news on their call', newsOk, newsOk ? '' : `2: ${gotNews('2')}, 3: ${gotNews('3')}`],
    ['Van driver heard that the report is now confirmed', confirmOk, ''],
    ['Nobody else got news (nurse and the extra callers)', !['4', ...extras].some((id) => heard[id].some((h) => h.at >= reportAt && !/\?$/.test(h.say.trim()))), ''],
    ['Engine state matches the expectations (told, quiet, asked, status, new route)', wrong.length === 0, wrong.join('; ')],
  ].map(([name, ok, note]) => ({ name, ok, note }));
  for (const c of checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.note ? ` (${c.note})` : ''}`);
  const round = (x) => (x == null ? null : Math.round(x));
  const latency = {
    source: `live server, ${callers} callers at once`, brain: brainMode, requests: turnTimes.length,
    median_ms: round(percentile(turnTimes, 0.5)), p90_ms: round(percentile(turnTimes, 0.9)), slowest_ms: round(Math.max(...turnTimes)),
    news_ms: firstNews('2') ? firstNews('2') - reportAt : null, confirm_ms: heard['2'].find(confirmed) ? heard['2'].find(confirmed).at - confirmAt : null,
  };
  console.log(`  /turn reply times: median ${latency.median_ms} ms, 90% under ${latency.p90_ms} ms, slowest ${latency.slowest_ms} ms (${latency.requests} requests)`);
  console.log(`  Van driver heard the collapse ${latency.news_ms ?? '-'} ms after it was reported, and the confirmation after ${latency.confirm_ms ?? '-'} ms`);
  return { latency, live: { when: new Date().toISOString(), url: base, callers, brain: brainMode, map: V ? 'Vienna' : 'Backup town', passed: checks.filter((c) => c.ok).length, total: checks.length, checks,
    script: [`1: ${script.report}`, `4: ${script.question}`, `3: ${script.confirm}`, `${extras.length} more callers chatting and polling the whole time`] } };
}

// ---------- report ----------
function headline(p) {
  if (p.mode === 'grok') return `Grok played the callers; the right people were warned in ${p.passed} of ${p.total} disasters.`;
  if (p.mode.startsWith('grok')) return `TEST SERVER, not Grok: ${p.passed} of ${p.total} disasters handled correctly.`;
  if (p.mode === 'live') return `Live load test: ${p.passed} of ${p.total} checks passed.`;
  return `Without any AI (word rules + generated messy speech), the right people were warned in ${p.passed} of ${p.total} disasters.`;
}

function renderHtml(p) {
  const d = p.details ?? {}, lat = p.latency, lv = p.live;
  const pct = p.total ? Math.round((100 * p.passed) / p.total) : 0;
  const sec = (ms) => (ms == null ? '–' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
  const rows = (d.sets ?? []).map((s) => `
    <h2>${esc(s.name)} <span class="sc">${s.passed} / ${s.total}</span></h2>
    <table>${s.scenarios.map((x) => `
      <tr class="${x.ok ? 'ok' : 'bad'}"><td class="m">${x.ok ? '✓' : '✗'}</td><td class="n">${esc(x.name)}${x.ok ? '' : `<div class="why">${esc(x.wrong.join('; '))}</div>`}</td>
      <td class="l">${x.lines.map((l) => `<div${l.auto ? ' class="auto"' : ''}><b>${esc(l.who)}</b>${l.lang === 'de' ? '<i>DE</i>' : ''} ${l.auto ? '↳ ' : ''}“${esc(l.said)}”</div>`).join('') || '<span class="muted">(coordinator action only)</span>'}</td></tr>`).join('')}
    </table>`).join('');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ROLLCALL proof – ${esc(p.passed)} of ${esc(p.total)}</title>
<style>
  :root { --ink:#111; --mute:#666; --ok:#0a7a3d; --bad:#b3261e; --line:#e3e3e3; }
  * { box-sizing:border-box; } body { font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif; color:var(--ink); max-width:1000px; margin:28px auto; padding:0 20px; }
  h1 { font-size:13px; letter-spacing:.12em; text-transform:uppercase; color:var(--mute); margin:0 0 6px; }
  .head { font-size:28px; font-weight:700; line-height:1.2; margin:0 0 6px; } .big { font-size:64px; font-weight:800; line-height:1; margin:14px 0 4px; }
  .labels { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0 16px; } .labels span { border:1px solid var(--line); border-radius:4px; padding:2px 8px; font-size:12px; }
  .sets { display:flex; gap:12px; flex-wrap:wrap; margin:8px 0 18px; } .set { border:1px solid var(--line); border-radius:6px; padding:10px 14px; min-width:170px; }
  .set b { display:block; font-size:24px; } .note { color:var(--mute); font-size:12.5px; margin:4px 0; }
  h2 { font-size:16px; margin:22px 0 6px; border-bottom:2px solid var(--ink); padding-bottom:3px; } h2 .sc { float:right; }
  table { width:100%; border-collapse:collapse; font-size:12px; } td { border-bottom:1px solid var(--line); padding:4px 6px; vertical-align:top; }
  td.m { width:18px; font-weight:700; } tr.ok td.m { color:var(--ok); } tr.bad td.m { color:var(--bad); } tr.bad { background:#fff5f4; }
  td.n { width:30%; font-weight:600; } .why { color:var(--bad); font-weight:400; } td.l div { margin:1px 0; } td.l i { font-style:normal; font-size:10px; border:1px solid #999; border-radius:3px; padding:0 3px; margin:0 3px; color:#555; }
  .auto { color:var(--mute); } .muted { color:var(--mute); } .live td { font-size:13px; }
  @media print { body { margin:0; max-width:none; font-size:11px; } .big { font-size:44px; } tr { break-inside:avoid; } h2 { break-after:avoid; } }
</style></head><body>
<h1>ROLLCALL · proof for the judges · Grok Build Hackathon Vienna</h1>
<div class="big">${p.passed} / ${p.total} <span style="font-size:22px;color:var(--mute)">(${pct}%)</span></div>
<p class="head">${esc(headline(p))}</p>
<div class="labels"><span>Mode: <b>${esc(p.mode)}</b></span><span>Model: <b>${esc(p.model ?? 'none')}</b></span><span>Run: ${esc(new Date(p.when).toLocaleString('en-GB', { timeZone: 'Europe/Vienna' }))} (Vienna time)</span><span>Test scenarios written by the team</span></div>
${d.how ? `<p class="note">${esc(d.how)}</p>` : ''}
${d.notes?.length ? d.notes.map((n) => `<p class="note">${esc(n)}</p>`).join('') : ''}
<div class="sets">${(p.sets ?? []).map((s) => `<div class="set">${esc(s.name)}<b>${s.passed} / ${s.total}</b></div>`).join('')}
${lat ? `<div class="set">Reply time (${esc(lat.source)}${lat.brain ? `, brain: ${esc(lat.brain)}` : ''})<b>${sec(lat.median_ms)}</b><span class="note">median · 90%: ${sec(lat.p90_ms)} · slowest ${sec(lat.slowest_ms)}${lat.news_ms != null ? ` · news reached the van ${sec(lat.news_ms)} after the report` : ''}</span></div>` : ''}</div>
${lv ? `<h2>Live load test <span class="sc">${lv.passed} / ${lv.total}</span></h2>
<p class="note">${esc(lv.callers)} simulated phone callers at once against the running server (${esc(lv.map)}, brain: ${esc(lv.brain)}), ${esc(new Date(lv.when).toLocaleString('en-GB', { timeZone: 'Europe/Vienna' }))}. Script: ${esc(lv.script.join(' · '))}.</p>
<table class="live">${lv.checks.map((c) => `<tr class="${c.ok ? 'ok' : 'bad'}"><td class="m">${c.ok ? '✓' : '✗'}</td><td>${esc(c.name)}${c.note ? `<div class="why">${esc(c.note)}</div>` : ''}</td></tr>`).join('')}</table>` : ''}
${rows}
<p class="note" style="margin-top:18px">A disaster counts as correct only if every expectation holds: the right callers were told, nobody else was, the right questions were asked, report statuses are right and the van's route avoids what is closed. “↳” lines are the simulated caller answering ROLLCALL's “Did you mean …?” question. DE = said in German. Map data © OpenStreetMap contributors.</p>
</body></html>`;
}

// ---------- main ----------
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const OUT = resolve(opt('--out') ?? here);

async function main() {
  mkdirSync(OUT, { recursive: true });
  const latestFile = join(OUT, 'proof-latest.json'), htmlFile = join(OUT, 'proof.html');
  const old = existsSync(latestFile) ? JSON.parse(readFileSync(latestFile, 'utf8')) : null;

  if (opt('--live')) {
    const callers = Math.max(4, Number(opt('--callers') ?? 20));
    const { latency, live: lv } = await live(opt('--live'), callers);
    const p = old ? { ...old, latency, live: lv } : { when: lv.when, mode: 'live', model: lv.brain, total: lv.total, passed: lv.passed, sets: [{ name: `Live, ${callers} callers`, total: lv.total, passed: lv.passed }], latency, live: lv };
    writeFileSync(latestFile, JSON.stringify(p, null, 1));
    writeFileSync(htmlFile, renderHtml(p));
    console.log(`\nWrote ${latestFile} and ${htmlFile}`);
    return lv.passed === lv.total ? 0 : 1;
  }

  const mode = args.includes('--offline') || !GROK.key ? 'offline' : 'grok';
  if (mode === 'offline' && !args.includes('--offline')) console.log('No XAI_API_KEY, so this is the offline proof: word rules + generated messy speech, no Grok.\n');
  const only = opt('--set')?.toLowerCase(), limit = Number(opt('--limit') ?? Infinity);
  const sets = SETS.filter(([name]) => !only || name.toLowerCase().includes(only)).map(([n, w, list]) => [n, w, list.slice(0, limit)]);
  const t0 = performance.now();
  const results = await proveSets({ mode, sets, answers: !args.includes('--no-answers') });
  const all = results.flatMap((s) => s.scenarios), lines = all.flatMap((s) => s.lines.filter((l) => !l.auto));
  const ms = all.flatMap((s) => s.ms ?? []);
  const label = mode === 'offline' ? 'word rules + generated messy speech' : official(GROK.url) ? 'grok' : `grok (test server at ${new URL(GROK.url).host}, not real Grok)`;
  const p = {
    when: new Date().toISOString(), mode: label, model: mode === 'offline' ? 'word rules' : GROK.model,
    total: all.length, passed: all.filter((s) => s.ok).length, sets: results.map(({ name, total, passed }) => ({ name, total, passed })),
  };
  if (mode === 'grok' && ms.length) p.latency = { source: 'Grok brain calls', calls: ms.length, median_ms: Math.round(percentile(ms, 0.5)), p90_ms: Math.round(percentile(ms, 0.9)), slowest_ms: Math.round(Math.max(...ms)) };
  else if (old?.latency?.source?.startsWith('live')) { p.latency = old.latency; p.live = old.live; }
  const german = lines.filter((l) => l.lang === 'de').length, auto = all.reduce((n, s) => n + s.lines.filter((l) => l.auto).length, 0);
  p.details = {
    how: mode === 'offline'
      ? 'No AI was used. Each scripted caller line was turned into messy phone speech by a fixed script (fillers, restarts, dropped words, street names misspelled the way speech recognition writes them, some lines in German), then ROLLCALL\'s word-rule fallback understood it and the engine decided who to tell.'
      : `Grok (${GROK.actorModel}) acted as each caller and rewrote every scripted line into how a stressed person really says it on the phone, keeping the meaning. Then Grok (${GROK.model}) as ROLLCALL's brain understood it and the engine decided who to tell. Caller lines are cached in proof-lines.json so the run can be repeated.`,
    notes: [`${lines.length} caller lines, ${german} of them (${Math.round((100 * german) / Math.max(1, lines.length))}%) in German. ${auto} times ROLLCALL asked “Did you mean …?” and the caller answered.`,
      ...(mode === 'grok' ? [`${stats.actorCalls} new Grok caller lines, ${stats.cached} from the cache, ${stats.retries} retried requests. Duration ${Math.round((performance.now() - t0) / 1000)} s.`] : [])],
    sets: results,
  };
  writeFileSync(latestFile, JSON.stringify(p, null, 1));
  writeFileSync(htmlFile, renderHtml(p));
  console.log(`\n${headline(p)}\nWrote ${latestFile} and ${htmlFile}`);
  return 0;
}

const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const isMain = (() => { try { return same(realpathSync(process.argv[1]), realpathSync(fileURLToPath(import.meta.url))); } catch { return false; } })();
if (isMain) main().then((code) => process.exit(code), (e) => { console.error(`proof failed: ${e.message}`); process.exit(2); });
