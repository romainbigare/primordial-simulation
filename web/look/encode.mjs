// A list of picture files played as an animation (the picture tool's `anim` and `flood`): a gif and a webp, by ffmpeg.
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

/** Make `STEM.gif` and `STEM.webp` of `frames` ({ file, dt }: a PNG and the s it shows for), played in the order given, looped. */
export function encode(frames, stem) {
  const list = `${stem}.txt`;
  writeFileSync(list, frames.map(f => `file '${f.file}'\nduration ${f.dt}`).join('\n') + `\nfile '${frames[frames.length - 1].file}'\n`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', `${stem}.gif`]);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libwebp', '-lossless', '0', '-q:v', '85', '-loop', '0', `${stem}.webp`]);
}
