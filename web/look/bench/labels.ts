// The labels of a scene's bodies, written under each body's foot on the finished picture (a 2D canvas over the GPU's: the bench's own, not the
// page's), so a sheet of animals says which is which.
import type { Scene } from './scene';

/** The label's size in css px, and how far under the foot it lies, css px. */
const FONT_PX = 12, BELOW_PX = 14;
/** The label's colours: light text on a dark edge, so it reads on any ground. */
const INK = '#ffffff', EDGE = '#000000';

/** Where the camera lies: the scale of the picture (device px a css px), its middle (m from the scene's origin), the metres a css px takes and its side (css px). */
export interface Look { scale: number; centre: [number, number]; mpp: number; px: number }

/** Write the labels of the bodies of `scene` on `g` as they stand at real time `t` s (a body goes `speed` m/s along its heading). */
export function drawLabels(g: CanvasRenderingContext2D, scene: Scene, look: Look, t: number): void {
  g.save();
  g.scale(look.scale, look.scale);
  g.font = `${FONT_PX}px sans-serif`;
  g.textAlign = 'center';
  g.lineWidth = 3;
  g.strokeStyle = EDGE;
  g.fillStyle = INK;
  for (const b of scene.bodies ?? []) {
    if (!b.label) continue;
    const h = ((b.heading ?? 0) * Math.PI) / 180, v = b.speed ?? 0;
    const x = look.px / 2 + (b.at[0] + v * t * Math.cos(h) - look.centre[0]) / look.mpp, y = look.px / 2 + (b.at[1] + v * t * Math.sin(h) - look.centre[1]) / look.mpp + BELOW_PX;
    g.strokeText(b.label, x, y);
    g.fillText(b.label, x, y);
  }
  g.restore();
}
