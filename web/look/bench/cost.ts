// What each program of a picture costs (`bench --cost yes`): the draws it makes, the pixels its quads cover, the pixels of
// the screen it changes (the picture with it against the picture without it) and the ms it adds (the picture's time with
// it less without it, on the machine's software renderer: a relative measure).
import type { Draw, Gpu, Pass } from '../../src/gpu';

/** The pictures timed for each program; their middle one is taken. */
const TIMES = 3;

export interface ProgramCost { program: string; draws: number; quadPx: number; changedPx: number; ms: number }

/** The costs of the programs `paint` draws on `gpu` into `canvas` (its pixels read as `read`). */
export function costOf(gpu: Gpu, paint: () => void, read: () => Uint8ClampedArray): ProgramCost[] {
  const pass = gpu.pass, seen = new Map<string, ProgramCost>();
  let skipped = '', counting = false;
  gpu.pass = ((...args: Parameters<Gpu['pass']>): Pass => {
    const p = pass.apply(gpu, args), draw = p.draw.bind(p);
    p.draw = (name: string, d: Draw, blend) => {
      if (counting) {
        const c = seen.get(name) ?? { program: name, draws: 0, quadPx: 0, changedPx: 0, ms: 0 };
        c.draws++; c.quadPx += d.rect[2] * d.rect[3] * (d.instances ?? 1);
        seen.set(name, c);
      }
      if (name !== skipped) draw(name, d, blend);
    };
    return p;
  }) as Gpu['pass'];
  const timed = (): number => {
    const ms = Array.from({ length: TIMES }, () => { const t0 = performance.now(); paint(); read(); return performance.now() - t0; });
    return ms.sort((a, b) => a - b)[TIMES >> 1];
  };
  counting = true; paint(); counting = false;
  const whole = read(), wholeMs = timed();
  for (const c of seen.values()) {
    if (c.program === 'plate_copy') continue;
    skipped = c.program;
    paint();
    const without = read();
    for (let i = 0; i < whole.length; i += 4) if (whole[i] !== without[i] || whole[i + 1] !== without[i + 1] || whole[i + 2] !== without[i + 2]) c.changedPx++;
    c.ms = wholeMs - timed();
    skipped = '';
  }
  gpu.pass = pass;
  return [...seen.values()].filter(c => c.program !== 'plate_copy');
}
