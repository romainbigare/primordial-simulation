// What the walk reads of the ground around one square, as plain numbers to post to a worker (path-worker.ts): the walk's tiles of the square and its
// neighbours, the ponds' levels, the flows and floods over the samples those tiles hold, and the trees' cover. `shotWorld` is the `NavWorld` of those
// numbers, so a worker walks the ground the page walks.
import type { NavLie } from '../ground';
import type { CoverField } from '../canopy';
import type { Laws } from '../land-laws';
import { coverOf, type NavWorld } from './walk-nav-world';

/** The ground's setup: the numbers of `NavWorld` that are not read per point. */
interface ShotSetup { squares: [number, number]; cellM: number; texelM: number; across: number; sampleM: number; stepMost: number; tileSide: number; laws: Laws }
/** The samples (`across` a row) of a window of the terrain: its west column and north row, its width and height, the flow and the flood's depth of each, row by row. */
interface ShotSamples { x0: number; y0: number; w: number; h: number; flow: Float32Array; stands: Float32Array }
/** The ground around a square, for a worker: its setup, the squares (x, y) of its tiles, the ponds' levels, its samples and the cover (null: none). */
export interface GroundShot { setup: ShotSetup; squares: [number, number][]; ponds: Float32Array; samples: ShotSamples; field: CoverField | null }

/** A shot with the tiles it names, in the order of its `squares` (the tiles are posted once, not with the shot: path-client.ts). */
export interface ShotTiles { shot: GroundShot; tiles: NavLie[] }

/** The squares about a square whose tiles a way within it may read (it, and one square all round, where the map holds them). */
const SHOT_REACH = 1;

/** The ground around square (`sx`, `sy`) of `world`, or null while a tile of it is not read yet (each is asked for). */
export function groundShot(world: NavWorld, sx: number, sy: number): ShotTiles | null {
  const [w, h] = world.squares, squares: [number, number][] = [];
  for (let y = Math.max(sy - SHOT_REACH, 0); y <= Math.min(sy + SHOT_REACH, h - 1); y++) for (let x = Math.max(sx - SHOT_REACH, 0); x <= Math.min(sx + SHOT_REACH, w - 1); x++) squares.push([x, y]);
  const tiles = squares.map(([x, y]) => world.tile(x, y));
  if (tiles.some(t => !t)) return null;
  const { cellM, sampleM, across, stepMost } = world, per = cellM / sampleM, rows = Math.floor((world.squares[1] * cellM) / sampleM);
  const x0 = Math.max((sx - SHOT_REACH) * per - stepMost, 0), y0 = Math.max((sy - SHOT_REACH) * per - stepMost, 0);
  const x1 = Math.min((sx + SHOT_REACH + 1) * per + stepMost, across), y1 = Math.min((sy + SHOT_REACH + 1) * per + stepMost, rows);
  const samples: ShotSamples = { x0, y0, w: x1 - x0, h: y1 - y0, flow: new Float32Array((x1 - x0) * (y1 - y0)), stands: new Float32Array((x1 - x0) * (y1 - y0)) };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const k = y * across + x, o = (y - y0) * samples.w + (x - x0);
    samples.flow[o] = world.flowAt(k);
    samples.stands[o] = world.floodAt(k);
  }
  const { laws, texelM, tileSide } = world;
  return { shot: { setup: { squares: world.squares, cellM, texelM, across, sampleM, stepMost, tileSide, laws }, squares, ponds: world.pondLevels().slice(), samples, field: world.field() }, tiles: tiles as NavLie[] };
}

/** The tiles `shot` names (by square), as the world a worker walks. */
export function shotWorld(shot: GroundShot, tiles: Map<string, NavLie>): NavWorld {
  const { x0, y0, w, h, flow, stands } = shot.samples, { across } = shot.setup, cover = coverOf(() => shot.field, shot.setup.cellM);
  const inside = (k: number): number => {
    const x = (k % across) - x0, y = Math.floor(k / across) - y0;
    return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1;
  };
  return {
    ...shot.setup,
    tile: (x, y) => tiles.get(`${x}:${y}`) ?? null,
    pondLevels: () => shot.ponds,
    flowAt: k => { const o = inside(k); return o < 0 ? 0 : flow[o]; },
    floodAt: k => { const o = inside(k); return o < 0 ? 0 : stands[o]; },
    field: () => shot.field,
    canopy: cover.canopy,
    undergrowth: cover.undergrowth,
    stamp: () => 0,
    edits: () => 0,
  };
}
