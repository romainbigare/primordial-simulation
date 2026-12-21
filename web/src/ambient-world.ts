// A bounded camera sample of fields the Earth view already has; no extra terrain or GPU reads.
import { rainShare } from './land-table';
import { TABLE_ROW } from './layout';
import { decode } from './data';
import { wetOf, type Wet } from './earth';
import { unhalf } from './canopy';
import { canopyAt, undergrowthAt } from './paint';
import { ambientMix, soundShare, type AmbientMix, type AmbientPoint } from './ambient-fields';
import type { PageState } from './page-state';
import type { MapView } from './map';
import type { Vegetation } from './vegetation';
import type { StormSpec } from './brush-storm';

// Fixed samples per mix, wind and stream strength at full volume, and depth of mobile sand.
const AUDIO_COLS = 5, AUDIO_ROWS = 3, AUDIO_WIND_M_S = 12, AUDIO_FLOW_M3_S = 10, AUDIO_DUNE_M = 0.15;
export class AmbientWorld {
  private data: Uint8Array | null = null;
  private elevation: Float32Array = new Float32Array(0);
  private frame = -1;
  private wet: Wet | null = null;
  sample(page: PageState, map: MapView, vegetation: Vegetation, storm: StormSpec | null): AmbientMix {
    const w = page.world, v = map.view(), land = page.land;
    if (!w || !v.w || !v.h) return ambientMix([]);
    // A live edit can replace the data at the same date without replacing the World.
    if (this.data !== w.data || this.frame !== page.frame) {
      this.data = w.data; this.frame = page.frame;
      this.wet = wetOf(w, page.frame);
      this.elevation = w.index.has('z') ? decode(w, page.frame, 'z') : new Float32Array(0);
    }
    const wet = this.wet!, { w: width, h: height, cell_m: cell } = w.meta;
    const cover = vegetation.cover()?.field;
    const points: AmbientPoint[] = [];
    for (let row = 0; row < AUDIO_ROWS; row++) for (let col = 0; col < AUDIO_COLS; col++) {
      const x = v.x + v.w * (col + 0.5) / AUDIO_COLS, y = v.y + v.h * (row + 0.5) / AUDIO_ROWS;
      const sx = Math.min(width - 1, Math.max(0, Math.floor(x))), sy = Math.min(height - 1, Math.max(0, Math.floor(y))), i = sy * width + sx;
      let coast = 0, open = 0, neighbours = 0, high = 0;
      // A shore exists only where sea and dry squares meet. Gradual proximity also works at close zoom.
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = w.meta.globe ? (sx + dx + width) % width : sx + dx, yy = sy + dy;
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
        const j = yy * width + xx;
        neighbours++;
        open += wet.sea[j];
        high += soundShare((this.elevation[j] - this.elevation[i]) / 120);
        if ((wet.sea[i] && !wet.wet[j]) || (!wet.wet[i] && wet.sea[j])) {
          coast = Math.max(coast, soundShare(1 - Math.hypot(x - (sx + dx + 0.5), y - (sy + dy + 0.5)) / 2));
        }
      }
      const climate = land?.atmosphere.climate, wind = climate ? soundShare(Math.hypot(climate[4*i] || 0, climate[4*i+1] || 0) / AUDIO_WIND_M_S) : 0;
      const canopy = cover ? soundShare(canopyAt(cover.data, cover.w, cover.h, x, y)[0]) : 0;
      const under = cover ? soundShare(undergrowthAt(cover.data, cover.w, cover.h, x, y)) : 0;
      let river = 0, sand = 0;
      if (land) {
        const { across, down } = land.samples, sampleM = land.sampleM;
        const px = x * cell / sampleM, py = y * cell / sampleM;
        const ax = Math.min(across - 1, Math.floor(px)), ay = Math.min(down - 1, Math.floor(py)), k = ay * across + ax;
        // Fade towards the nearest flowing sample, avoiding a hard on/off step at its edge.
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = w.meta.globe ? (ax + dx + across) % across : ax + dx, yy = ay + dy;
          if (xx < 0 || xx >= across || yy < 0 || yy >= down) continue;
          const distance = Math.hypot(px - (ax + dx + 0.5), py - (ay + dy + 0.5));
          const q = land.flowAt(yy * across + xx);
          river = Math.max(river, soundShare(Math.sqrt(Math.max(0, q) / AUDIO_FLOW_M3_S)) * soundShare(1 - distance / 1.5));
        }
        const rock = land.tiles.rock, n = across * down;
        // The retained dune depth is the fourth channel of the second rock plane.
        if (rock && rock.length >= 8 * n) sand = soundShare(unhalf(rock[4 * (n + k) + 3]) / AUDIO_DUNE_M) * soundShare(land.atmosphere.dry?.[i] ?? 0) * wind;
      }
      const cells = page.live?.cells;
      const recent = cells && land ? rainShare(cells, i, land.laws.liquid_m3, cells.rows[cells.of[i] * cells.len + TABLE_ROW.t]) : 0;
      const rain = Math.max(recent, storm ? soundShare(1 - Math.hypot(x * cell - storm.at[0], y * cell - storm.at[1]) / Math.max(storm.radiusM, 1)) * storm.rain : 0);
      // Short open fetch softens surf in coves; neighbouring high ground shelters the listener.
      const exposure = 1 - high / Math.max(neighbours, 1);
      const surf = coast * (0.25 + 0.75 * open / Math.max(neighbours, 1)) * (0.4 + 0.6 * wind);
      // A sample can still carry a channel where the coarser square includes the sea.
      points.push({ pan: 2 * (col + 0.5) / AUDIO_COLS - 1, surf, river,
        canopy: canopy * wind, meadow: under * (1 - canopy) * wind,
        wind: wind * exposure * (1 - 0.7 * canopy), sand, rain });
    }
    return ambientMix(points);
  }
}
