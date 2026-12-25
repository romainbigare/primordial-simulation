// What animals.cjs makes the animals' pack files of (web/textures/bake/animals.cjs): the boxes of cells, their colour premultiplied by their cover, the
// pyramid of an image halved down to the smallest size, the shelves of a pack's cells in the file's image, and the PNG with the pack's table in its own
// chunk (web/src/animal-pack.ts reads it back). Pure functions: no browser, no files.
const zlib = require('zlib');

// The sizes a pack is made at: how many texels long the animal's body is. Each is twice the one before, so the page makes any body's size from the
// one whose texels are at least as many as the body's pixels, and a mip level or two reaches the sizes between.
const SIZES = [48, 96, 192, 384];
// The clear texels about a cover in its box; the multiple of texels a box's corner and size are (so a mip level of two steps keeps a box's texels in
// its own); the width of a pack's image, texels.
const PAD = 2, ALIGN = 4, PACK_WIDTH = 1024;
// The metres a device pixel takes at the closest view, and how many texels a pixel needs of the sprite at least: they say the largest size an animal
// is baked at (`largestSize`): a body longer on the screen has no more than that to show.
const CLOSEST_M = 0.01, TEXELS_A_PIXEL = 1;
// A texel is solid where its cover is at least this (`premultiplied`).
const SOLID = 250;
// A texel is covered where its cover is at least this (half: the edge of the animal).
const COVERED = 128;
// The chunk of the PNG that holds the pack's table (a private, ancillary, safe-to-copy chunk, which no decoder reads): its name.
const CHUNK = 'anBx';

// The sRGB byte -> light and back (IEC 61966-2-1).
const LIGHT = Float64Array.from({ length: 256 }, (_, b) => { const c = b / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
const byteOf = x => Math.min(255, Math.max(0, Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055))));

const roundTo = (v, up, to = ALIGN) => (up ? Math.ceil(v / to) : Math.floor(v / to)) * to;

/** The largest size an animal `length_m` m long is baked at. */
function largestSize(lengthM) {
  const need = (TEXELS_A_PIXEL * lengthM) / CLOSEST_M;
  return SIZES.find(s => s >= need) ?? SIZES[SIZES.length - 1];
}

/** The box of a cell (its `probe`: [x0, y0, x1, y1] texels of a frame `probeSide` wide) in a frame `F` texels wide: its corner `lo` and size, texels, about the cover with `PAD` clear. */
function boxAt(probe, probeSide, F) {
  const [x0, y0, x1, y1] = probe, k = F / probeSide;
  const lo = [roundTo(Math.floor(x0 * k) - PAD, false), roundTo(Math.floor(y0 * k) - PAD, false)];
  const hi = [roundTo(Math.ceil(x1 * k) + PAD, true), roundTo(Math.ceil(y1 * k) + PAD, true)];
  return { lo, size: [hi[0] - lo[0], hi[1] - lo[1]] };
}

/** Straight RGBA `px` (w x h) with the colour of each texel the cover is not solid at (0 < cover < `SOLID`) the mean of the solid texels beside it (those within one texel,
 * else two), where there are some; then every texel's colour premultiplied by its cover, in light, as the sRGB byte of that light. Where it has no cover the colour is 0. */
function premultiplied(px, w, h) {
  const out = Buffer.alloc(px.length);
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && px[4 * (y * w + x) + 3] >= SOLID;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x), a = px[i + 3];
    if (a === 0) continue;
    let rgb = [px[i], px[i + 1], px[i + 2]];
    if (a < SOLID) {
      for (const reach of [1, 2]) {
        const sum = [0, 0, 0]; let n = 0;
        for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (solid(x + dx, y + dy)) { const j = 4 * ((y + dy) * w + x + dx); for (let c = 0; c < 3; c++) sum[c] += px[j + c]; n++; }
        if (n) { rgb = sum.map(v => v / n); break; }
      }
    }
    for (let c = 0; c < 3; c++) out[i + c] = byteOf(LIGHT[Math.round(rgb[c])] * (a / 255));
    out[i + 3] = a;
  }
  return out;
}

/** The image `px` (premultiplied, w x h, both even) at half the size: each texel the mean of four, the colour in light (the page's mips do the same, detail-worker.ts `photoMips`). */
function halved(px, w, h) {
  const out = Buffer.alloc(w * h), w2 = w / 2;
  for (let y = 0; y < h / 2; y++) for (let x = 0; x < w2; x++) {
    const t = [4 * (2 * y * w + 2 * x), 4 * (2 * y * w + 2 * x + 1), 4 * ((2 * y + 1) * w + 2 * x), 4 * ((2 * y + 1) * w + 2 * x + 1)], o = 4 * (y * w2 + x);
    for (let c = 0; c < 3; c++) out[o + c] = byteOf((LIGHT[px[t[0] + c]] + LIGHT[px[t[1] + c]] + LIGHT[px[t[2] + c]] + LIGHT[px[t[3] + c]]) / 4);
    out[o + 3] = (px[t[0] + 3] + px[t[1] + 3] + px[t[2] + 3] + px[t[3] + 3] + 2) >> 2;
  }
  return out.subarray(0, 4 * w2 * (h / 2));
}

/** Where the sprite of a meal has its ends, as shares of the animal's length (`perTexel` of it a texel of a frame `F` texels wide whose foot row is `foot`), from
 * two cells of the finest size ({ px, lo, size }). Of the animal head down, facing east: `muzzle`, how far ahead of its middle its muzzle is (the cover's last
 * column), and `muzzleUp`, how high over its foot the sprite draws it (the middle row of that column). Of the animal lying dead, facing north: `flank`, how far
 * from its middle the side of the body is (half the mean width of its cover, row by row: the trunk, not the tips of the legs), and `lift`, how high over its
 * foot the body is drawn (the mean row of its cover). */
function mealEnds(down, dead, F, foot, perTexel) {
  const covered = (cell, x, y) => cell.px[4 * (y * cell.size[0] + x) + 3] >= COVERED;
  let front = 0, tip = [], area = 0, rows = 0, atRows = 0;
  for (let x = down.size[0] - 1; x >= 0 && !tip.length; x--) for (let y = 0; y < down.size[1]; y++) if (covered(down, x, y)) { tip.push(y); front = x + 1; }
  for (let y = 0; y < dead.size[1]; y++) {
    let n = 0;
    for (let x = 0; x < dead.size[0]; x++) if (covered(dead, x, y)) n++;
    if (n) { area += n; rows++; atRows += n * (y + 0.5); }
  }
  const round = v => Math.round(v * 1000) / 1000, up = (cell, row) => round((foot - cell.lo[1] - row) * perTexel);
  return {
    muzzle: round((down.lo[0] + front - F / 2) * perTexel), muzzleUp: up(down, (tip[0] + tip[tip.length - 1] + 1) / 2),
    flank: round((area / rows / 2) * perTexel), lift: up(dead, atRows / area),
  };
}

/** The rectangle [x, y, w, h] of image `px` (width `w`). */
function cropped(px, w, [x, y, cw, ch]) {
  const out = Buffer.alloc(4 * cw * ch);
  for (let r = 0; r < ch; r++) px.copy(out, 4 * r * cw, 4 * ((y + r) * w + x), 4 * ((y + r) * w + x + cw));
  return out;
}

/** The boxes `items` ({ size: [w, h] }) shelved into an image `PACK_WIDTH` wide, the tallest first: each item's `at` ([x, y]); the image's height. */
function shelved(items) {
  let y = 0, x = 0, row = 0;
  for (const it of [...items].sort((a, b) => b.size[1] - a.size[1] || b.size[0] - a.size[0])) {
    if (x + it.size[0] > PACK_WIDTH) { y += row; x = 0; row = 0; }
    it.at = [x, y];
    x += it.size[0];
    row = Math.max(row, it.size[1]);
  }
  return y + row;
}

/** The pack's table as the chunk holds it: the frame's side and the number of cells, then for each cell (in the pack's order) its place in the image and its size
 * (unsigned), and the corner of its box in the frame (signed), all 16-bit, little-endian. */
function tableChunk(F, cells) {
  const b = Buffer.alloc(4 + 12 * cells.length);
  b.writeUInt16LE(F, 0); b.writeUInt16LE(cells.length, 2);
  cells.forEach((c, i) => {
    const o = 4 + 12 * i;
    [c.at[0], c.at[1], c.size[0], c.size[1]].forEach((v, k) => b.writeUInt16LE(v, o + 2 * k));
    c.lo.forEach((v, k) => b.writeInt16LE(v, o + 8 + 2 * k));
  });
  return b;
}

/** A PNG of RGBA bytes `rgba` (width x height), each row filtered as the filter that leaves it the least sum of bytes, with the chunk `table` before its data. */
function png(width, height, rgba, table) {
  const stride = 4 * width, raw = Buffer.alloc((stride + 1) * height);
  const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
  const rows = Array.from({ length: 5 }, () => Buffer.alloc(stride));
  for (let y = 0; y < height; y++) {
    let best = 0, least = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const v = rgba[y * stride + i], a = i >= 4 ? rgba[y * stride + i - 4] : 0, b = y ? rgba[(y - 1) * stride + i] : 0, c = y && i >= 4 ? rgba[(y - 1) * stride + i - 4] : 0;
        const d = (v - [0, a, b, (a + b) >> 1, paeth(a, b, c)][f]) & 255;
        rows[f][i] = d;
        sum += d < 128 ? d : 256 - d;
      }
      if (sum < least) { least = sum; best = f; }
    }
    raw[y * (stride + 1)] = best;
    rows[best].copy(raw, y * (stride + 1) + 1);
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8), tail = Buffer.alloc(4);
    head.writeUInt32BE(data.length); head.write(type, 4);
    tail.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])));
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk(CHUNK, table), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

module.exports = { SIZES, PAD, ALIGN, PACK_WIDTH, CHUNK, largestSize, boxAt, premultiplied, halved, cropped, shelved, tableChunk, png, roundTo, mealEnds };
