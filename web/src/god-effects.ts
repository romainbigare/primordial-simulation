// The effects of the strokes that outlast the brush: the meteor shower, the storm and the waves (with the floods they
// start). god.ts says where the brush is and when a stroke ends; this holds what the three show, how hard they shake the
// map and flash the view, and the specs the GPU draws (brush-overlay.ts).
import type { Editor, GodPage } from './god-types';
import type { BrushSpecs } from './brush-overlay';
import type { Stroke } from './god-paint';
import { Floods } from './god-floods';
import { Shower, type Meteor } from './meteor';
import { Storm } from './storm';
import { scene } from './scene-clock';

/** What the effects ask of god mode. */
export interface EffectHost {
  page: GodPage;
  editor(): Editor | null;
  radiusM(): number;
  said(why: string): void;
  /** The stroke under way, and the stroke under way or resting (null: none). */
  stroke(): Stroke | null;
  current(): Stroke | null;
  /** The part of the map in view, squares (west, north, east, south; null: not drawn yet). */
  view(): [number, number, number, number] | null;
  /** Nothing is in the air or on its way any more: the stroke that rests may settle. */
  landed(): void;
}

export class Effects {
  readonly shower: Shower;
  readonly storm: Storm;
  readonly floods: Floods;
  /** What the effects show as the last `specs` found it, for the GPU to draw (the brush's fire is added by god.ts). */
  shown: BrushSpecs = { fire: null, storm: null, meteor: null, wave: null };

  constructor(host: EffectHost) {
    const { page } = host, where = () => host.stroke()?.now ?? null;
    this.shower = new Shower({
      where, radiusM: () => host.radiusM(), squareM: () => page.squareM(),
      probe: (at, answer) => host.editor()?.probe(at[0], at[1], answer), view: () => host.view(),
      impact: (m, settle) => this.struck(host, m, settle), waves: (m, travelS) => this.floods.splash(host.current(), m, travelS),
      landed: () => host.landed(), redraw: () => page.redraw(),
    });
    this.storm = new Storm({ where, radiusM: () => host.radiusM(), squareM: () => page.squareM(), view: () => host.view(), redraw: () => page.redraw() });
    this.floods = new Floods({
      page, editor: host.editor, held: st => host.stroke() === st, live: st => host.current() === st,
      radiusM: () => host.radiusM(), said: why => host.said(why),
    });
  }

  /** Body `m` of the shower landed: its crater cut and the ground about it heated, in the stroke under way or resting
   * (wasm/src/edit/make.rs `impact`), the world settling after it where `settle` (the core's `row` 1). */
  private struck(host: EffectHost, m: Meteor, settle: boolean): void {
    const st = host.current();
    if (!st) return;
    st.waiting = true; st.sent++;
    const sq = host.page.squareM();
    host.page.struck([m.at[0] * sq, m.at[1] * sq], m.craterM);
    host.editor()?.brush(st.tool.code, [[m.at[0], m.at[1], m.depthM]], m.craterM, settle ? 1 : -1);
  }

  /** The time the flood's course runs to, scene ms: no further than the next wave to come ashore, one launched or the next that
   * the held stroke `st` launches (null: none). */
  courseStop(st: Stroke | null): number | null {
    const every = st?.tool.run.kind === 'waves' ? st.tool.run.every : Infinity;
    const n = Math.min(this.floods.nextAshore(), st ? scene.of(st.waved + 2 * every) : Infinity);
    return Number.isFinite(n) ? n : null;
  }

  /** The shower and the storm are gone: a new world, or god mode closed. */
  clear(): void { this.shower.clear(); this.storm.clear(); }

  /** How strong the flash of the blasts is now, 0..1 (jolt.ts). */
  flash(): number { const now = performance.now(); return Math.max(this.shower.flash(now), this.storm.flash(now)); }

  /** How far the map stands shaken now by the waves that broke and the meteors that landed, css px east and south. */
  shake(): [number, number] {
    const now = performance.now(), f = this.floods.shakes(scene.ms()), [mx, my] = this.shower.shake(now), [tx, ty] = this.storm.shake(now);
    return [f.waves[0] + mx + f.splashes[0] + tx, f.waves[1] + my + f.splashes[1] + ty];
  }

  /** What the three show at `now`, for a view `viewM` m tall (the waves ask for a redraw while they show). */
  specs(now: number, viewM: number): BrushSpecs {
    const wave = this.floods.spec(scene.ms()), meteor = this.shower.spec(now, viewM);
    return this.shown = { fire: null, storm: this.storm.spec(now), meteor, wave };
  }
}
