// What a blow of Stomp or Flick (blow.ts) asks of the walk and of the bodies, joined to the page's own: the census says who stands in a
// shape, takes the named members as dead and makes the others run (walk-source.ts); the source of the slain keeps the bodies the blow lays
// (source-slain.ts). A body is laid for each member named, standing for its group, so the core's record bears it out.
import type { BlowBody, BlowPorts, MarkAsk, Shape, TreeStand } from './blow-types';
import type { Body } from './body-types';
import { scene } from './scene-clock';
import type { SlainSource } from './source-slain';
import type { WalkSource } from './walk-source';

/** A thrown body appears this long before it leaves, s (the layer's way to have it stand where it was); a tree carries the colour of its leaves. */
const FLIGHT_LEAD_S = 0.8;

/** The ports over `walk` and `slain`; `trees` says which trees stand in a shape (trees-query.ts); `name` names the mark of a blow (blow-book.ts). Each tree thrown is a body of the stroke, kept with no record to bear it out. */
export function blowPorts(walk: WalkSource, slain: SlainSource, trees: (shape: Shape) => Promise<TreeStand[]>, warm: () => void, name: (stroke: number, mark: MarkAsk, contactS: number) => void): BlowPorts {
  const bodyOf = (b: BlowBody): Body => {
    const f = b.flight, launched = f ? scene.of(1000 * f.t0) : scene.ms();
    return {
      id: 0, x: b.x, y: b.y, ent: b.ent, len: b.len, angle: b.angle, cause: b.cause, born: launched - (f ? FLIGHT_LEAD_S : 0) * 1000, worldS: walk.last?.worldS ?? 0,
      stroke: b.stroke, seed: (b.seed & 0xffff) / 0x10000, drift: null, frozen: null, flight: f && { ...f, t0: launched }, look: b.look, leaf: b.leaf, sinks: b.sinks,
    };
  };
  return {
    reach: (shape, tS) => walk.reach(shape, tS),
    trees,
    warm,
    name,
    flee: (at, radiusM, tS, spared) => walk.flee(at, radiusM, tS, spared),
    slay: (victims, tS, stroke) => walk.slay(victims, tS, stroke),
    lay: bodies => {
      slain.lay(bodies.filter(b => b.look === 'animal').map(b => ({ body: bodyOf(b), cell: b.cell, group: b.group, root: b.root })));
      slain.place(bodies.filter(b => b.look === 'tree').map(bodyOf));
    },
  };
}
