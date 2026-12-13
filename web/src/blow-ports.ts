// What a blow of Stomp or Flick (blow.ts) asks of the walk and of the bodies, joined to the page's own: the census says who stands in a
// shape, takes the named members as dead and makes the others run (walk-source.ts); the source of the slain keeps the bodies the blow lays
// (source-slain.ts). A body is laid for each member named, standing for its group, so the core's record bears it out.
import type { BlowBody, BlowPorts } from './blow-types';
import type { Body } from './body-types';
import { scene } from './scene-clock';
import type { SlainSource } from './source-slain';
import type { WalkSource } from './walk-source';

/** The ports over `walk` and `slain`. Trees (no page source tells where they stand, and none yet draws one flying) are not reached or laid. */
export function blowPorts(walk: WalkSource, slain: SlainSource): BlowPorts {
  const bodyOf = (b: BlowBody): Body => ({
    id: 0, x: b.x, y: b.y, ent: b.ent, len: b.len, angle: b.angle, cause: b.cause === 'crushed' ? 'broken' : b.cause, born: scene.ms(), worldS: walk.last?.worldS ?? 0,
    stroke: b.stroke, seed: (b.seed & 0xffff) / 0x10000, drift: null, frozen: null,
  });
  return {
    reach: (shape, tS) => walk.reach(shape, tS),
    trees: () => [],
    flee: (at, radiusM, tS) => walk.flee(at, radiusM, tS),
    slay: (victims, tS, stroke) => walk.slay(victims, tS, stroke),
    lay: bodies => slain.lay(bodies.filter(b => b.look === 'animal').map(b => ({ body: bodyOf(b), cell: b.cell, group: b.group, root: b.root }))),
  };
}
