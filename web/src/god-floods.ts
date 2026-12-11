// The waves of god mode over the sea and the floods they start (god.ts): the waves of a tool that comes in waves (Tsunami),
// the rings of waves a meteor raises where it strikes liquid, the core's answers about how far they run, and the flood
// course that begins where each comes ashore (flood-course.ts).
import type { Meteor } from './meteor';
import type { Editor, GodPage } from './god-types';
import { TOO_FAR } from './god-types';
import type { Stroke } from './god-paint';
import { WaveRun, type RunUp, type WaveSpec } from './god-wave';
import { SURGE_PACE } from './flood-course';
import { scene } from './scene-clock';

/** A body of the shower that strikes liquid raises this many rings of waves, this many ms apart, running out to this
 * many radii of its crater, each of a radius this share of that reach (god-wave.ts `Wave.radiusM`). The flood they bring
 * stands as high as the core says (`Editor.splashHeight`), at the centre of the first ring, less toward its edge, and
 * none over the liquid. A body some hundred m across raises waves tens of m high near it (Ward and Asphaug 2000). */
const SPLASH_RINGS = 3, SPLASH_RING_MS = 450, SPLASH_RADII = 6, SPLASH_WAVE_SHARE = 0.2;

/** What the floods ask of god mode: the live world's editor, whether a stroke is the one under way (`held`) or that or the
 * one resting (`live`), the brush's radius (m), and the reason the tool says it could not (`GodTool.reason`). */
export interface FloodHost {
  page: GodPage;
  editor(): Editor | null;
  held(st: Stroke): boolean;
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

  constructor(private host: FloodHost) {}

  /** A wave of stroke `st` launched from the sea toward the coast nearest where its brush is now, as the core's run-up
   * names it (`Editor.runUp`), at `now` (ms of the page's real clock, the stroke's; the wave runs on the scene clock from there); where the sea lies beyond the wave's reach, none, and the tool says so. */
  launch(st: Stroke, now: number): void {
    const t = st.tool, h = this.host, launched = scene.of(now);
    if (t.run.kind !== 'waves') return;
    const every = t.run.every, height = t.run.amount();
    h.editor()?.runUp(st.now[0], st.now[1], h.radiusM(), height, t.code, run => {
      if (!h.held(st)) return;
      h.said(run ? '' : t.reason(TOO_FAR));
      if (run) {
        this.waves ??= new WaveRun(every / 1000);
        // (The surge is painted where the wave comes ashore; the wave runs up as far as the core says it will.)
        // (The flood begins where the wave comes ashore: the course of the surge the run-up was asked of.)
        const at: [number, number] = [...st.now], radiusM = h.radiusM();
        this.waves.launch(launched, { kind: 'front', radiusM, run }, height, h.page.squareM(), s => this.flood(st, { at, radiusM, amountM: height, tool: t.code }, s.ms));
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
    this.splashes ??= new WaveRun(travelS);
    // (The rings share one answer of the core: it is asked once, by the first.)
    const answers: ((r: RunUp | null) => void)[] = [];
    let given: RunUp | null | undefined;
    const runUp = (answer: (r: RunUp | null) => void): void => {
      if (given !== undefined) { answer(given); return; }
      answers.push(answer);
      if (answers.length === 1 && surge !== undefined) h.editor()?.runUp(m.at[0], m.at[1], reach, height, surge, r => { given = r; answers.forEach(f => f(r)); });
    };
    for (let k = 0; k < SPLASH_RINGS; k++) {
      const ring = { kind: 'ring' as const, at: m.at, reachM: reach, radiusM: SPLASH_WAVE_SHARE * reach, landAt: (p: [number, number]) => h.page.landAt(p) };
      this.splashes.launch(now + k * SPLASH_RING_MS, ring, height, h.page.squareM(), k === 0 && st && surge !== undefined ? s => this.flood(st, { at: s.at, radiusM: s.radiusM, amountM: s.heightM, tool: surge }, s.ms) : undefined, runUp);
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
  comingAshore(): boolean { return this.asking > 0 || (this.waves?.comingAshore() ?? false) || (this.splashes?.comingAshore() ?? false); }

  /** When the next wave to come ashore does, ms (Infinity: none is to come). */
  nextAshore(): number { return Math.min(this.waves?.nextAshore() ?? Infinity, this.splashes?.nextAshore() ?? Infinity); }

  /** The waves under way at `now` (ms) for the GPU to draw (null: none). */
  spec(now: number): WaveSpec | null {
    const waves = [this.waves, this.splashes].flatMap(w => w?.spec(now, this.host.page.squareM())?.waves ?? []);
    return waves.length ? { waves } : null;
  }

  /** How far the map stands shaken now by the waves of the tool and by the shower's, css px east and south. */
  shakes(now: number): { waves: [number, number]; splashes: [number, number] } {
    return { waves: this.waves?.shake(now) ?? [0, 0], splashes: this.splashes?.shake(now) ?? [0, 0] };
  }
}
