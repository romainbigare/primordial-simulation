// The waves of god mode over the sea and the floods they start (god.ts): the waves of a tool that comes in waves (Tsunami),
// the rings of waves a meteor raises where it strikes liquid, the core's answers about where they come ashore, and the flood
// course that begins where each comes ashore (flood-course.ts).
import type { Meteor } from './meteor';
import type { Editor, GodPage } from './god-types';
import { TOO_FAR } from './god-types';
import type { Stroke } from './god-paint';
import { RING_SHARE, WaveRun, type RunUp } from './god-wave';
import { SURGE_PACE } from './flood-course';
import { scene } from './scene-clock';
import { seedOf } from './seed';
import { strokeSeed, type ToolEvents } from './tool-events';

/** A body of the shower that strikes liquid raises this many rings of waves, this many ms apart, running out to this
 * many radii of its crater, each of a radius `RING_SHARE` of that reach (god-wave.ts). The flood they bring
 * stands as high as the core says (`Editor.splashHeight`), at the centre of the first ring, less toward its edge, and
 * none over the liquid. A body some hundred m across raises waves tens of m high near it (Ward and Asphaug 2000). */
const SPLASH_RINGS = 3, SPLASH_RING_MS = 450, SPLASH_RADII = 6;

/** What the floods ask of god mode: the live world's editor, whether a stroke is held or waiting to settle (`live`), the brush's radius (m), and the reason the tool says it could not (`GodTool.reason`). */
export interface FloodHost {
  page: GodPage;
  events: ToolEvents;
  editor(): Editor | null;
  live(st: Stroke): boolean;
  radiusM(): number;
  said(why: string): void;
}

export class Floods {
  /** The waves of a tool that comes in waves under way (null: none since god mode opened), and those the shower's
   * bodies raised where they struck liquid (null: none yet). */
  private waves: WaveRun | null = null;
  private splashes: WaveRun | null = null;
  /** The questions about the height of a shower's waves the core has not answered yet. */
  private asking = 0;
  /** Run-up requests still belonging to a live stroke. */
  private runUps = new Set<{ stroke: Stroke }>();

  constructor(private host: FloodHost) {}

  /** Request a wave at the stroke's position at `now` (page ms). It starts no earlier than the reply on
   * the scene clock, so the player sees the whole approach. The tool says when no shore is in reach. */
  launch(st: Stroke, now: number): void {
    const t = st.tool, h = this.host, launched = scene.of(now), editor = h.editor();
    if (t.run.kind !== 'waves' || !editor) return;
    // A resumed stroke has the same id but a new object; outstanding questions belong to it.
    for (const pending of this.runUps) if (pending.stroke.id === st.id) pending.stroke = st;
    const every = t.run.every, height = t.run.amount(), radiusM = h.radiusM();
    const at: [number, number] = [...st.now];
    const tag = { stroke: st.id, seed: seedOf(strokeSeed(st.id), Math.round((now - st.began) / every)) };
    const pending = { stroke: st }, asked = performance.now();
    this.runUps.add(pending);
    editor.runUp(at[0], at[1], radiusM, height, t.code, run => {
      this.runUps.delete(pending);
      const live = pending.stroke, active = h.live(live);
      h.page.waveReply(st.id, performance.now() - asked, !active ? 'cancelled' : run ? 'launched' : 'unreachable');
      if (!active) return;
      h.said(run ? '' : t.reason(TOO_FAR));
      if (run) {
        this.waves ??= new WaveRun(every / 1000, h.events);
        this.waves.launch(tag, Math.max(launched, scene.ms()), { kind: 'front', radiusM, run }, height, h.page.squareM(), s => this.flood(live, { at, radiusM, amountM: height, tool: t.code }, s.ms));
      }
      h.page.redraw();
    });
  }

  /** Body `m` of the shower of stroke `st` struck standing liquid: `SPLASH_RINGS` rings of the Tsunami's waves (god-wave.ts)
   * run out from it, one after another, over `travelS` s to `SPLASH_RADII` of its crater's radius, as high as the core says
   * a crater of its size raises them; the core is asked once for the run-up of the whole shore of the body
   * (`Source::Ring`), and where the first ring comes ashore one surge floods the land about it (`flood`). */
  splash(st: Stroke | null, m: Meteor, travelS: number): void {
    const h = this.host, now = scene.ms(), reach = SPLASH_RADII * m.craterM;
    this.asking++;
    h.editor()?.splashHeight(m.craterM, height => { this.asking--; this.rings(st, m, travelS, now, reach, height); });
  }

  /** The rings of waves of body `m` at `now` (scene ms), `height` m high. */
  private rings(st: Stroke | null, m: Meteor, travelS: number, now: number, reach: number, height: number): void {
    const h = this.host, surge = st?.tool.run.kind === 'shower' ? st.tool.run.surge : undefined;
    this.splashes ??= new WaveRun(travelS, h.events);
    // (The rings share one answer of the core: it is asked once, by the first.)
    const answers: ((r: RunUp | null) => void)[] = [];
    let given: RunUp | null | undefined;
    const runUp = (answer: (r: RunUp | null) => void): void => {
      if (given !== undefined) { answer(given); return; }
      answers.push(answer);
      if (answers.length === 1 && surge !== undefined) h.editor()?.runUp(m.at[0], m.at[1], reach, height, surge, r => { given = r; answers.forEach(f => f(r)); });
    };
    for (let k = 0; k < SPLASH_RINGS; k++) {
      const ring = { kind: 'ring' as const, at: m.at, reachM: reach, radiusM: RING_SHARE * reach, landAt: (p: [number, number]) => h.page.landAt(p) };
      this.splashes.launch({ stroke: st?.id ?? 0, seed: seedOf(m.seed, k) }, now + k * SPLASH_RING_MS, ring, height, h.page.squareM(), k === 0 && st && surge !== undefined ? s => this.flood(st, { at: s.at, radiusM: s.radiusM, amountM: s.heightM, tool: surge }, s.ms) : undefined, runUp);
    }
    h.page.redraw();
  }

  /** A wave of stroke `st` came ashore (of a shower, its body's whole shore within the radius of the strike: the surge
   * of its tool, `ShowerRun.surge`, the core's `Act::Surge` of `Source::Ring`): the core's course of its flood begins (or
   * the wave joins the one under way), over the world as it stands, while the stroke is held or rests; the flood is laid
   * once it has played out (flood-course.ts `finish`); `ms`: when it came ashore. */
  private flood(st: Stroke, f: { at: [number, number]; radiusM: number; amountM: number; tool: number }, ms: number): void {
    if (!this.host.live(st)) return;
    this.host.page.course.start(f, SURGE_PACE, ms);
    this.host.page.redraw();
  }

  /** Whether a wave has yet to come ashore (or yet to be launched). */
  comingAshore(): boolean {
    for (const pending of this.runUps) if (this.host.live(pending.stroke)) return true;
    return this.asking > 0 || (this.waves?.comingAshore() ?? false) || (this.splashes?.comingAshore() ?? false);
  }

  /** When the next wave to come ashore does, ms (Infinity: none is to come). */
  nextAshore(): number { return Math.min(this.waves?.nextAshore() ?? Infinity, this.splashes?.nextAshore() ?? Infinity); }

  /** The waves due ashore at `now` (scene ms) come ashore. */
  tick(now: number): void { this.waves?.live(now); this.splashes?.live(now); }
}
