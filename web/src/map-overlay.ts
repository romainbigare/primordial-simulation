// What the map's 2D canvas draws over the GPU's picture: a globe's lines of latitude and the scale bar.
import type { MapState } from './map-state';

const LAT_STEP = 30; // degrees between a globe's lines of latitude
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The scale bar's margin from the free area's bottom left corner, css px. */
const SCALE_MARGIN_PX = 14;

/** A globe's lines of latitude every LAT_STEP degrees (the equator heavier), named at the map's west edge. */
export function latitudeLines(st: MapState, ox: number, oy: number, width: number): void {
  const { ctx, cam: { s }, h, globe } = st;
  if (!globe) return;
  const { north, south } = globe, left = Math.max(ox, 0);
  ctx.save();
  ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'bottom'; ctx.lineJoin = 'round';
  for (let lat = Math.ceil(south / LAT_STEP) * LAT_STEP; lat <= north; lat += LAT_STEP) {
    const y = oy + ((north - lat) / (north - south)) * h * s;
    if (y <= oy + 1 || y >= oy + h * s - 1) continue; // the poles are the map's edges
    ctx.strokeStyle = '#fff'; ctx.globalAlpha = lat === 0 ? 0.7 : 0.45; ctx.lineWidth = lat === 0 ? 1.5 : 1;
    ctx.setLineDash(lat === 0 ? [] : [5, 4]);
    ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + width, y); ctx.stroke();
    const name = lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}`;
    ctx.setLineDash([]); ctx.globalAlpha = 0.9; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.fillStyle = '#fff';
    ctx.strokeText(name, left + 5, y - 2); ctx.fillText(name, left + 5, y - 2);
  }
  ctx.restore();
}

export function scaleBar(st: MapState): void {
  const { ctx, cam: { s }, cellM } = st, target = (96 / s) * cellM; // metres for ~96 px
  const p = 10 ** Math.floor(Math.log10(target)), m = [1, 2, 5, 10].map(k => k * p).reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
  const px = (m / cellM) * s, x = st.covered[3] + SCALE_MARGIN_PX, y = st.cv.clientHeight - st.covered[2] - SCALE_MARGIN_PX;
  // (On the page in the ink's colour; over the map drawn out to the screen's edges, white with a dark halo.)
  ctx.strokeStyle = ctx.fillStyle = st.fillScreen ? '#fff' : (st.ink ??= css('--ink')); ctx.lineWidth = 1.5; ctx.globalAlpha = st.fillScreen ? 0.95 : 0.75;
  if (st.fillScreen) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 3; }
  ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x, y); ctx.lineTo(x + px, y); ctx.lineTo(x + px, y - 5); ctx.stroke();
  ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'bottom';
  ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, x, y - 7);
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;
}
