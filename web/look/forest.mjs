/** The square of open land whose tall crowns (a kind 3 m or more high) cover nearest to half the ground: crowns with gaps between (a young world has none: any land square). It runs in the page (the device tool and `hits` send its text). */
export function findForest() {
  const e = window.__ew, { K, TABLE_ROW } = e.layout, mt = e.world.meta, c = e.live.cells, rows = c.rows;
  let best = null;
  for (let y = 0; y < mt.h; y++) for (let x = 0; x < mt.w; x++) {
    const base = c.of[y * mt.w + x] * c.len;
    if (rows[base + TABLE_ROW.land] < 0.99) continue;
    let tall = 0;
    for (let k = 0; k < c.kinds; k++) {
      const o = base + c.kindsAt + k * mt.tiles.kind_row;
      if (rows[o + K.root] >= 0 && rows[o + K.kg] > 0 && rows[o + K.height] >= 3) tall += rows[o + K.cover];
    }
    const score = Math.abs(tall - 0.5);
    if (!best || score < best.score) best = { x: x + 0.5, y: y + 0.5, tall, score };
  }
  return best;
}
