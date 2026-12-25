// The floating panels of the top bar: a button that names a panel (`data-panel="name"`) opens the panel
// `#panel-name` under itself (a sheet from the bottom on a phone, style.css); such a button inside a panel shows the
// panel it names in its place, under the same button of the bar. One is open at a time; it closes on a second click of
// its button, on its close button, on Escape (page-keys.ts) and when the map is touched, which still works as the map, and on
// a phone when a finger drags it down (sheet-drag.ts). And how far the controls that stay over the map cover its edges,
// so a fit leaves them room.
import { dragToClose } from './sheet-drag';

/** A phone's screen: the bar is a dock at the bottom and the panels are sheets from the bottom (style.css). */
export const PHONE = matchMedia('(max-width: 640px)');

export class Panels {
  private shown: HTMLElement | null = null;
  private button: HTMLElement | null = null;

  /** `opened` hears each panel as it opens. */
  constructor(map: HTMLElement, private opened: (panel: HTMLElement) => void) {
    document.querySelectorAll<HTMLElement>('[data-panel]').forEach(b => {
      if (b.closest('.panel')) { b.addEventListener('click', () => this.swap(b.dataset.panel!)); return; }
      b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', () => this.toggle(b));
    });
    document.querySelectorAll<HTMLElement>('.panel [data-close]').forEach(b => b.addEventListener('click', () => this.close()));
    document.querySelectorAll<HTMLElement>('.panel').forEach(p => dragToClose(p, {
      // (Only where what the finger touched stands scrolled to its top: the panel, and a list that scrolls inside it.)
      canStart: t => PHONE.matches && p.scrollTop <= 0 && ((t as Element | null)?.closest?.('.scroll')?.scrollTop ?? 0) <= 0,
      close: () => { if (this.shown === p) this.close(); },
    }));
    map.addEventListener('pointerdown', () => this.close());
    addEventListener('resize', () => this.place());
  }

  /** Open the panel of button `b`, or close it if it is open. */
  private toggle(b: HTMLElement): void {
    const was = this.button;
    this.close();
    if (was === b) return;
    const panel = document.getElementById(`panel-${b.dataset.panel}`);
    if (!panel) return;
    this.shown = panel; this.button = b;
    b.setAttribute('aria-expanded', 'true');
    this.place();
    panel.classList.add('open');
    this.opened(panel);
  }

  /** Show panel `name` in place of the open one, under the same button of the bar. */
  private swap(name: string): void {
    const panel = document.getElementById(`panel-${name}`);
    if (!panel || !this.shown) return;
    this.shown.classList.remove('open');
    this.shown = panel;
    this.place();
    panel.classList.add('open');
    this.opened(panel);
  }

  /** Whether `panel` is open. */
  isOpen(panel: HTMLElement): boolean { return this.shown === panel; }

  /** Close the open panel: true if one was open. */
  close(): boolean {
    if (!this.shown) return false;
    this.shown.classList.remove('open');
    this.button?.setAttribute('aria-expanded', 'false');
    this.shown = this.button = null;
    return true;
  }

  /** The open panel's left edge under its button, kept inside the window (its css `--x`). */
  private place(): void {
    const p = this.shown, b = this.button;
    if (!p || !b) return;
    const r = b.getBoundingClientRect(), margin = parseFloat(getComputedStyle(p).getPropertyValue('--edge')) || 0;
    p.style.setProperty('--x', `${Math.max(margin, Math.min(r.left, innerWidth - p.offsetWidth - margin))}px`);
  }
}

/** The edges of the window, in the order of `covered` (main.ts, map-camera.ts `setCovered`). */
const EDGES = ['top', 'right', 'bottom', 'left'];

/** Tell `covered` how far the controls `els` cover each edge of the window (css px: top, right, bottom, left), now and
 * whenever one changes size, shows or hides, a sheet that opens or closes (its class, then its slide's end) included. Each
 * control names the edge it stands at in its css `--covers`; one not visible covers nothing. */
export function watchCovered(els: HTMLElement[], covered: (edges: [number, number, number, number]) => void): void {
  const measure = () => {
    const edges: [number, number, number, number] = [0, 0, 0, 0];
    for (const el of els) {
      const r = el.getBoundingClientRect(), style = getComputedStyle(el), k = EDGES.indexOf(style.getPropertyValue('--covers').trim());
      if (!r.width || !r.height || k < 0 || style.visibility === 'hidden') continue;
      edges[k] = Math.max(edges[k], [r.bottom, innerWidth - r.left, innerHeight - r.top, r.right][k]);
    }
    covered(edges);
  };
  const watch = new ResizeObserver(measure);
  const turned = new MutationObserver(measure);
  els.forEach(el => { watch.observe(el); turned.observe(el, { attributes: true, attributeFilter: ['class'] }); el.addEventListener('transitionend', measure); });
  addEventListener('resize', measure);
}
