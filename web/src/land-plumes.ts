// What rivers bring into bodies of liquid, drawn as plumes in the flows the GPU reads (land-flows.ts).
import { unhalf, half } from './canopy';
import { DAY_S } from './between';
import type { SamplesOf } from './land-laws';

/** A plume (drawing only: the core moves no currents in a body of liquid): what a river brings into standing liquid,
 * kg/s, is in the river's own water at its mouth, its discharge (no less than `MUD_Q_LEAST` m³/s): its load there, g/m³,
 * held to `MUD_PLUME_MOST_G`. That water spreads over the body as a layer `MUD_PLUME_DEEP_M` thick for
 * `MUD_PLUME_DAYS` before its load is mixed down and settled (a river's plume is a fresh layer a metre or so thick over
 * the body's water, its mud settling out within hours to days; from memory): the load falls by e over the radius of the
 * area the river fills in that time, no more than `MUD_PLUME_MOST_M`, out to where it falls to `MUD_CLEAR_G` g/m³; a
 * plume narrower than a sample (125 m) is drawn as its mean over the sample. So a river's plume is as wide as its
 * discharge makes it, and it shows the farther the more load it brings. */
const MUD_Q_LEAST = 0.01, MUD_PLUME_MOST_G = 2e4, MUD_PLUME_DEEP_M = 1, MUD_PLUME_DAYS = 1, MUD_PLUME_MOST_M = 8000, MUD_CLEAR_G = 1;

/** The window of samples a plume is laid in: rows from, to, columns from, to (all inclusive). */
export type PlumeWindow = [number, number, number, number];

/** Into the flows `out` (four half floats a sample, the load in the fourth), each plume's load (`MUD_PLUME_DAYS`) of
 * `plumes` (a sample, u32, and kg/s, f32, each: wasm/src/frames.rs `plumes`) where it is more than another's there; the
 * river's discharge at its mouth is read from `discharge`, `sampleM` is a sample's side, m. The window each is laid in
 * is pushed to `windows`. */
export function layPlumes(out: Uint16Array, plumes: Uint8Array, discharge: Uint16Array, s: SamplesOf, sampleM: number, windows: PlumeWindow[]): void {
  const view = new DataView(plumes.buffer, plumes.byteOffset, plumes.byteLength);
  for (let p = 0; p + 8 <= plumes.byteLength; p += 8) {
    const k = view.getUint32(p, true), kg = view.getFloat32(p + 4, true), x = k % s.across, y = Math.floor(k / s.across);
    if (!(kg > 0) || k >= s.across * s.down) continue;
    // The river's discharge at its mouth: the most of the sample and those about it (under a body none runs).
    let q = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(s.down - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(s.across - 1, x + 1); i++) q = Math.max(q, unhalf(discharge[2 * (j * s.across + i)]));
    const flow = Math.max(q, MUD_Q_LEAST), at = Math.min((1000 * kg) / flow, MUD_PLUME_MOST_G);
    const fall = Math.min(Math.sqrt((flow * MUD_PLUME_DAYS * DAY_S) / (Math.PI * MUD_PLUME_DEEP_M)), MUD_PLUME_MOST_M) / sampleM;
    // A plume narrower than a sample is its mean over the sample: its e-fold's area, 2π fall², over the sample's.
    // and is drawn falling by e over a sample at least, so no sample's square shows.
    const mean = at * Math.min(1, 2 * Math.PI * fall * fall), spread = Math.max(fall, 1);
    const r = Math.ceil(spread * Math.log(Math.max(mean / MUD_CLEAR_G, 1)));
    const y0 = Math.max(0, y - r), y1 = Math.min(s.down - 1, y + r), x0 = Math.max(0, x - r), x1 = Math.min(s.across - 1, x + r);
    windows.push([y0, y1, x0, x1]);
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const d = Math.hypot(i - x, j - y), c = mean * Math.exp(-d / spread), t = 4 * (j * s.across + i) + 3;
        if (d <= r && c > unhalf(out[t])) out[t] = half(c);
      }
    }
  }
}
