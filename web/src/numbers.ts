// The world's numbers in the World panel: its size, band, square and date, and of the live world the pace and the
// cells; and, at a click, the cost line of where the time and the memory go.
import { Meta, fmt, fmtYear } from './data';
import type { HeldGpu } from './gpu';
import { IconName, iconSvg } from './icons';
import type { Land } from './land';
import type { Stats } from './live';
import { spent } from './cost';
import { whyNotIsolated } from './isolated';
import { detailFailure, detailSent } from './detail';

/** What the numbers are of: the world's header and the date shown, whether it runs, what it says of that (`state`) and the name of
 * its gear, its live map, the GPU that draws it and the share of the screen's pixels it is drawn at. */
export interface Shown { meta: Meta; year: number; running: boolean; state: string; gear: string; land: Land | null; drawing: HeldGpu | null; depth: number }

/** A tile of the numbers: its icon, its value, its name; `live` for a number of the running core (a dot shows). */
const tile = (icon: IconName, value: string, name: string, live = false) =>
  `<div class="stat${live ? ' live' : ''}">${iconSvg(icon, 'si')}<b>${value}</b><small>${name}</small>${live ? '<i class="pulse" title="Live"></i>' : ''}</div>`;

export class Numbers {
  /** Whether the cost line shows. */
  private costShown = false;

  /** The numbers go in `tiles`, the world's state (running or held) in `state`, the cost line in `cost`; `again` shows
   * them anew after the cost button `button` is clicked. */
  constructor(private tiles: HTMLElement, private state: HTMLElement, private cost: HTMLElement, button: HTMLElement, again: () => void) {
    button.onclick = () => { this.costShown = !this.costShown; button.textContent = this.costShown ? 'hide cost' : 'cost'; again(); };
  }

  /** The world's size, band, square and date; and of the live world (`s`), its pace and its cells (nothing without `at`). */
  show(s: Stats | null, at: Shown | null): void {
    if (!at) { this.cost.hidden = true; return; }
    const m = at.meta, band = m.globe ? tile('globe', 'Globe', 'World') : tile('band', `${fmt(m.lat_south)}° to ${fmt(m.lat_north)}°`, 'Band');
    this.state.className = `state${at.running ? ' on' : ''}`;
    this.state.innerHTML = `<i class="pulse"></i>${at.state}`;
    this.tiles.innerHTML = [tile('grid', `${m.w}×${m.h}`, 'Size'), band, tile('ruler', m.cell_m >= 1000 ? `${fmt(m.cell_m / 1000)} km` : `${fmt(m.cell_m)} m`, 'Cell'),
      tile('cal', fmtYear(Math.floor(at.year)), 'Year'),
      ...(s ? [tile('gauge', at.running ? fmt(s.pace) : '0', `months/s, ${at.gear}`, true), tile('cells', String(s.cells), 'Cells', true)] : [])].join('');
    if (s) this.showCost(s, at); else this.cost.hidden = true;
  }

  /** The cost line: where the time and the memory go, over the last whole second, so a screenshot of it tells where a
   * slow device spends: the world's worker (its months, the time a month takes, the share of its time it steps), the
   * page's thread (the world's frames taken, the map's draws), the ground's tiles (made in
   * their worker, taken on the page), the detail sent to the GPU, the memory of the GPU's textures by what they
   * hold, of each worker's core and of the page's script where the browser says it, the ground's tiles kept and still to
   * come in view, and the level of the plates drawn. */
  private showCost(s: Stats, { meta, land, drawing, depth }: Shown): void {
    const el = this.cost;
    el.hidden = !this.costShown;
    if (!this.costShown) return;
    const ms = (v: number) => v.toFixed(v < 10 ? 1 : 0), mb = (bytes: number) => (bytes / 2 ** 20).toFixed(bytes < 2 ** 23 ? 1 : 0);
    const per = (key: string) => `${ms(spent(key))} ms on ${spent(`${key} n`).toFixed(1)}`;
    const [sent, layers, side] = detailSent();
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const cards = drawing?.memory() ?? [], cardAll = cards.reduce((n, [, b]) => n + b, 0);
    el.innerHTML = [
      ['world', `${fmt(s.pace)} months/s, ${ms(s.monthMs)} ms a month on ${s.threads > 1 ? `${s.threads} threads` : `1 thread${whyNotIsolated() ? ` (${whyNotIsolated()})` : ''}`}, worker busy ${Math.round(100 * s.busy)}%, ${ms(s.frameMs)} ms a frame, making frames ${Math.round(100 * s.framing)}%`],
      ['page /s', `world frames ${per('world frames')}, draws ${per('draw')}`],
      ['gpu', `programs: ${drawing?.making() ?? '-'}`],
      ['tiles /s', `${ms(spent('tile ms'))} ms in the worker, ${per('tiles')} on the page`],
      ['detail', `layers of ${side} texels; ${sent} of ${layers} sent, ${per('detail')} frames /s${detailFailure() ? `; failed: ${detailFailure()}` : ''}`],
      ['gpu MB', `${mb(cardAll)}: ${cards.map(([label, b]) => `${label} ${mb(b)}`).join(', ')}`],
      ['ground', land ? `${land.tiles.count()} tiles of ${fmt(meta.cell_m / 2 ** (depth - (meta.square_depth ?? 0)))} m, ${land.tiles.lacking().lacking} to come` : '-'],
      ['map', drawing ? `plates of level ${depth}` : '-'],
      ['wasm MB', `world ${mb(s.memory)}${land ? `, tiles ${land.tiles.memory().map(mb).join(' + ')}` : ''}${heap ? `; js ${mb(heap)}` : ''}`],
    ].map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join('');
  }
}
