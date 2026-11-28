// Small pictures of the world drawn from its own data: a layer as a map of one pixel a square in the layer's ramp (the
// tiles of the Layers panel), and the world as a lit ball (the card of the World panel).
import { World, plane } from './data';
import { CLASSES, GROUND_LAYERS, LAND, RGB, rampAt, rampFor, rgb, wetOf } from './earth';

/** The levels a byte of a layer takes, each with its own colour in a ramp. */
const LEVELS = 256;
/** The sea in the pictures of a layer, as a share of the sea's colour on the map: dim, so the land's values stand out. */
const SEA_DIM = 0.35;
/** The ball's size, px, and where its light comes from (a share of its width from the left and from the top). */
const BALL_PX = 192, LIGHT_AT: [number, number] = [0.35, 0.3];
/** The ball's dark side: the share of black at its far edge. */
const BALL_SHADE = 0.55;

/** The colour of each byte of layer `name`, from its ramp. */
export function rampTable(name: string): RGB[] {
  const ramp = rampFor(name);
  return Array.from({ length: LEVELS }, (_, b) => rampAt(ramp, b / (LEVELS - 1)));
}

/** The colour of each byte of the elevation `z` over the dry squares: its lowest to its highest over the ramp `LAND`;
 * `sea` marks the squares of the sea. */
function landTable(z: Uint8Array, sea: Uint8Array): RGB[] {
  let low = LEVELS - 1, high = 0;
  z.forEach((b, i) => { if (!sea[i]) { low = Math.min(low, b); high = Math.max(high, b); } });
  return Array.from({ length: LEVELS }, (_, b) => rampAt(LAND, (b - low) / Math.max(high - low, 1)));
}

/** Draw `bytes` (a byte a square) on `cv` (one pixel a square), each in its colour of `table`; the squares of `sea`
 * in the colour `seaRgb`, where `sea` is given. */
function paint(cv: HTMLCanvasElement, bytes: Uint8Array, table: RGB[], sea: Uint8Array | null, seaRgb: RGB): void {
  const ctx = cv.getContext('2d')!, img = ctx.createImageData(cv.width, cv.height), d = img.data;
  for (let i = 0; i < bytes.length; i++) {
    const c = sea && sea[i] ? seaRgb : table[bytes[i]];
    d[4 * i] = c[0]; d[4 * i + 1] = c[1]; d[4 * i + 2] = c[2]; d[4 * i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Layer `name` of frame `frame` of `world` on `cv` (the world's size), in its ramp `table` (`rampTable`); a layer of the
 * ground's is drawn on dry ground alone, as the map draws it, over the squares of the sea `sea`. */
export function layerPicture(cv: HTMLCanvasElement, world: World, frame: number, name: string, table: RGB[], sea: Uint8Array): void {
  paint(cv, plane(world, frame, name), table, GROUND_LAYERS.has(name) ? sea : null, rgb(CLASSES[0][1]).map(v => v * SEA_DIM) as RGB);
}

/** The first frame of `world` as a ball on `cv`: its sea and its land coloured by height, lit from one side. */
export function worldPicture(cv: HTMLCanvasElement, world: World): void {
  const { w, h } = world.meta, flat = document.createElement('canvas');
  flat.width = w; flat.height = h;
  const z = plane(world, 0, 'z'), { sea } = wetOf(world, 0);
  paint(flat, z, landTable(z, sea), sea, rgb(CLASSES[0][1]));
  cv.width = cv.height = BALL_PX;
  const ctx = cv.getContext('2d')!, r = BALL_PX / 2;
  ctx.save();
  ctx.beginPath(); ctx.arc(r, r, r, 0, 2 * Math.PI); ctx.clip();
  ctx.drawImage(flat, 0, 0, BALL_PX, BALL_PX);
  const lit = ctx.createRadialGradient(LIGHT_AT[0] * BALL_PX, LIGHT_AT[1] * BALL_PX, 0, r, r, r * 1.15);
  lit.addColorStop(0, 'rgba(0,0,0,0)'); lit.addColorStop(1, `rgba(0,0,0,${BALL_SHADE})`);
  ctx.fillStyle = lit; ctx.fillRect(0, 0, BALL_PX, BALL_PX);
  ctx.restore();
}
