/** Compare RGB pixels exactly, also reporting the most changed 16 by 16 region. */
export function pixelMetrics(a, b, width, height) {
  if (a.length !== width * height * 4 || b.length !== a.length) throw new Error('image sizes differ');
  let changed = 0, max = 0, sum = 0, tileMax = 0;
  const tiles = new Map();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 4 * (y * width + x); let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a[i + c] - b[i + c]));
    max = Math.max(max, d); sum += d; if (d) changed++;
    const key = `${Math.floor(x / 16)},${Math.floor(y / 16)}`;
    const t = tiles.get(key) ?? { sum: 0, n: 0 }; t.sum += d; t.n++; tiles.set(key, t);
  }
  for (const t of tiles.values()) tileMax = Math.max(tileMax, t.sum / t.n);
  return { changed, pixels: width * height, max, mean: sum / (width * height), tileMax };
}
