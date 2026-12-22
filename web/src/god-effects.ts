// The effects of the strokes that outlast the brush: the meteor shower, the storm and the waves (with the floods they
// start). events.ts says where the brush is and when a stroke ends; this holds the one list of events they write
// (tool-events.ts), moves them on at each frame (`tick`), and reads from it what shakes, flashes and buzzes (jolt.ts) and
// the specs the GPU draws (tool-specs.ts, brush-overlay.ts).
import type { Editor, GodPage } from './god-types';
import type { BrushSpecs } from './brush-overlay';
import type { Stroke } from './god-paint';
import { Floods } from './god-floods';
import { Blow } from './blow';
import type { BlowAsk } from './blow-types';
import { Shower, type Meteor } from './meteor';
import { Storm } from './storm';
import { scene } from './scene-clock';
import { joltOf } from './jolt';
import { specsOf, type BlowAim } from './tool-specs';
import { toolEvents, type ToolEvents } from './tool-events';

/** What the effects ask of the events. */
export interface EffectHost {
  page: GodPage;
  editor(): Editor | null;
  radiusM(): number;
  said(why: string): void;
  /** The stroke whose brush is down (null: none), the stroke of number `id` while its event goes on, and that a paint of
   * a stroke was sent to the core. */
  stroke(): Stroke | null;
  strokeOf(id: number): Stroke | undefined;
  sent(st: Stroke): void;
  /** The part of the map in view, squares (west, north, east, south; null: not drawn yet). */
  view(): [number, number, number, number] | null;
}

export class Effects {
  readonly events: ToolEvents = toolEvents(nowS => scene.of(nowS * 1000) / 1000);
  readonly shower: Shower;
  readonly storm: Storm;
  readonly blow: Blow;
  readonly floods: Floods;
  /** What the effects show as the last `specs` found it, for the GPU to draw (god mode adds the brush's fire). */
  shown: BrushSpecs = { fire: null, storm: null, meteor: null, wave: null, blow: null };
  /** What the events do to the senses as the last `tick` found it, and the time of it (s). */
  jolted: { shakePx: [number, number]; flash: number } = { shakePx: [0, 0], flash: 0 };
  private joltS = 0;

  constructor(host: EffectHost) {
    const { page } = host, where = () => host.stroke()?.now ?? null;
    this.shower = new Shower({
      where, radiusM: () => host.radiusM(), squareM: () => page.squareM(),
      probe: (at, answer) => host.editor()?.probe(at[0], at[1], answer), view: () => host.view(),
      impact: (m, settle) => this.struck(host, m, settle), waves: (m, travelS) => this.floods.splash(host.strokeOf(m.rock.stroke), m, travelS),
    }, this.events);
    this.storm = new Storm({ where, wind: page.wind, radiusM: () => host.radiusM(), squareM: () => page.squareM(), view: () => host.view() }, this.events);
    this.blow = new Blow({ squareM: () => page.squareM(), ports: () => page.blow, strike: (stroke, ask) => this.blown(host, stroke, ask), landAt: at => page.landAt(at) }, this.events);
    this.floods = new Floods({
      page, events: this.events, editor: host.editor, live: st => host.strokeOf(st.id) === st,
      radiusM: () => host.radiusM(), said: why => host.said(why),
    });
  }

  /** Body `m` of the shower landed: its crater cut and the ground about it heated, in its stroke's event
   * (wasm/src/edit/make.rs `impact`), the world settling after it where `settle` (the core's `row` 1). */
  private struck(host: EffectHost, m: Meteor, settle: boolean): void {
    const st = host.strokeOf(m.rock.stroke);
    if (!st) return;
    host.sent(st);
    const sq = host.page.squareM();
    host.page.struck([m.at[0] * sq, m.at[1] * sq], m.craterM);
    host.editor()?.brush(st.tool.code, [[m.at[0], m.at[1], m.depthM]], m.craterM, settle ? 1 : -1);
  }

  /** A blow of Stomp or Flick of stroke `stroke` met the ground: the core lays its mark and kills the takers it names, in
   * its event (the world settling after it as after a brush). */
  private blown(host: EffectHost, stroke: number, ask: BlowAsk): void {
    const st = host.strokeOf(stroke);
    if (!st) return;
    host.sent(st);
    host.editor()?.blow(ask);
  }

  /** The time the flood's course runs to, scene ms: no further than the next wave to come ashore, one launched or the next that
   * the held stroke `st` launches (null: none). */
  courseStop(st: Stroke | null): number | null {
    const every = st?.tool.run.kind === 'waves' ? st.tool.run.every : Infinity;
    const n = Math.min(this.floods.nextAshore(), st ? scene.of(st.waved + 2 * every) : Infinity);
    return Number.isFinite(n) ? n : null;
  }

  /** The effects of stroke `stroke` are gone (it was undone); none given: all of them, and what is in the air or on the
   * way (a new world, or an event cut short). */
  clear(stroke?: number): void {
    this.events.clear(stroke);
    if (stroke === undefined) { this.shower.clear(); this.storm.clear(); this.blow.clear(); this.floods.clear(); }
  }

  /** Whether anything of the effects is still in the air or on the way: a body falling or its waves, a boot, a wave to
   * come ashore. */
  moving(): boolean { return this.shower.inAir() || this.blow.inAir() || this.floods.comingAshore(); }

  /** A moment of the effects at `nowS` (s): the shower and the storm move on, the waves due ashore come ashore, and the
   * senses are told what the events do: the shake and the flash (`jolted`), and the phone buzzes once for each buzz. */
  tick(nowS: number): void {
    this.shower.tick(nowS); this.storm.tick(nowS); this.blow.tick(nowS);
    this.floods.tick(scene.ms());
    const j = joltOf(this.events, nowS, this.joltS);
    this.joltS = nowS;
    this.jolted = j;
    if (j.buzzMs > 0) navigator.vibrate?.(j.buzzMs);
  }

  /** What the effects show at `nowS` (s), for a view `viewM` m tall, with where a blow would strike (`aim`: null for none). */
  specs(nowS: number, viewM: number, squareM: number, aim: BlowAim | null): BrushSpecs {
    return this.shown = specsOf(this.events, nowS, viewM, squareM, aim);
  }

  /** Whether any effect still shows or moves: the map is drawn again at the next frame. */
  alive(nowS: number): boolean {
    let any = false;
    this.events.each(nowS, () => { any = true; });
    return any;
  }
}
