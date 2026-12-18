// Builds the chapter list for the stadium demo video from a recording made while "Play story" ran.
// <rec>/screen/frames.json (screen), <rec>/calls/events.json (call audio), <rec>/events.json (story start, approvals).
// Usage: node stadium_cut.mjs <rec dir> > cut.json   then   node make_cut.mjs <rec dir> cut.json out.mp4
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const rec = process.argv[2];
const here = new URL('.', import.meta.url).pathname.slice(1);
const frames = JSON.parse(readFileSync(join(rec, 'screen', 'frames.json'), 'utf8'));
const calls = JSON.parse(readFileSync(join(rec, 'calls', 'events.json'), 'utf8'));
const story = JSON.parse(readFileSync(join(rec, 'events.json'), 'utf8'));
// Optional: <rec>/state.json, the server's report log saved after the run, so a chapter shows the screen after a change.
let facts = []; try { facts = JSON.parse(readFileSync(join(rec, 'state.json'), 'utf8')).log; } catch {}
const first = frames[0].at / 1000, end = frames.at(-1).at / 1000 - first;
const rel = (sec) => +(sec - first).toFixed(2);
const said = (c) => rel(calls.find((e) => e.who === 'caller' && e.caller === c).at);
const approve = (h) => { const e = story.find((x) => x.what === 'approve' && x.helper === h); return e ? rel(e.at / 1000) : null; };
const aiText = (c, after, re) => calls.find((e) => e.who === 'ai' && e.caller === c && rel(e.at) > after && re.test(e.text));
const track = (c) => calls.find((e) => e.who === 'track' && e.caller === c && /_agent-/.test(e.file)); // the AI's voice; the percept-1 track is silent

const lines = join(here, 'lines', 'stadium').replace(/\\/g, '/');
const audio = {
  pitch: { file: `${lines}/pitch.wav`, at: said('3') },
  knife: { file: `${lines}/knife.wav`, at: said('5') },
  phone: { file: `${lines}/phone.wav`, at: said('6') },
};
for (const c of ['3', '5', '6']) { const t = track(c); if (t) audio[`ai${c}`] = { file: join(rec, 'calls', t.file).replace(/\\/g, '/'), at: rel(t.at) }; }

// When the call's AI really spoke: silence detection on its voice track. Returns the stretch of speech that contains time t.
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const speechCache = {};
function speech(c, t) {
  const a = audio[`ai${c}`]; if (!a) return null;
  if (!speechCache[c]) {
    const out = spawnSync(FFMPEG, ['-hide_banner', '-i', a.file, '-af', 'silencedetect=n=-40dB:d=0.6', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
    const st = [...out.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1] + a.at), en = [...out.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1] + a.at);
    speechCache[c] = en.map((e, i) => [e, st[i + 1] ?? end]);
  }
  return speechCache[c].find(([x, y]) => x - 0.5 <= t && t <= y + 0.5) ?? null;
}
// The AI's own words on a call, found by its transcript (which arrives near the end of each sentence).
const aiSaid = (c, after, re) => { const e = aiText(c, after, re); return e ? speech(c, rel(e.at)) : null; };

const P = said('3'), K = said('5'), D = said('6'), aP = approve('2'), aS = approve('4');
// The warning the other fan in Sector C hears. Transcripts arrive while the AI speaks, so the first piece marks its start.
const warn = aiText('6', K + 2, /knife|unconfirmed|move away/i);
const W = warn ? rel(warn.at) - 1.5 : K + 9;
const warnRaw = [...calls].reverse().find((e) => e.who === 'ai' && e.caller === '6' && rel(e.at) > W && rel(e.at) < W + 14)?.text ?? '';
// One clean sentence or two: transcripts can hold line breaks and the next question.
const warnText = warnRaw.replace(/\s+/g, ' ').replace(/(safely\.).*$/i, '$1').trim();
const disputedAt = facts.find((l) => /\(disputed\)$/.test(l.text)) ? rel(facts.find((l) => /\(disputed\)$/.test(l.text)).at / 1000) : null;
const clip = (a, b) => [Math.max(0, +a.toFixed(2)), Math.min(end, +b.toFixed(2))];

// Narration (voice-tests/make_narration.py): spoken cards before and after the live part. Each card lasts as long as its voice.
const narr = join(here, 'lines', 'narration').replace(/\\/g, '/');
const wavSeconds = (f) => { try { return (readFileSync(f).length - 44) / 96000; } catch { return 0; } };
const narrated = wavSeconds(`${narr}/n1.wav`) > 0;
const ch = [];
const add = (from, to, x) => { const [f, t] = clip(from, to); if (t - f > 1) ch.push({ from: f, to: t, ...x }); };
if (narrated) {
  let t = 0.5;
  for (const [n, card] of [
    ['n1', 'Seoul, 2022\nEleven calls warned the police about a deadly crowd,\nhours before more than 150 people died.\nThe warnings were there, spread over separate calls.\n(Korea Herald, 2 November 2022)'],
    ['n2', 'ROLLCALL\nOne AI on many phone calls at once.\nIt checks callers against each other and tells only the people affected.\nA person approves every rescue.\nRecorded live: concert night in the Ernst Happel Stadion. An exercise.'],
  ]) { const len = wavSeconds(`${narr}/${n}.wav`); audio[n] = { file: `${narr}/${n}.wav`, at: t }; ch.push({ from: t, to: +(t + len).toFixed(2), audio: n, card, intro: true }); t += len; }
} else add(0.5, 5.5, { card: 'ROLLCALL\nOne AI on many phone calls at once, for large events.\nRecorded live: a concert night in the Ernst Happel Stadion (an exercise).\nThree fans on three separate Mazed Percept-1 calls. Nothing pressed but "Approve".' });
add(P - 0.3, P + 7.6, { audio: 'pitch', banner: 'Call 1 · A fan on the pitch: someone next to them collapsed', caption: 'Fan on the pitch: "Someone right next to me just collapsed! He\'s not moving, I think he\'s unconscious."' });
if (aP) add(aP - 4, aP + 4, { banner: 'ROLLCALL proposes the nearest paramedic. A person on this screen clicks Approve, and the paramedic gets a route (green line).' });
add(K - 0.3, K + 5.3, { audio: 'knife', banner: 'Call 2 · A fan in Sector C reports a knife', caption: 'Fan in Sector C, row 20: "There\'s a guy here in Sector C, row twenty, and he\'s got a knife! People are pushing to get away!"' });
const unconfirmedAt = facts.find((l) => /\(unconfirmed\)$/.test(l.text)) ? rel(facts.find((l) => /\(unconfirmed\)$/.test(l.text)).at / 1000) : null;
// What Mazed Percept-1 said on the calls (its voice), each with what it shows.
const voice = (c, seg, banner, caption, key) => { if (seg) add(seg[0] - 0.2, seg[1] + 0.3, { audio: `ai${c}`, banner, caption, ...(key ? { key } : {}) }); };
voice('3', aiSaid('3', aP ?? P, /paramedic is coming/i), 'Mazed Percept-1, the AI voice on Call 1, tells the fan help is on the way', 'AI to the fan on the pitch: "A paramedic is coming to help you... in about 4 minutes."');
voice('5', aiSaid('5', K, /move away/i), 'The AI answers the fan who reported the knife', 'AI to the fan in Sector C, row 20: "Please move away if you can do so safely. Are you in a safe spot now?"');
voice('3', aiSaid('3', K, /unconfirmed report/i), 'Only the people it concerns are told. Unprompted, the AI on Call 1 tells the fan on the pitch that their paramedic is rerouted:', 'AI to the fan on the pitch: "There is an unconfirmed report of a man with a knife in Sector C... your helper now needs about 5 minutes."', (aiSaid('5', K, /move away/i)?.[0] ?? 0) + 0.1);
add(D - 0.3, D + 7.2, { audio: 'phone', banner: 'Call 3 · Another fan in Sector C disagrees', caption: 'Fan in Sector C, row 35: "Honestly, I don\'t see any knife. I think he was just waving his phone."' });
add(disputedAt ? disputedAt + 1.2 : D + 11, (disputedAt ? disputedAt + 1.2 : D + 11) + 7, { banner: 'The report is now Disputed. Nobody is sent away on one person\'s word: a person on this screen decides. Fans in Sectors A and B were never disturbed.' });
voice('3', aiSaid('3', D, /people disagree/i), 'Fans disagree, so the AI on Call 1 tells the fan on the pitch, unprompted:', 'AI to the fan on the pitch: "People disagree about the report of a man with a knife in Sector C... please avoid Sector C until we know more."');
if (!narrated) add(end - 5, end, { card: 'Many calls. One shared picture.\nEvery claim cross-checked. Only the right people told.\nEvery rescue approved by a person.\nROLLCALL · Grok Build Hackathon Vienna · 18 December 2026' });
ch.sort((a, b) => (b.intro ? 1 : 0) - (a.intro ? 1 : 0) || (a.outro ? 1 : 0) - (b.outro ? 1 : 0) || (a.key ?? a.from) - (b.key ?? b.from));
process.stdout.write(JSON.stringify({ audio, chapters: ch }, null, 1));
