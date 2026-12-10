// The paints of a stroke of god mode (god.ts): where along its path a tool paints, what a paint lays (god-paint.ts), the
// trail of a planting till the core settled it, and the page's frames a held stroke ticks at.
import { along, AT_MOST, heldOf, type Editor, type GodPage } from './god-types';
import { paintOf, type Stroke } from './god-paint';
import { schedule } from './schedule';

/** Of a tool that paints where the brush moves, the least time between two paints of a stroke, ms, and the least move
 * of the brush's centre between them, a share of its radius: cells are edited once a stroke, so a paint where the
 * brush has not moved adds nothing. A paint that follows the brush's path (`HeldRun.follows`) lays its places no
 * farther apart than that share of the radius. */
const PAINT_MS = 90, PAINT_MOVE = 0.25;

/** The trail of the stroke of a tool that trails (`GodTool.trails`): each paint's place (squares) and radius (m), and its
 * ink; drawn till the core settled it. */
export interface Trail { at: [number, number][]; radius: number[]; ink: string }

/** What the paints ask of god mode: the page, the live world's editor, the brush's radius (m), the stroke under way, and
 * the reason a paint gave (`GodTool.reason`; '' for none). */
export interface BrushworkHost {
  page: GodPage;
  editor(): Editor | null;
  radiusM(): number;
  stroke(): Stroke | null;
  said(why: string): void;
}

export class Brushwork {
  /** The trail of the stroke being painted (null: none). */
  trail: Trail | null = null;

  constructor(private host: BrushworkHost) {}

  /** Paint with stroke `st`'s tool where its brush is now (of a tool that follows the path, along it: `along`) by what
   * its kind adds (`paintOf`): at its limit a stroke says so while held, and paints nothing. */
  paint(st: Stroke, last = false): void {
    const h = this.host, t = st.tool, [x, y] = st.now, now = performance.now(), radius = h.radiusM(), squareM = h.page.squareM();
    const { asked, amount } = paintOf(st, radius, now, last);
    // (At its limit a stroke says so while held; let go, it says no more.)
    if (heldOf(t) && amount === 0 && asked !== 0) { st.last = [x, y, now]; st.path = []; h.said(last ? '' : t.reason(AT_MOST)); h.page.redraw(); return; }
    st.added += amount;
    const stamps = heldOf(t)?.follows ? along([[st.last[0], st.last[1]], ...st.path, st.now], (PAINT_MOVE * radius) / squareM, amount) : [[x, y, amount] as [number, number, number]];
    st.last = [x, y, now]; st.path = [];
    if (t.trails) {
      if (h.stroke() === st && st.sent === 0) this.trail = { at: [], radius: [], ink: t.ink };
      this.trail?.at.push([x, y]); this.trail?.radius.push(radius);
    }
    st.waiting = true; st.sent++;
    h.editor()?.brush(t.code, stamps, radius, t.row());
  }

  /** A paint of stroke `st` where its brush is now, if it moved far and long enough since its last and the core
   * answered that one (a fast drag never queues paints faster than the core does them; the next tick paints). */
  moved(st: Stroke): void {
    const [x, y] = st.now, [lx, ly, lt] = st.last, far = Math.hypot(x - lx, y - ly) >= (PAINT_MOVE * this.host.radiusM()) / this.host.page.squareM();
    if (far && !st.waiting && performance.now() - lt >= PAINT_MS) this.paint(st);
  }

  /** Tick stroke `st` with `tick` at each of the page's frames while it is held. */
  frames(st: Stroke, tick: (st: Stroke) => void): void {
    const next = () => { if (this.host.stroke() !== st) return; tick(st); st.frame = schedule.next(next); };
    st.frame = schedule.next(next);
  }
}
