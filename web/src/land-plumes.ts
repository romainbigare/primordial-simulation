// What rivers bring into bodies of liquid, drawn as plumes in the flows the GPU reads (land-flows.ts).
import { unhalf, half } from './canopy';
import { DAY_S } from './between';
import type { SamplesOf } from './land-laws';
import type { Box } from './gpu';

/** A plume (drawing only: the core moves no currents in a body of liquid): what a river brings into standing liquid,
 * kg/s, is in the river's own water at its mouth, its discharge (no less than `MUD_Q_LEAST` m³/s): its load there, g/m³,
 * held to `MUD_PLUME_MOST_G`. That water spreads over the body as a layer `MUD_PLUME_DEEP_M` thick for
 * `MUD_PLUME_DAYS` before its load is mixed down and settled (a river's plume is a fresh layer a metre or so thick over
 * the body's water, its mud settling out within hours to days; from memory): the load falls by e over the radius of the
 * area the river fills in that time, no more than `MUD_PLUME_MOST_M`, out to where it falls to `MUD_CLEAR_G` g/m³; a
 * plume narrower than a sample (125 m) is drawn as its mean over the sample. So a river's plume is as wide as its
 * discharge makes it, and it shows the farther the more load it brings. */
const MUD_Q_LEAST = 0.01, MUD_PLUME_MOST_G = 2e4, MUD_PLUME_DEEP_M = 1, MUD_PLUME_DAYS = 1, MUD_PLUME_MOST_M = 8000, MUD_CLEAR_G = 1;

/** A plume as it is laid: its mouth's column and row, the load there, g/m³, how far it falls by e, samples, how far it
 * reaches, samples, and the box of samples it may be laid in. */
export interface Plume { x: number; y: number; load: number; spread: number; reach: number; box: Box }

/** The plumes of `bytes` (a sample, u32, and kg/s, f32, each: wasm/src/frames.rs `plumes`); each river's discharge at its
 * mouth is read from `discharge`, `sampleM` is a sample's side, m. */
export function plumesOf(bytes: Uint8Array, discharge: Uint16Array, s: SamplesOf, sampleM: number): Plume[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out: Plume[] = [];
  for (let p = 0; p + 8 <= bytes.byteLength; p += 8) {
    const k = view.getUint32(p, true), kg = view.getFloat32(p + 4, true), x = k % s.across, y = Math.floor(k / s.across);
    if (!(kg > 0) || k >= s.across * s.down) continue;
    // The river's discharge at its mouth: the most of the sample and those about it (under a body none runs).
    let q = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(s.down - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(s.across - 1, x + 1); i++) q = Math.max(q, unhalf(discharge[2 * (j * s.across + i)]));
    const flow = Math.max(q, MUD_Q_LEAST), at = Math.min((1000 * kg) / flow, MUD_PLUME_MOST_G);
    const fall = Math.min(Math.sqrt((flow * MUD_PLUME_DAYS * DAY_S) / (Math.PI * MUD_PLUME_DEEP_M)), MUD_PLUME_MOST_M) / sampleM;
    // A plume narrower than a sample is its mean over the sample: its e-fold's area, 2π fall², over the sample's.
    // and is drawn falling by e over a sample at least, so no sample's square shows.
    const load = at * Math.min(1, 2 * Math.PI * fall * fall), spread = Math.max(fall, 1);
    const reach = Math.ceil(spread * Math.log(Math.max(load / MUD_CLEAR_G, 1)));
    const x0 = Math.max(0, x - reach), y0 = Math.max(0, y - reach);
    out.push({ x, y, load, spread, reach, box: [x0, y0, Math.min(s.across - 1, x + reach) - x0 + 1, Math.min(s.down - 1, y + reach) - y0 + 1] });
  }
  return out;
}

/** The boxes of the plumes of `was` and `now` that are not the same at the same place of the list. */
export function plumesMoved(was: Plume[], now: Plume[]): Box[] {
  const out: Box[] = [];
  for (let i = 0; i < Math.max(was.length, now.length); i++) {
    const a = was[i], b = now[i];
    if (a && b && a.x === b.x && a.y === b.y && a.load === b.load && a.spread === b.spread) continue;
    if (a) out.push(a.box);
    if (b) out.push(b.box);
  }
  return out;
}

/** Into the box `box` of `out` (a half float a sample of a map `across` wide), each plume's load where it is more than
 * another's there, and nothing elsewhere. */
export function layPlumes(out: Uint16Array, plumes: Plume[], box: Box, across: number): void {
  const [left, top, w, h] = box;
  for (let j = top; j < top + h; j++) out.fill(0, j * across + left, j * across + left + w);
  for (const p of plumes) {
    const [x, y, wide, high] = p.box;
    const x0 = Math.max(x, left), x1 = Math.min(x + wide, left + w), y1 = Math.min(y + high, top + h);
    if (x1 <= x0) continue;
    for (let j = Math.max(y, top); j < y1; j++) {
      for (let i = x0; i < x1; i++) {
        const d = Math.hypot(i - p.x, j - p.y), c = p.load * Math.exp(-d / p.spread), t = j * across + i;
        if (d <= p.reach && c > unhalf(out[t])) out[t] = half(c);
      }
    }
  }
}
