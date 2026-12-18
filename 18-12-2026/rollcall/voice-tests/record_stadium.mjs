// Records the live screen while the stadium story plays; approves each proposed rescue 4 s after it appears (stands in for the person on stage).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync, statSync, cpSync } from 'node:fs';
import { join } from 'node:path';
const [out] = process.argv.slice(2);
const k = JSON.parse(readFileSync('keys.json', 'utf8')), B = 'http://127.0.0.1:8788';
const post = (p, b) => fetch(`${B}${p}?key=${k.admin}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b ?? {}) }).then((r) => r.json());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rec = spawn(process.execPath, ['voice-tests/record_screen.mjs', `${B}/?key=${k.admin}`, join(out, 'screen'), '118'], { stdio: 'inherit' });
const events = [];
await wait(6000);
const t0 = Date.now(); events.push({ at: t0, what: 'story' });
console.log('story:', JSON.stringify(await post('/story')));
const seen = new Map();
while (Date.now() - t0 < 110000) {
  await wait(700);
  const s = await fetch(`${B}/state?key=${k.admin}`).then((r) => r.json()).catch(() => null);
  for (const t of s?.tasks?.filter((t) => t.status === 'proposed') ?? []) {
    if (!seen.has(t.id)) seen.set(t.id, Date.now());
    if (Date.now() - seen.get(t.id) > 4000) { await post('/approve', { id: t.id }); events.push({ at: Date.now(), what: 'approve', helper: t.helper }); console.log('approved', t.helper, '->', t.person, Math.round((Date.now() - t0) / 1000) + 's'); }
  }
}
await new Promise((r) => rec.on('exit', r));
await wait(Math.max(0, t0 + 158000 - Date.now())); // the story runs 150 s and writes its recordings at the end
const tmp = process.env.TEMP;
const story = readdirSync(tmp).filter((d) => d.startsWith('rollcall-story-')).map((d) => join(tmp, d)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
cpSync(join(story, 'rec'), join(out, 'calls'), { recursive: true });
writeFileSync(join(out, 'events.json'), JSON.stringify(events));
console.log('done; calls from', story);
