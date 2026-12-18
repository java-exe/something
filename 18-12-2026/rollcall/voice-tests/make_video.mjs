// Builds the demo video from a recording: screen frames + callers' audio + the AIs' voices + captions.
// Usage: node make_video.mjs <rec dir> <out.mp4> <caller:label:wav> ... [--ai=2,3]
//   rec dir has screen/frames.json (+ jpgs) and events.json + ai_*.wav from record_calls.py.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const [rec, out] = args;
const aiCallers = (args.find((a) => a.startsWith('--ai=')) ?? '--ai=').slice(5).split(',').filter(Boolean);
const people = Object.fromEntries(args.slice(2).filter((a) => !a.startsWith('--')).map((a) => { const [c, label, wav] = a.split('|'); return [c, { label, wav }]; }));
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const frames = JSON.parse(readFileSync(join(rec, 'screen', 'frames.json'), 'utf8'));
const events = JSON.parse(readFileSync(join(rec, 'events.json'), 'utf8'));
const t0 = frames[0].at / 1000; // video time 0 = first screen frame
const end = frames.at(-1).at / 1000 - t0;

// 1. Video track from frames with their real durations.
const list = frames.map((f, i) => `file '${join(rec, 'screen', f.file).replace(/\\/g, '/')}'\nduration ${(((frames[i + 1]?.at ?? f.at + 200) - f.at) / 1000).toFixed(3)}`).join('\n');
writeFileSync(join(rec, 'frames.txt'), list + `\nfile '${join(rec, 'screen', frames.at(-1).file).replace(/\\/g, '/')}'\n`);

// 2. Audio: what callers said (their wav at the moment they spoke) and the AIs' voices.
const inputs = [], delays = [];
for (const e of events.filter((e) => e.who === 'caller')) { inputs.push(people[e.caller].wav); delays.push(e.at - t0); }
const audioAi = (args.find((a) => a.startsWith('--voice=')) ?? '--voice=').slice(8).split(',').filter(Boolean);
for (const e of events.filter((e) => e.who === 'track' && audioAi.includes(e.caller) && e.file.includes('_agent-'))) { inputs.push(join(rec, e.file)); delays.push(e.at - t0); }

// Clean up AI captions: drop the caller's own words (LiveKit transcribes both sides), half sentences and idle prompts.
const words = (t) => new Set(t.toLowerCase().replace(/[^a-zäöüß ]/g, ' ').split(/ +/).filter((w) => w.length > 2));
const said = events.filter((e) => e.who === 'caller');
const idle = /still there|lost you|did you catch|heard my|hear me/i;
const keep = events.filter((e, i) => {
  if (e.who !== 'ai') return true;
  if (idle.test(e.text) || e.text.length < 4) return false;
  const n = e.text.split(/\s+/).length;
  if (n <= 2 && said.some((c) => c.caller === e.caller && e.at - c.at > 0 && e.at - c.at < 12)) return false; // fragments of the caller's own words
  if (/^Hi, this is ROLLCALL/.test(e.text) && events.some((o, j) => j < i && o.who === 'ai' && /^Hi, this is ROLLCALL/.test(o.text))) return false; // one greeting is enough
  const w = words(e.text);
  if (said.some((c) => c.caller === e.caller && [...w].filter((x) => words(c.text).has(x)).length >= Math.max(2, w.size * 0.6))) return false;
  return !events.some((o, j) => j > i && o.who === 'ai' && o.caller === e.caller && o.at - e.at < 12 && o.text.length > e.text.length && o.text.replace(/\s+/g, ' ').includes(e.text.replace(/\s+/g, ' ').replace(/[.,]$/, '')));
});

// 3. Captions: who is speaking, in which call.
const caps = [];
for (const e of keep) {
  if (e.who !== 'caller' && e.who !== 'ai') continue;
  if (e.who === 'ai' && !aiCallers.includes(e.caller)) continue;
  const who = people[e.caller]?.label ?? `Caller ${e.caller}`;
  const text = e.who === 'caller' ? `${who}: "${e.text}"` : `ROLLCALL to the ${who.toLowerCase()}: "${e.text.replace(/\s+/g, ' ')}"`;
  const start = e.at - t0 - (e.who === 'ai' ? Math.min(9, e.text.length / 15) : 0); // AI captions arrive when the sentence ends
  caps.push({ start: Math.max(0, start), text });
}
caps.sort((a, b) => a.start - b.start);
const wrap = (t, n = 95) => t.split(' ').reduce((lines, w) => { const l = lines.at(-1); if ((l + ' ' + w).trim().length > n) lines.push(w); else lines[lines.length - 1] = (l + ' ' + w).trim(); return lines; }, ['']).join('\n');
const font = 'C\\:/Windows/Fonts/arial.ttf', bold = 'C\\:/Windows/Fonts/arialbd.ttf';
const filters = [];
caps.forEach((c, i) => {
  const until = Math.min(caps[i + 1]?.start ?? end, c.start + 12);
  const file = join(rec, `cap${i}.txt`); writeFileSync(file, wrap(c.text));
  filters.push(`drawtext=fontfile='${font}':textfile='${file.replace(/\\/g, '/').replace(':', '\\:')}':fontsize=26:fontcolor=white:box=1:boxcolor=black@0.72:boxborderw=14:line_spacing=6:x=(w-text_w)/2:y=h-text_h-40:enable='between(t,${c.start.toFixed(2)},${until.toFixed(2)})'`);
});
const title = join(rec, 'title.txt'); writeFileSync(title, 'ROLLCALL: one AI on many phone calls at once\nThree live Mazed Percept-1 calls, recorded on 18 Dec 2026. Nothing pressed, nothing staged.');
filters.unshift(`drawtext=fontfile='${bold}':textfile='${title.replace(/\\/g, '/').replace(':', '\\:')}':fontsize=34:fontcolor=white:box=1:boxcolor=0x0b6b4f@0.92:boxborderw=22:line_spacing=10:x=(w-text_w)/2:y=(h-text_h)/2:enable='between(t,0,5)'`);

// --cover=x:y:w:h:from:to;... hides areas (for example the join QR codes, which carry the call key).
for (const c of ((args.find((a) => a.startsWith('--cover=')) ?? '--cover=').slice(8).split(';').filter(Boolean))) {
  const [x, y, w, h, from, to] = c.split(':').map(Number);
  filters.unshift(`drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=0xeef1f4@1:t=fill:enable='between(t,${from},${to})'`,
    `drawtext=fontfile='${font}':text='Join codes hidden in this recording':fontsize=20:fontcolor=0x5a6876:x=${x + 20}:y=${y + 30}:enable='between(t,${from},${to})'`);
}
const ff = ['-y', '-f', 'concat', '-safe', '0', '-i', join(rec, 'frames.txt')];
inputs.forEach((f) => ff.push('-i', f));
const mix = inputs.map((_, i) => delays[i] >= 0
  ? `[${i + 1}:a]adelay=${Math.round(delays[i] * 1000)}|${Math.round(delays[i] * 1000)},aresample=48000[a${i}]`
  : `[${i + 1}:a]atrim=start=${(-delays[i]).toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000[a${i}]`);
const graph = [`[0:v]${filters.join(',')},format=yuv420p[v]`, ...mix, `${inputs.map((_, i) => `[a${i}]`).join('')}amix=inputs=${inputs.length}:normalize=0,volume=1.4[a]`].join(';');
writeFileSync(join(rec, 'graph.txt'), graph);
ff.push('-/filter_complex', join(rec, 'graph.txt'), '-map', '[v]', '-map', '[a]', '-r', '25', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-c:a', 'aac', '-b:a', '160k', '-t', end.toFixed(2), out);
execFileSync(ffmpeg, ff, { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`wrote ${out}, ${end.toFixed(1)} s, ${caps.length} captions, ${inputs.length} audio tracks`);
