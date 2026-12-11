// The bodies of the takers that edits killed (handover 11.3: `slain` of the core's answers): a layer of the live layer (live-pass.ts)
// that draws a carcass where each lay, in the animal's own sprite lying dead (lib/body_marks.wgsl, web/textures/bake/animals.cjs).
// The core says how many members of a slot died and how (`Slain`); body-slain.ts makes whole bodies of them, each where a member
// of the slot stood, and this layer draws them at every frame, never faded between two pictures of the world, hidden by the
// trees in front as the animals are, and lets each go by its own decay, by the world's clock.
import { DAY_S, between } from './between';
import type { Creatures } from './creatures';
import { ANIMALS_NEAR_VIEWS, SINGLE_FROM_PX } from './creatures';
import { ANIMAL_CELLS } from './animal-cells';
import { animalsWanted } from './detail';
import { Draw, Pass, Uniforms, notMade } from './gpu';
import type { Fire } from './fire';
import type { Slain } from './god-types';
import type { LiveFrame, LiveLayer } from './live-pass';
import { SITES_SIDE } from './herds';
import { BIND, BODIES_IN_VIEW, SHADOW_REACH } from './layout';
import { slainBodies } from './body-slain';
import { Body, BODY_KIND } from './body-types';
import type { Impact } from './body-slain';

/** The bodies kept at most (the oldest go first), and drawn in one view at most (`BODIES_IN_VIEW`; the nearest to the
 * view's middle): a view of a stroke over a herd shows a few score. */
export const BODIES_KEPT = 256;
/** A body is whole for this many days of the world's time and goes in this many (from its death): a large mammal's carcass in the
 * open lies whole for about a week and is gone, bones apart, in three to five weeks, taken by scavengers, insects and weather (from
 * memory: Carter, Yellowlees and Tibbett 2007; Hewadikaram and Goff 1991; not checked here). It sinks flat, dries dark and fades over
 * the time between (lib/body_marks.wgsl `FLAT_LEFT`, `GONE_BY`). */
const WHOLE_DAYS = 6, GONE_DAYS = 28;
/** Once the world has stepped this long (s) since a body died, the water has drained or is draining: it stays where it drifted to. */
const STRAND_AFTER_S = DAY_S;
/** How many times a second the layer is drawn anew while something in it moves (a floating body, glowing embers, a body that waits for
 * its fire's front, a decay that runs with the world's clock). */
const BODY_FPS = 10;
/** A burnt body's embers glow this long after its fire's front reached it, s (about `HOT_COOL_H` of the Fire look, played
 * as its map plays it: burns.ts), and are drawn anew at `BODY_FPS` then. */
const EMBER_S = 40;
/** The squares about the view whose cells' dead are placed (the rest are not in sight and have no ground to stand on yet). */
const MARGIN_SQUARES = 1;

/** The decay of body `b` at world time `worldS`, 0 (whole) to 1 (gone). */
export function decayOf(b: Body, worldS: number): number {
  const days = Math.max(worldS - b.worldS, 0) / DAY_S;
  return Math.min(Math.max((days - WHOLE_DAYS) / (GONE_DAYS - WHOLE_DAYS), 0), 1);
}

/** Where body `b` lies at `now` (performance.now, ms): its place and how it lies, drifted as far as it has gone. */
export function laid(b: Body, now: number): { x: number; y: number; angle: number } {
  const d = b.drift;
  if (!d) return { x: b.x, y: b.y, angle: b.angle };
  const s = Math.min((Math.max(now - b.born, 0) / 1000) / d.seconds, 1), t = b.frozen ?? s, e = t * t * (3 - 2 * t);
  const [dx, dy] = [d.x - b.x, d.y - b.y], bend = Math.sin(Math.PI * e) * d.bend;
  return { x: b.x + dx * e - dy * bend, y: b.y + dy * e + dx * bend, angle: b.angle + d.turn * t * d.seconds };
}

/** A slain record waiting for the frame its edit brings, and the stroke it belongs to. */
interface Waiting { rec: Slain; stroke: number; frames: number }

export class Bodies implements LiveLayer {
  private list: Body[] = [];
  private waiting: Waiting[] = [];
  private impacts: Impact[] = [];
  private placing = false;
  /** The draw `prepare` decided (none: nothing is drawn), and whether something in the layer moves. */
  private drawn: { rect: number[]; binds: Draw['binds'] } | null = null;
  private moves = false;
  /** Bodies drawn in the last view. */
  shown = 0;

  constructor(private creatures: Creatures, private fire: Fire) {}

  /** A body struck the ground of the map at `at` (m from its corner) with a crater `craterM` m in radius: bodies it broke lie past
   * its blanket. */
  struck(at: [number, number], craterM: number): void { this.impacts.push({ x: at[0], y: at[1], r: craterM }); }

  /** The takers `records` died of the edits of stroke `stroke`: their bodies are made once the next frame of takers shows who vanished. */
  slain(records: Slain[], stroke: number): void {
    for (const rec of records) if (rec.members > 0) this.waiting.push({ rec, stroke, frames: this.creatures.frames });
  }

  /** The bodies of stroke `stroke` are let go (it was undone). */
  undo(stroke: number): void {
    this.list = this.list.filter(b => b.stroke !== stroke);
    this.waiting = this.waiting.filter(w => w.stroke !== stroke);
  }

  /** All bodies are let go (a new world). */
  clear(): void { this.list = []; this.waiting = []; this.impacts = []; }

  /** The bodies the layer holds (the picture tool reads them). */
  bodies(): readonly Body[] { return this.list; }

  prepare(f: LiveFrame): void {
    this.drawn = null;
    this.moves = false;
    this.shown = 0;
    const meta = this.creatures.meta(), view = this.creatures.view(f), laws = this.creatures.land?.lawBinds(f.gpu);
    if (!meta || !view || !laws || f.layerView) return;
    // (They fade with the animals' bodies: animal-view.ts.)
    const alpha = this.creatures.look.at(view.moment.ms / 1000).bodies;
    if (alpha <= 0) return;
    const now = performance.now(), worldS = view.moment.worldS;
    this.list = this.list.filter(b => decayOf(b, worldS) < 1);
    // (A floating body whose world stepped on a day since it died stays where it has drifted to.)
    for (const b of this.list) if (b.drift && b.frozen === null && worldS - b.worldS > STRAND_AFTER_S) b.frozen = Math.min(Math.max(now - b.born, 0) / 1000 / b.drift.seconds, 1);
    this.making(f, view, now);
    // The bodies in view that are long enough to show, and the part of the screen they reach.
    const side = f.s * f.d, per = side / meta.cell_m, [left, top] = [f.ox * f.d, f.oy * f.d];
    const centre = [(view.x0 + view.x1) / 2, (view.y0 + view.y1) / 2];
    const [wide, high] = [view.x1 - view.x0, view.y1 - view.y0].map(side => side * ANIMALS_NEAR_VIEWS);
    let near = false;
    const seen = this.list.flatMap(b => {
      const at = laid(b, now), px = [left + at.x * per, top + at.y * per], reach = SHADOW_REACH * b.len * per;
      if (b.len * per >= SINGLE_FROM_PX && px[0] + reach >= view.x0 - wide && px[0] - reach <= view.x1 + wide && px[1] + reach >= view.y0 - high && px[1] - reach <= view.y1 + high) near = true;
      if (b.len * per < SINGLE_FROM_PX || px[0] + reach < view.x0 || px[0] - reach > view.x1 || px[1] + reach < view.y0 || px[1] - reach > view.y1) return [];
      return [{ b, at, px, reach, far: Math.hypot(px[0] - centre[0], px[1] - centre[1]) }];
    });
    if (near) animalsWanted(view.mpp / view.seen);
    this.moves = seen.some(s => now < s.b.born || s.b.cause === 'drowned' || (s.b.cause === 'flame' && now - s.b.born < EMBER_S * 1000)) || (seen.length > 0 && between.running());
    const drawn = seen.filter(s => now >= s.b.born).sort((a, b) => a.far - b.far).slice(0, BODIES_IN_VIEW);
    this.shown = drawn.length;
    if (!drawn.length) return;
    const rect = [Math.min(...drawn.map(s => s.px[0] - s.reach)), Math.min(...drawn.map(s => s.px[1] - s.reach)), Math.max(...drawn.map(s => s.px[0] + s.reach)), Math.max(...drawn.map(s => s.px[1] + s.reach))].map(Math.floor);
    const within = this.creatures.view(f, rect);
    const missing = notMade(f.gpu, ['bodies']);
    f.waiting.push(...missing);
    if (!within || missing.length) return;
    const corner = [0, 1].map(i => within.whole[i] * (meta.cell_m / SITES_SIDE) + within.into[i]);
    const u = new Uniforms(1 + 3 * BODIES_IN_VIEW).vec4(drawn.length);
    for (const { b, at } of drawn) {
      u.vec4(at.x - corner[0], at.y - corner[1], b.len, b.ent).vec4(at.x, at.y, at.angle, BODY_KIND[b.cause]);
      u.vec4(decayOf(b, worldS), (now - b.born) / 1000, b.frozen ?? 0, b.seed);
    }
    this.drawn = { rect: [within.x0, within.y0, within.x1 - within.x0, within.y1 - within.y0], binds: { ...laws, ...f.depth, [BIND.herds]: this.creatures.uniforms(within, 0, alpha).buffer, [BIND.bodies]: u.buffer, [BIND.detailTex]: within.detail, [BIND.detailSampler]: 'tile', [BIND.animalsTex]: within.animals, [BIND.animalCells]: ANIMAL_CELLS } };
  }

  /** Make the bodies of the slain records whose frame of takers came, once (the GPU is asked where the dead stood). */
  private making(f: LiveFrame, view: NonNullable<ReturnType<Creatures['view']>>, now: number): void {
    const ready = this.waiting.filter(w => this.creatures.frames > w.frames);
    if (!ready.length || this.placing) return;
    this.waiting = this.waiting.filter(w => !ready.includes(w));
    this.placing = true;
    const ctx = { creatures: this.creatures, view, impacts: this.impacts, fire: this.fire, now, worldS: view.moment.worldS, sight: sightOf(f) };
    slainBodies(ctx, ready.map(w => ({ rec: w.rec, stroke: w.stroke })))
      .then(made => { this.list.push(...made); this.list.splice(0, this.list.length - BODIES_KEPT); })
      .catch(e => reportError(e))
      .finally(() => { this.placing = false; });
  }

  draw(p: Pass): void {
    if (this.drawn) p.draw('bodies', { rect: this.drawn.rect, binds: this.drawn.binds }, true);
  }

  moving(): number | null { return this.moves ? 1000 / BODY_FPS : null; }
}

/** The squares in sight and about them (`MARGIN_SQUARES`): west, north, east, south. */
function sightOf(f: LiveFrame): [number, number, number, number] {
  const m = MARGIN_SQUARES;
  return [-f.ox / f.s - m, -f.oy / f.s - m, (f.w - f.ox) / f.s + m, (f.h - f.oy) / f.s + m];
}
