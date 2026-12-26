// The list of what the eye must see of the god tools' strokes: a rock falling, a blast, a lightning bolt, a storm cell, a
// wave, the heat under a brush, a boot coming down, a gust, a rain of earth. A tool writes events and nothing else; what shakes, flashes and buzzes (jolt.ts) and
// what the effects draw (tool-specs.ts) are read from the list. Times are seconds: the page's real clock, but of a
// wave (`front`) the scene clock's, which the list maps with `sceneOf`.
import { seedOf } from './seed';
import type { Point } from './stroke';

/** What an event is: a body falling (`rock`), a landing's blast (`impact`), a lightning bolt (`bolt`), a storm's cell
 * (`cell`, with the wind east and south in m/s in a and b), a wave front or ring (`front`), the heat a brush holds (`heat`), a boot coming down, pressing and lifting
 * (`boot`), the soil, dust and leaves a fingertip throws along a leg of its way (`gust`), the fingertip heard and felt as it goes (`swish`), the soil a blow throws up and rains down (`clods`). */
export type ToolEventKind = 'impact' | 'bolt' | 'front' | 'cell' | 'heat' | 'rock' | 'boot' | 'gust' | 'swish' | 'clods';

/** An event of stroke `stroke`, at `at` (squares) from `t0S`; it shows `lifeS` s after it began, or, of an event that is
 * held open (`endS` Infinity until `ToolEvents.end`), after it ended. `size`: its radius, m; `seed`: a word its random
 * details are drawn from (seed.ts `unit`); `a`, `b`, `c`: what its kind says (tool-specs.ts; `c` is 0 where a kind says
 * nothing); of a gust `runS`, how long the fingertip took over its leg, s, and `share`, the share of its soil that flies. */
export interface ToolEvent {
  kind: ToolEventKind; stroke: number; at: Point; t0S: number; lifeS: number; size: number; seed: number; a: number; b: number;
  c?: number; runS?: number; share?: number;
  endS?: number;
}

export interface ToolEvents {
  /** Put `e` in the list and give its number; the list keeps `e` itself, so its owner may change its place and its `a`, `b`. */
  add(e: ToolEvent): number;
  /** The held-open event `id` ends at `nowS`: it shows `lifeS` more. */
  end(id: number, nowS: number): void;
  /** Take away the events of stroke `stroke` (none given: all). */
  clear(stroke?: number): void;
  /** Call `f` with each event that shows at `nowS`, oldest first, and drop those that are spent. */
  each(nowS: number, f: (e: ToolEvent) => void): void;
  /** Whether an event of one of `kinds` is in the list that has not begun to show at `nowS`. */
  toCome(nowS: number, kinds: ToolEventKind[]): boolean;
  /** How long event `e` has shown at `nowS`, s, on its own clock. */
  ageS(e: ToolEvent, nowS: number): number;
}

/** When event `e` is spent, s. */
export const stopS = (e: ToolEvent): number => (e.endS ?? e.t0S) + e.lifeS;

/** The list of events. `sceneOf`: the scene clock's time, s, at the real time `nowS`, s; `changed`: told when the list
 * gains or loses events (the map is composed again). */
export function toolEvents(sceneOf: (nowS: number) => number, changed: () => void = () => {}): ToolEvents {
  let list: { id: number; e: ToolEvent }[] = [];
  let issued = 0;
  const clockOf = (e: ToolEvent, nowS: number) => (e.kind === 'front' ? sceneOf(nowS) : nowS);
  return {
    add(e) { list.push({ id: ++issued, e }); changed(); return issued; },
    end(id, nowS) { const x = list.find(v => v.id === id); if (x) x.e.endS = nowS; },
    clear(stroke) { list = stroke === undefined ? [] : list.filter(x => x.e.stroke !== stroke); changed(); },
    toCome: (nowS, kinds) => list.some(x => kinds.includes(x.e.kind) && clockOf(x.e, nowS) < x.e.t0S),
    each(nowS, f) {
      list = list.filter(x => clockOf(x.e, nowS) < stopS(x.e));
      for (const x of list) if (clockOf(x.e, nowS) >= x.e.t0S) f(x.e);
    },
    ageS: (e, nowS) => clockOf(e, nowS) - e.t0S,
  };
}

/** The seed of stroke number `stroke`: the random details of its effects are drawn from it, so the same stroke looks the same each time. */
export const strokeSeed = (stroke: number): number => seedOf(STROKE_SEED, stroke);
/** The word the strokes' seeds are mixed from. */
const STROKE_SEED = 0x6f6d6f64;
