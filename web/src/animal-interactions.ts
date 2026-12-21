// A bounded live overlay of observed animal foot interactions; it never changes the ground or plates.
import { type Draw, type Pass, type Texture, notMade } from './gpu';
import { BIND } from './layout';
import type { LiveFrame, LiveLayer, LiveNeed } from './live-pass';
import { squareOf } from './live-view';
import { WAKE_CAPACITY, WAKE_FAR_M, WAKE_LIFE_S, type AnimalWake } from './animal-wakes';

/** Three vec4s per event, matching interactions.wgsl. */
const EVENT_FLOATS = 12;

export class AnimalInteractions implements LiveLayer {
  readonly depthSource = 'interactions';
  private readonly buffer = new ArrayBuffer(4 * EVENT_FLOATS * WAKE_CAPACITY);
  private readonly data = new Float32Array(this.buffer);
  private readonly drawData: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: {} };
  private readonly need: LiveNeed = { moves: false, nextMs: Infinity, trees: false };
  private shows = false;

  constructor(private readonly events: () => readonly AnimalWake[], private readonly laws: () => Draw['binds'] | null) {}

  frame(f: LiveFrame): LiveNeed {
    this.shows = false;
    this.need.moves = false; this.need.nextMs = Infinity; this.need.trees = false;
    if (f.layerView || !f.lod.bodies || f.lod.mpp > WAKE_FAR_M || !f.seasonBinds) return this.need;
    const list = this.events();
    if (!list.length) return this.need;
    const laws = this.laws(), season = f.seasonBinds();
    if (!laws || !season) return this.need;
    const missing = notMade(f.gpu, ['interactions']);
    if (missing.length) { f.waiting.push(...missing); return this.need; }
    let count = 0;
    const now = f.moment.ms / 1000;
    for (const event of list) {
      const age = now - event.born;
      if (age < 0 || age >= WAKE_LIFE_S || count >= WAKE_CAPACITY) continue;
      const k = count++ * EVENT_FLOATS;
      squareOf(event.x, f.map.cellM, this.data, k);
      squareOf(event.y, f.map.cellM, this.data, k + 1);
      this.data[k + 4] = event.dx; this.data[k + 5] = event.dy; this.data[k + 6] = event.size; this.data[k + 7] = event.kind;
      this.data[k + 8] = age; this.data[k + 9] = event.strength; this.data[k + 10] = event.id; this.data[k + 11] = 0;
    }
    if (!count) return this.need;
    const d = this.drawData;
    d.rect[2] = f.w * f.d; d.rect[3] = f.h * f.d; d.instances = count;
    Object.assign(d.binds, f.binds, laws);
    d.binds[BIND.interactions] = this.buffer;
    d.binds[BIND.interactionSeason] = season[BIND.season];
    d.binds[BIND.seasonTex] = season[BIND.seasonTex];
    d.binds[BIND.plateColourSampler] = 'smooth';
    this.shows = true;
    this.need.moves = true; this.need.trees = true;
    return this.need;
  }

  draw(p: Pass, _f: LiveFrame, trees: Texture): void {
    if (!this.shows) return;
    this.drawData.binds[BIND.treesTex] = trees;
    p.draw('interactions', this.drawData, true);
  }
}
