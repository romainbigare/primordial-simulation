// The ground's detail's strips (detail.ts) made into the levels of one texture array, off the page's thread: a Web
// Worker of its own, built into the page as text (build.mjs) and started from a Blob by detail.ts. It takes one strip's
// image at a time with the number of its first layer, whether its layers are cut-outs (the trees'), the side of their
// layers and the cover a cut-out texel shows from, and answers layer by layer with its number and its levels
// (`photoMips`), then that the strip is done (so the page decodes the next only then): one layer is read from its
// strip at a time, so neither a canvas nor what is kept grows with the strips (a phone's browser draws no canvas past
// a few million pixels). It also reads an animal's pack file (animal-store.ts): a PNG of cells' boxes premultiplied by their cover, with its table in a chunk of its own (`readPack`), which it
// decodes itself, so the texels are the file's exactly, and answers with the table, then each cell's levels (`photoMips`), cell by cell.

/** A strip handed in: its image, its first layer's number, whether its layers are cut-outs, how many of its first
 * layers hold numbers, not colours (detail.ts `NUMBER_LAYERS`), the side of its layers and the cut-outs' cover. */
interface Strip { strip: ImageBitmap; first: number; cutOut: boolean; numbers: number; side: number; cut: number }
/** An animal's pack file handed in (animal-store.ts): its bytes, and the mip levels to make of each cell. */
interface PackJob { pack: ArrayBuffer; levels: number; job: number }
const host = self as unknown as { postMessage(m: unknown, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<Strip | PackJob>) => void) | null };

/** The light of an sRGB level `c` (0..1, IEC 61966-2-1), which the GPU reads an sRGB texel as (detail.ts
 * `DETAIL_FORMAT`); of each byte; and half way between each byte and the next, a light under which is nearer the
 * byte. */
const unlit = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const LIGHT = Float32Array.from({ length: 256 }, (_, b) => unlit(b / 255));
const EDGES = Float32Array.from({ length: 255 }, (_, b) => unlit((b + 0.5) / 255));
/** The sRGB byte whose level lies nearest light `x` (0..1): found among the edges, with no power taken. */
function srgbByte(x: number): number {
  let lo = 0, hi = 255;
  while (lo < hi) { const m = (lo + hi) >> 1; if (EDGES[m] <= x) lo = m + 1; else hi = m; }
  return lo;
}

/** The levels of `layers` layers `w` x `h` texels each (`mips` of them), each of its `layers` after the last: level 0 as the image holds
 * it, each next one the mean of four texels (their colour weighted by their cover), in light (the GPU reads the texels
 * as light, so a level is the light of the one before on the mean); of the layers from `cutFrom` on (cut-outs drawn by
 * their cover's edge at cover `cut`, tex.wgsl `model_texel`), each level's cover scaled so as many of its texels show
 * as of level 0 (Castaño 2010), so a crown of fine leaves keeps its cover far away and does not fade to a haze. With
 * `numbers`, the layers hold numbers, not colours: each level is their mean, and each is written as the sRGB byte whose
 * light is that number, so the GPU reads it back. With `premultiplied`, each colour is already its cover's share of the colour (the animals'), so a
 * level's colour is the plain mean of the four texels' (the cover's mean too). */
function photoMips(base: Uint8Array, layers: number, cutFrom: number, w: number, h: number, mips: number, cut: number, numbers: boolean, premultiplied: boolean): Uint8Array[] {
  const out = [base], area = w * h;
  const showing = (level: Uint8Array, l: number, n: number) => { let k = 0; for (let i = 0; i < n; i++) k += level[4 * (l * n + i) + 3] >= cut ? 1 : 0; return k / n; };
  const shown = Array.from({ length: layers }, (_, l) => (l >= cutFrom ? showing(base, l, area) : 0));
  // The colour of each texel of the last level made: its light (of a colour), or its number over 255 (each fourth, its
  // cover, unused).
  let from = new Float32Array(base.length);
  for (let i = 0; i < base.length; i++) from[i] = numbers ? base[i] / 255 : LIGHT[base[i]];
  if (numbers) out[0] = base.map((v, i) => ((i & 3) === 3 ? v : srgbByte(v / 255)));
  for (let k = 1; k < mips; k++) {
    const sw = w >> k, sh = h >> k, bytes = out[k - 1], next = new Uint8Array(4 * sw * sh * layers), made = new Float32Array(4 * sw * sh * layers);
    for (let l = 0; l < layers; l++) {
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        // The four texels' places, and the texel's own.
        const t0 = 4 * ((l * 2 * sh + 2 * y) * 2 * sw + 2 * x), t1 = t0 + 4, t2 = t0 + 8 * sw, t3 = t2 + 4;
        const o = 4 * ((l * sh + y) * sw + x);
        // The colour is the mean of the texels by their cover, so a cut-out's mips do not take the black about it (a premultiplied colour is the mean as it is).
        const a0 = bytes[t0 + 3], a1 = bytes[t1 + 3], a2 = bytes[t2 + 3], a3 = bytes[t3 + 3], sum = a0 + a1 + a2 + a3;
        const [w0, w1, w2, w3, weights] = premultiplied ? [1, 1, 1, 1, 4] : [a0, a1, a2, a3, sum];
        for (let c = 0; c < 3; c++) {
          made[o + c] = weights > 0 ? (w0 * from[t0 + c] + w1 * from[t1 + c] + w2 * from[t2 + c] + w3 * from[t3 + c]) / weights : 0;
          next[o + c] = srgbByte(made[o + c]);
        }
        next[o + 3] = (sum + 2) >> 2;
      }
      if (l >= cutFrom && shown[l] > 0) keepShown(next, l, sw * sh, shown[l], cut);
    }
    out.push(next);
    from = made;
  }
  return out;
}

/** Scale the cover of layer `l` (`n` texels) of `level` so the share `shown` of its texels reach `cut`: the least cover
 * of that share's most covered texels is lifted (or lowered) to `cut`. */
function keepShown(level: Uint8Array, l: number, n: number, shown: number, cut: number): void {
  const counts = new Array(256).fill(0);
  for (let i = 0; i < n; i++) counts[level[4 * (l * n + i) + 3]]++;
  let above = 0, v = 255;
  while (v > 1 && above + counts[v] <= shown * n) above += counts[v--];
  const scale = cut / (v + 1);
  for (let i = 0; i < n; i++) { const o = 4 * (l * n + i) + 3; level[o] = Math.min(255, Math.round(level[o] * scale)); }
}

/** The pack file `file` read: the pixels of its image (RGBA bytes, `width` x `height`) and the table in its chunk (animal-pack.cjs `tableChunk`). The PNG is decoded here, not by
 * a canvas, whose premultiplied store would change the texels. */
async function readPack(file: Uint8Array): Promise<{ width: number; height: number; pixels: Uint8Array; table: DataView }> {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength), data: Uint8Array[] = [];
  let width = 0, height = 0, table: DataView | null = null;
  for (let at = 8; at < file.length;) {
    const n = v.getUint32(at), type = String.fromCharCode(...file.subarray(at + 4, at + 8)), body = file.subarray(at + 8, at + 8 + n);
    if (type === 'IHDR') { width = v.getUint32(at + 8); height = v.getUint32(at + 12); }
    if (type === 'anBx') table = new DataView(body.buffer, body.byteOffset, body.byteLength);
    if (type === 'IDAT') data.push(body);
    at += 12 + n;
  }
  if (!table || !width) throw new Error('a pack file with no table');
  const zipped = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  data.reduce((at, d) => { zipped.set(d, at); return at + d.length; }, 0);
  const raw = new Uint8Array(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const stride = 4 * width, pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? pixels[y * stride + i - 4] : 0, up = y ? pixels[(y - 1) * stride + i] : 0, corner = y && i >= 4 ? pixels[(y - 1) * stride + i - 4] : 0;
      const p = left + up - corner, pl = Math.abs(p - left), pu = Math.abs(p - up), pc = Math.abs(p - corner);
      const predicted = [0, left, up, (left + up) >> 1, pl <= pu && pl <= pc ? left : pu <= pc ? up : corner][filter];
      pixels[y * stride + i] = (raw[y * (stride + 1) + 1 + i] + predicted) & 255;
    }
  }
  return { width, height, pixels, table };
}

/** Answer a pack file (all with the job's number): the cells' table (their frame's side and for each its place in the image, its size and its corner in the frame), then each cell's levels in turn, then that it is done. */
async function packOf({ pack, levels, job }: PackJob): Promise<void> {
  const { width, pixels, table } = await readPack(new Uint8Array(pack));
  const n = table.getUint16(2, true), cells = Array.from({ length: n }, (_, i) => {
    const o = 4 + 12 * i, u = (k: number) => table.getUint16(o + 2 * k, true), s = (k: number) => table.getInt16(o + 2 * k, true);
    return { x: u(0), y: u(1), w: u(2), h: u(3), lox: s(4), loy: s(5) };
  });
  host.postMessage({ job, frame: table.getUint16(0, true), cells }, []);
  cells.forEach((c, i) => {
    const base = new Uint8Array(4 * c.w * c.h);
    for (let y = 0; y < c.h; y++) base.set(pixels.subarray(4 * ((c.y + y) * width + c.x), 4 * ((c.y + y) * width + c.x + c.w)), 4 * y * c.w);
    const made = photoMips(base, 1, 1, c.w, c.h, levels, 0, false, true);
    host.postMessage({ job, cell: i, levels: made }, made.map(l => l.buffer));
  });
  host.postMessage({ job, done: true }, []);
}

host.onmessage = e => {
  if ('pack' in e.data) {
    const job = e.data.job;
    packOf(e.data).catch(err => host.postMessage({ job, error: String(err instanceof Error ? err.message : err) }, []));
    return;
  }
  const { strip, first, cutOut, numbers, side, cut } = e.data;
  const c = new OffscreenCanvas(side, side), g = c.getContext('2d', { willReadFrequently: true })!;
  for (let y = 0, layer = first; y < strip.height; y += side, layer++) {
    g.clearRect(0, 0, side, side);
    g.drawImage(strip, 0, -y);
    const levels = photoMips(new Uint8Array(g.getImageData(0, 0, side, side).data.buffer), 1, cutOut ? 0 : 1, side, side, Math.log2(side) + 1, cut, layer - first < numbers, false);
    host.postMessage({ layer, levels }, levels.map(l => l.buffer));
  }
  strip.close();
  host.postMessage({ layer: -1, levels: [] }, []);
};

export {};
