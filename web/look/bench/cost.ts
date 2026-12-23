// What each program of a picture costs (`bench --cost yes`): the size of its GLSL, the draws it makes, the pixels its quads cover (of a draw into the
// screen, the pixels its triangles raster, wherever its vertex stage puts them; of a draw into a texture, its rectangle), the pixels of
// the screen it changes (the picture with it against the picture without it) and the ms it adds (the picture's time with
// it less without it, on the machine's software renderer: a relative measure).
import { Draw, Gpu, Pass, programs } from '../../src/gpu';

/** The pictures timed for each program; their middle one is taken. */
const TIMES = 3;

export interface ProgramCost { program: string; glsl: number; draws: number; quadPx: number; changedPx: number; ms: number }

/** A fragment stage that paints a quad's own pixels in a colour no picture holds. */
const AREA_FRAGMENT = '#version 300 es\nprecision highp float;\nlayout(location = 0) out vec4 c;\nvoid main() { c = vec4(1.0, 0.0, 1.0, 1.0); }\n';

/** The costs of the programs `paint` draws on `gpu` into `canvas` (its pixels read as `read`). */
export function costOf(gpu: Gpu, paint: () => void, read: () => Uint8ClampedArray): ProgramCost[] {
  const pass = gpu.pass, seen = new Map<string, ProgramCost>(), quads: { cost: ProgramCost; n: number }[] = [];
  let skipped = '', counting = false, canvasDraws = 0, measured = -1, done = false;
  gpu.pass = ((...args: Parameters<Gpu['pass']>): Pass => {
    const p = pass.apply(gpu, args), draw = p.draw.bind(p), canvas = !args[0];
    p.draw = (name: string, d: Draw, blend) => {
      if (name === skipped || done) return;
      const n = canvas ? canvasDraws++ : -1;
      if (counting) {
        const c = seen.get(name) ?? { program: name, glsl: programs()[name].vertex.length + programs()[name].fragment.length, draws: 0, quadPx: 0, changedPx: 0, ms: 0 };
        c.draws++;
        if (!canvas) c.quadPx += d.rect[2] * d.rect[3];
        else quads.push({ cost: c, n });
        seen.set(name, c);
      }
      if (n >= 0 && n === measured) {
        // (This draw alone painted over the picture so far, and nothing after it.)
        programs()[`${name}#area`] = { ...programs()[name], of: programs()[name].of, fragment: AREA_FRAGMENT };
        draw(`${name}#area`, d, blend);
        done = true;
      } else draw(name, d, blend);
    };
    return p;
  }) as Gpu['pass'];
  const once = () => { canvasDraws = 0; done = false; paint(); };
  const timed = (): number => {
    const ms = Array.from({ length: TIMES }, () => { const t0 = performance.now(); once(); read(); return performance.now() - t0; });
    return ms.sort((a, b) => a - b)[TIMES >> 1];
  };
  counting = true; once(); counting = false;
  for (const q of quads) {
    if (q.cost.program === 'plate_copy') continue;
    measured = q.n;
    once();
    const px = read();
    for (let i = 0; i < px.length; i += 4) if (px[i] === 255 && px[i + 1] === 0 && px[i + 2] === 255) q.cost.quadPx++;
    measured = -1;
  }
  once();
  const whole = read(), wholeMs = timed();
  for (const c of seen.values()) {
    if (c.program === 'plate_copy') continue;
    skipped = c.program;
    once();
    const without = read();
    for (let i = 0; i < whole.length; i += 4) if (whole[i] !== without[i] || whole[i + 1] !== without[i + 1] || whole[i + 2] !== without[i + 2]) c.changedPx++;
    c.ms = wholeMs - timed();
    skipped = '';
  }
  gpu.pass = pass;
  return [...seen.values()].filter(c => c.program !== 'plate_copy');
}
