// What a blow of Stomp or Flick (blow.ts) asks of the walk and of the bodies, joined to the page's own: the census says who stands in a
// shape, takes the named members as dead and makes the others run (walk-source.ts); the source of the slain keeps the bodies the blow lays
// (source-slain.ts). A body is laid for each member named, standing for its group, so the core's record bears it out.
import type { BlowBody, BlowPorts, Shape, TreeStand } from './blow-types';
import type { Body } from './body-types';
import { scene } from './scene-clock';
import type { SlainSource } from './source-slain';
import type { WalkSource } from './walk-source';

/** A thrown body appears this long before it leaves, s (the layer's way to have it stand where it was); an animal has no leaves. */
const FLIGHT_LEAD_S = 0.8, NO_LEAF: [number, number, number] = [0, 0, 0];

/** The ports over `walk` and `slain`; `trees` says which trees stand in a shape (trees-query.ts). Trees are not laid here. */
export function blowPorts(walk: WalkSource, slain: SlainSource, trees: (shape: Shape) => TreeStand[]): BlowPorts {
  const bodyOf = (b: BlowBody): Body => {
    const f = b.flight, launched = f ? scene.of(1000 * f.t0) : scene.ms();
    return {
      id: 0, x: b.x, y: b.y, ent: b.ent, len: b.len, angle: b.angle, cause: b.cause, born: launched - (f ? FLIGHT_LEAD_S : 0) * 1000, worldS: walk.last?.worldS ?? 0,
      stroke: b.stroke, seed: (b.seed & 0xffff) / 0x10000, drift: null, frozen: null, flight: f && { ...f, t0: launched }, look: b.look, leaf: NO_LEAF,
    };
  };
  return {
    reach: (shape, tS) => walk.reach(shape, tS),
    trees,
    flee: (at, radiusM, tS) => walk.flee(at, radiusM, tS),
    slay: (victims, tS, stroke) => walk.slay(victims, tS, stroke),
    lay: bodies => slain.lay(bodies.filter(b => b.look === 'animal').map(b => ({ body: bodyOf(b), cell: b.cell, group: b.group, root: b.root }))),
  };
}
