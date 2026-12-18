// Runs 90 test disasters: 40 in Vienna and 50 in the backup town.
//   node simulate.mjs           decisions only (perfect understanding) and the word-rule fallback
//   node simulate.mjs --grok    also with real Grok, using the key in .env
// proof.mjs imports SETS, check() and runScenario() from here, so a new set added to SETS is tested by both.
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createEngine } from './engine.mjs';
import { applyChanges, useRules, askGrok, interpret } from './brain.mjs';
import { loadMap } from './maps.mjs';
import { scenarios } from './scenarios.mjs';
import { viennaScenarios } from './scenarios-vienna.mjs';
import { festivalScenarios } from './scenarios-festival.mjs';
import { stadiumScenarios } from './scenarios-stadium.mjs';

const file = (n) => new URL(`./${n}`, import.meta.url);
if (existsSync(file('.env'))) process.loadEnvFile(file('.env'));
// [name, map, scenarios]. Add a set here and both simulate.mjs and proof.mjs run it.
export const SETS = [['Vienna', loadMap('vienna'), viennaScenarios], ['Festival', loadMap('vienna', 'festival'), festivalScenarios], ['Stadium', loadMap('vienna', 'stadium'), stadiumScenarios], ['Backup town', loadMap('town'), scenarios]];
export const idOf = (world, name) => { const n = name.replaceAll('_', ' '); if (world.places[n] || world.links[n]) return n; const id = Object.keys(world.links).find((k) => world.links[k].name === n); if (!id) throw new Error(`Test uses unknown street ${n}`); return id; };

export function fromMeaning(world, state, meaning) {
  const out = { person: { location: null, status: null, needs: [], offers: [], unavailable: false }, reports: [], notify: [] };
  for (const part of meaning.split(' ').filter(Boolean)) {
    const [kind, raw] = part.split(':');
    if (kind === 'gone') out.person.unavailable = true;
    else if (kind === 'at') out.person.location = raw;
    else if (kind === 'need') out.person.needs.push(raw);
    else if (kind === 'offer') out.person.offers.push(raw);
    else {
      const target = idOf(world, raw.replace(/[=?]$/, ''));
      const about = raw.endsWith('=') ? state.facts.filter((f) => f.target === target).at(-1)?.id ?? null : null;
      out.reports.push({ target, state: kind, summary: `Problem at ${target}`, about, sure: !raw.endsWith('?') });
    }
  }
  return out;
}

// engine only needs { state, world }, so a state fetched from a running server can be checked too.
export function check(engine, start, want) {
  const s = engine.state, world = engine.world, wrong = [];
  const id = (name) => idOf(world, name);
  const got = (id, kinds) => s.messages.some((m) => m.to === id && m.id > start && kinds.includes(m.kind));
  for (const id of want.told ?? []) if (!got(id, ['news', 'task'])) wrong.push(`${id} was not told`);
  for (const id of want.quiet ?? []) if (got(id, ['news', 'task'])) wrong.push(`${id} was told for no reason`);
  for (const id of want.asked ?? []) if (!got(id, ['question'])) wrong.push(`${id} was not asked`);
  for (const [t, st] of Object.entries(want.status ?? {})) {
    const f = s.facts.filter((x) => x.target === id(t)).at(-1);
    if (f?.status !== st) wrong.push(`${t} is ${f?.status ?? 'unknown'}, not ${st}`);
  }
  const open = s.tasks.filter((t) => ['proposed', 'approved'].includes(t.status));
  const van = s.tasks.filter((t) => t.helper === '2').at(-1);
  for (const l of want.via ?? []) if (!van?.route?.links.includes(id(l))) wrong.push(`van does not use ${l}`);
  for (const l of want.avoid ?? []) if (van?.route?.links.includes(id(l))) wrong.push(`van still uses ${l}`);
  for (const p of want.notAsked ?? []) if (got(p, ['question'])) wrong.push(`${p} was asked although too far away`);
  if (want.blocked && van?.status !== 'blocked') wrong.push('van should have no safe route');
  for (const r of want.rescue ?? []) if (!open.some((t) => `${t.helper}>${t.person}` === r)) wrong.push(`rescue ${r} is missing`);
  if (want.noRescue && open.length) wrong.push('rescue proposed without a helper');
  if (want.noReport && s.facts.length) wrong.push('treated as a report');
  for (const [id, p] of Object.entries(want.place ?? {})) if (s.people[id]?.location !== p) wrong.push(`${id} is not at ${p}`);
  return wrong;
}

// Plays one scenario on a fresh engine. understand(state, who, text, meaning) returns the brain's changes.
// Returns { name, ok, wrong, ms } with ms = time of each understand() call.
// Optional hooks (used by proof.mjs): say(i) replaces what caller step i says; answer(state, i, who) may return
// a follow-up the same caller says next (e.g. "Yes" to "Did you mean ...?"); heard(i, who, text, auto) records lines.
export async function runScenario(world, [name, steps, want, fresh], understand, { say, answer, heard } = {}) {
  const engine = createEngine(world), s = engine.state, ms = [];
  for (const id of Object.keys(world.people)) engine.join(id);
  if (!fresh) engine.presetRescue();
  const start = s.messages.at(-1)?.id ?? 0;
  const hear = async (who, text, meaning) => {
    const t0 = performance.now();
    const changes = await interpret(s, who, text, () => understand(s, who, text, meaning));
    ms.push(performance.now() - t0);
    applyChanges(engine, who, changes);
  };
  try {
    for (const [i, [who, script, meaning]] of steps.entries()) {
      if (who === 'approve') engine.decide(s.tasks.find((t) => t.status === 'proposed')?.id, true);
      else if (who === 'approve-none') continue;
      else if (who === 'confirm' || who === 'false') engine.override(s.facts.filter((f) => f.target === idOf(world, script)).at(-1)?.id, who === 'confirm' ? 'confirmed' : 'false');
      else {
        engine.join(who);
        const text = say ? say(i, who, script) : script;
        heard?.(i, who, text, false);
        await hear(who, text, meaning);
        const more = answer?.(s, i, who);
        if (more) { heard?.(i, who, more, true); await hear(who, more, ''); }
      }
    }
    const wrong = check(engine, start, want);
    return { name, ok: !wrong.length, wrong, ms };
  } catch (e) { return { name, ok: false, wrong: [e.message], ms }; }
}

async function run(label, world, scenarios, understand) {
  let pass = 0, calls = 0, total = 0, slowest = 0;
  const failures = [];
  for (const scenario of scenarios) {
    const r = await runScenario(world, scenario, understand);
    for (const ms of r.ms) { calls++; total += ms; slowest = Math.max(slowest, ms); }
    if (r.ok) pass++; else failures.push(`  - ${r.name}: ${r.wrong.join('; ')}`);
  }
  console.log(`\n${label}: ${pass} of ${scenarios.length} correct${calls && total / calls > 50 ? `, average ${(total / calls / 1000).toFixed(1)} s, slowest ${(slowest / 1000).toFixed(1)} s` : ''}`);
  if (failures.length) console.log(failures.join('\n'));
}

const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const isMain = (() => { try { return Boolean(process.argv[1]) && same(realpathSync(process.argv[1]), realpathSync(fileURLToPath(import.meta.url))); } catch { return false; } })();

if (isMain) {
  const useGrok = process.argv.includes('--grok');
  if (useGrok && !process.env.XAI_API_KEY) { console.log('No XAI_API_KEY in .env, so Grok cannot be tested.'); process.exit(1); }
  const config = { key: process.env.XAI_API_KEY, url: process.env.GROK_URL || 'https://api.grok.com/v1/responses', model: process.env.GROK_MODEL || 'grok-4.3', effort: process.env.GROK_EFFORT || 'none', timeoutMs: 20000 };
  for (const [name, world, list] of SETS) {
    await run(`${name}: decisions, with perfect understanding`, world, list, async (s, who, text, meaning) => fromMeaning(world, s, meaning));
    await run(`${name}: word-rule fallback, no AI`, world, list, async (s, who, text) => useRules(world, s, who, text));
    if (useGrok) await run(`${name}: Grok (${config.model})`, world, list, (s, who, text) => askGrok(world, s, who, text, config));
  }
}
