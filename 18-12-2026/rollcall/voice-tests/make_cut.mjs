// Cuts a recording (record_screen.mjs + record_calls.py) into a short demo in clear chapters.
// Each chapter: a part of the screen recording, one audio source, a banner saying what happens, and a caption.
// Usage: node make_cut.mjs <rec dir> <cut.json> <out.mp4>
//   cut.json: { audio: { name: { file, at } }, covers: [[x,y,w,h,from,to]], chapters: [{ from, to, audio, banner, caption, card }] }
//   Times are seconds of the screen recording; audio "at" is when that file starts on the same clock.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [rec, cutFile, out] = process.argv.slice(2);
const cut = JSON.parse(readFileSync(cutFile, 'utf8'));
const frames = JSON.parse(readFileSync(join(rec, 'screen', 'frames.json'), 'utf8'));
const shot = (f) => join(rec, 'screen', f.file).replace(/\\/g, '/');
writeFileSync(join(rec, 'frames.txt'), frames.map((f, i) => `file '${shot(f)}'\nduration ${(((frames[i + 1]?.at ?? f.at + 200) - f.at) / 1000).toFixed(3)}`).join('\n') + `\nfile '${shot(frames.at(-1))}'\n`);

const font = 'C\\:/Windows/Fonts/arial.ttf', bold = 'C\\:/Windows/Fonts/arialbd.ttf';
const esc = (p) => p.replace(/\\/g, '/').replace(':', '\\:');
let n = 0;
const textFile = (text) => { const f = join(rec, `t${n++}.txt`); writeFileSync(f, text); return esc(f); };
const wrap = (t, width) => t.split(' ').reduce((l, w) => { const last = l.at(-1); if ((last + ' ' + w).trim().length > width) l.push(w); else l[l.length - 1] = (last + ' ' + w).trim(); return l; }, ['']).join('\n');

const names = Object.keys(cut.audio);
const ff = ['-y', '-f', 'concat', '-safe', '0', '-i', join(rec, 'frames.txt')];
for (const k of names) ff.push('-i', cut.audio[k].file);
const g = [];
const covers = (cut.covers ?? []).map(([x, y, w, h, from, to]) =>
  `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=0xeef1f4@1:t=fill:enable='between(t,${from},${to})',` +
  `drawtext=fontfile='${font}':text='Join codes hidden in this recording':fontsize=20:fontcolor=0x5a6876:x=${x + 20}:y=${y + 30}:enable='between(t,${from},${to})'`).join(',');
g.push(`[0:v]fps=25${covers ? ',' + covers : ''},split=${cut.chapters.length}${cut.chapters.map((_, i) => `[s${i}]`).join('')}`);
names.forEach((k, i) => {
  const ms = Math.round(cut.audio[k].at * 1000);
  g.push(`[${i + 1}:a]aresample=48000,aformat=channel_layouts=mono,${ms >= 0 ? `adelay=${ms}` : `atrim=start=${-ms / 1000},asetpts=PTS-STARTPTS`},apad=whole_dur=140,asplit=${cut.chapters.length}${cut.chapters.map((_, j) => `[${k}${j}]`).join('')}`);
});
cut.chapters.forEach((c, i) => {
  const len = c.to - c.from;
  const v = [`[s${i}]trim=start=${c.from}:end=${c.to},setpts=PTS-STARTPTS`];
  if (c.card) {
    v.push(`drawbox=x=0:y=0:w=iw:h=ih:color=0x0b2e24@0.86:t=fill`);
    const [title, ...rest] = c.card.split('\n');
    v.push(`drawtext=fontfile='${bold}':textfile='${textFile(title)}':fontsize=64:fontcolor=white:x=(w-text_w)/2:y=h/2-110`);
    v.push(`drawtext=fontfile='${font}':textfile='${textFile(rest.join('\n'))}':fontsize=32:fontcolor=0xd9efe6:line_spacing=14:x=(w-text_w)/2:y=h/2`);
  }
  if (c.banner) {
    v.push(`drawbox=x=0:y=0:w=iw:h=104:color=0x0b2e24@0.94:t=fill`);
    v.push(`drawtext=fontfile='${bold}':textfile='${textFile(wrap(c.banner, 78))}':fontsize=33:fontcolor=white:line_spacing=10:x=36:y=(104-text_h)/2`);
  }
  if (c.caption) {
    v.push(`drawtext=fontfile='${font}':textfile='${textFile(wrap(c.caption, 82))}':fontsize=29:fontcolor=white:box=1:boxcolor=black@0.78:boxborderw=18:line_spacing=8:x=(w-text_w)/2:y=h-text_h-44`);
  }
  // A soft pointer on the map, where the action is.
  if (c.ring) { const [x, y, label] = c.ring; v.push(`drawbox=x=${x - 70}:y=${y - 70}:w=140:h=140:color=0xffb000@0.95:t=6`); if (label) v.push(`drawtext=fontfile='${bold}':text='${label}':fontsize=26:fontcolor=0x7a4b00:box=1:boxcolor=0xffe3a3@0.95:boxborderw=8:x=${x - 70}:y=${y + 80}`); }
  g.push(v.join(',') + `,format=yuv420p[v${i}]`);
  if (c.audio) g.push(`[${c.audio}${i}]atrim=start=${c.from}:end=${c.to},asetpts=PTS-STARTPTS[a${i}]`);
  else g.push(`anullsrc=r=48000:cl=mono,atrim=0:${len}[a${i}]`);
  names.filter((k) => k !== c.audio).forEach((k) => g.push(`[${k}${i}]anullsink`));
});
g.push(`${cut.chapters.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${cut.chapters.length}:v=1:a=1[v][a]`);
writeFileSync(join(rec, 'cut-graph.txt'), g.join(';\n'));
ff.push('-/filter_complex', join(rec, 'cut-graph.txt'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out);
execFileSync(process.env.FFMPEG || 'ffmpeg', ff, { stdio: ['ignore', 'ignore', 'inherit'] });
console.log(`wrote ${out}: ${cut.chapters.reduce((s, c) => s + c.to - c.from, 0).toFixed(1)} s in ${cut.chapters.length} chapters`);
