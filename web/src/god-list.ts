// God mode's list of all its tools (god-menu.ts), one class at a time: a row of the classes' tabs (icon and name) at
// its head, and under it the class shown, each category's name over a grid of picture cards, three to a row, each
// tool's picture with its name on it; a tap on a card takes the tool. A tool to come is dimmed, marked "Soon" and
// cannot be picked. A category with no tools yet says so in one quiet line.
import { iconSvg } from './icons';
import { make, picture, tapButton } from './god-controls';
import type { GodClass, GodTool, SoonTool } from './god-types';

/** The side of the copy of a tool's picture a card shows, px. */
const CARD_SIDE = 480;

/** Whether `t` is a tool of today, not one to come. */
const isTool = (t: GodTool | SoonTool): t is GodTool => !('soon' in t);

export class GodList {
  /** The sheet: the classes' tabs, and the class shown under them. */
  readonly el = make('div', 'gsheet glass');
  private list = make('div', 'glist');
  /** Each class's part of the list, and its tab, in the order of the classes. */
  private parts: HTMLElement[];
  private tabs: HTMLButtonElement[];
  /** The card of each tool of today. */
  private cards = new Map<GodTool, HTMLButtonElement>();

  /** `pick` takes the tool of a card tapped. */
  constructor(private classes: GodClass[], pick: (t: GodTool) => void) {
    this.parts = classes.map(c => this.classPart(c, pick));
    this.tabs = classes.map((c, i) => {
      const b = tapButton('gtab', `${iconSvg(c.icon)}<span></span>`, c.label, () => this.jump(i));
      b.lastChild!.textContent = c.label;
      return b;
    });
    const head = make('div', 'gtabs');
    head.setAttribute('role', 'group'); head.setAttribute('aria-label', 'Classes');
    head.append(...this.tabs);
    this.list.append(...this.parts);
    this.el.append(head, this.list);
    this.jump(0);
  }

  /** Mark the card of the tool on (`on`; none: no card). */
  mark(on: GodTool | null): void {
    for (const [t, b] of this.cards) b.setAttribute('aria-pressed', String(t === on));
  }

  /** Show class `i`, its list at its top. */
  jump(i: number): void {
    this.parts.forEach((p, k) => (p.hidden = k !== i));
    this.tabs.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    this.list.scrollTop = 0;
  }

  /** The class (index) that holds tool `t`, else the first. */
  classOf(t: GodTool | null): number {
    return Math.max(0, this.classes.findIndex(c => c.categories.some(k => t !== null && k.tools.includes(t))));
  }

  /** Whether the list stands scrolled to its top, or `target` (what a finger touched) is not in it: a swipe down there
   * means the sheet, not the list. */
  atTop(target: EventTarget | null): boolean {
    return this.list.scrollTop <= 0 || !this.list.contains(target as Node | null);
  }

  /** A class's part of the list: each category's name with its tools' cards; a category with none, one quiet line (its
   * icon, and that its tools come soon). */
  private classPart(c: GodClass, pick: (t: GodTool) => void): HTMLElement {
    const part = make('section', 'gclass');
    for (const cat of c.categories) {
      if (cat.tools.length) {
        const name = make('h4', '', iconSvg(cat.icon)), grid = make('div', 'gcards');
        name.append(cat.label);
        grid.append(...cat.tools.map(t => this.card(t, pick)));
        part.append(name, grid);
      } else {
        const none = make('p', 'gnone', iconSvg(cat.icon));
        none.append(`Tools for ${cat.label.toLowerCase()} come soon`);
        part.append(none);
      }
    }
    return part;
  }

  /** The card of tool `t`: its picture with its name on it, and what it does as its title; a tool to come dimmed, with
   * "Soon". */
  private card(t: GodTool | SoonTool, pick: (t: GodTool) => void): HTMLButtonElement {
    const real = isTool(t);
    const b = tapButton('gcard', '<b></b>', real ? `${t.label}: ${t.about}` : `${t.label}: coming soon`, () => { if (real) pick(t); });
    b.style.backgroundImage = picture(t.pic, CARD_SIDE);
    b.querySelector('b')!.textContent = t.label;
    if (real) { b.style.setProperty('--tool', t.ink); b.setAttribute('aria-pressed', 'false'); this.cards.set(t, b); }
    else { b.disabled = true; b.classList.add('soon'); b.append(make('i', 'tag')); b.querySelector('.tag')!.textContent = 'Soon'; }
    return b;
  }
}
