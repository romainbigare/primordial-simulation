// A picture of the map for the debug log (debug.ts): the map's last picture, read back from the card, and over it
// every other canvas over the map (the lines and words, the god tools' own canvases) as the page shows them, with a
// ring where the pointer last went down. The panels and buttons (HTML) are not in it.
import type { MapPicture } from './map';

/** The longest side of a picture, px. */
const SHOT_SIDE_PX = 1600;
/** The JPEG quality of a picture (0 to 1). */
const SHOT_QUALITY = 0.85;
/** The ring drawn where the pointer last went down: its radius, css px. */
const SHOT_RING_PX = 14;

/** A picture of the map in `box` as JPEG bytes, a ring at `mark` (css px in `box`; null: none); null where the browser
 * gives none. `picture` reads the map's last picture back; `redraw` asks the map to draw anew at the next animation
 * frame: the other canvases are read in that same frame, after the map drew them (an animation frame's callbacks run
 * in the order asked), while they still hold what they drew (a WebGL canvas is cleared once the browser showed it). */
export async function shotOf(box: HTMLElement, picture: () => Promise<MapPicture | null>, redraw: () => void, mark: [number, number] | null): Promise<Uint8Array | null> {
  const map = await picture();
  redraw();
  const canvas = await new Promise<HTMLCanvasElement>(resolve => requestAnimationFrame(() => resolve(shotLaid(box, map, mark))));
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', SHOT_QUALITY));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** The map's picture `map` and the other canvases in `box` laid on one canvas, and the ring at `mark`. */
function shotLaid(box: HTMLElement, map: MapPicture | null, mark: [number, number] | null): HTMLCanvasElement {
  const at = box.getBoundingClientRect(), w = Math.max(at.width, 1), h = Math.max(at.height, 1);
  const k = Math.min(window.devicePixelRatio || 1, SHOT_SIDE_PX / Math.max(w, h));
  const out = document.createElement('canvas');
  out.width = Math.round(w * k); out.height = Math.round(h * k);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--map-bg').trim() || '#000';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.scale(k, k);
  if (map) {
    const c = document.createElement('canvas');
    c.width = map.w; c.height = map.h;
    c.getContext('2d')!.putImageData(new ImageData(Uint8ClampedArray.from(map.data.subarray(0, map.w * map.h * 4)), map.w, map.h), 0, 0);
    ctx.drawImage(c, ...map.box);
  }
  // (The GPU's canvas of the map, the first in the box (map.ts), is left out: its picture is the one read back.)
  const mapCanvas = box.querySelector('canvas.gpu');
  for (const c of box.querySelectorAll('canvas')) {
    const r = c.getBoundingClientRect();
    if (c === mapCanvas || !c.width || !c.height || !r.width || !r.height || getComputedStyle(c).display === 'none') continue;
    try { ctx.drawImage(c, r.left - at.left, r.top - at.top, r.width, r.height); } catch { /* a canvas the browser will not read: left out */ }
  }
  if (mark) {
    ctx.lineWidth = 3; ctx.strokeStyle = '#ff3b6b';
    ctx.beginPath(); ctx.arc(mark[0], mark[1], SHOT_RING_PX, 0, 2 * Math.PI); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff';
    ctx.beginPath(); ctx.arc(mark[0], mark[1], SHOT_RING_PX + 2.5, 0, 2 * Math.PI); ctx.stroke();
  }
  return out;
}
