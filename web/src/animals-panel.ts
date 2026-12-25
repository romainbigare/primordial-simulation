// The Animals panel (the bar's Animals button, panels.ts): in its head two round switches, the herds' signs and the
// white lines of the treks and paths (lines.ts); under it the kinds of animal on the
// island as cards side by side, one for each animal the takers are drawn as (animal-form.ts `pickOf`): its picture
// (textures/animal-icons.png), its members and their mean mass, a line of its members over the frames the page has seen,
// and Find, which flies the map to its herds one after another, nearest first, close enough to see them (a kind too small to
// be seen on the map says so in its place). Above the cards, three buttons take the map to something to watch (take-me.ts). The switches
// are kept in the browser between visits.
import { World } from './data';
import { TakerCell, pickOfSlot } from './herds';
import { drawnKind } from './animal-form';
import { Herd } from './herd-places';
import type { HerdSet } from './herd-set';
import { HERD_LENGTHS_SHOWN, TakeMe, type LookAt } from './take-me';
import type { WalkSource } from './walk-source';
import { colourOf, shortCount } from './herd-colours';
import { schedule } from './schedule';

/** Where the switches are kept in the browser. */
const KEPT_KEY = 'ew.animal-marks';
/** The view looks again at a herd whose bodies were not made when it flew to them: this often, ms, at most this many times, and only where they stand
 * farther from the view's middle than this share of its width. */
const REAIM_MS = 400, REAIM_TRIES = 15, REAIM_SHARE = 4;
/** The frames of the members' line on a card, at most. */
const LINE_FRAMES = 120;
/** A card's line: its box, css px. */
const LINE_W = 72, LINE_H = 22;
/** The side of a cell of the icons' sheet as a card shows it, css px. */
const CARD_ICON_PX = 44;
/** The names the page shows of the baked animals (textures/animals.json), by their name in the library. */
const NAMES: Record<string, string> = {
  tortoise: 'Tortoises', squirrel: 'Squirrels', rabbit: 'Rabbits', chicken: 'Fowl', wolf: 'Wolves', hyena: 'Hyenas',
  gazelle: 'Gazelles', roe_deer: 'Roe deer', fallow_deer: 'Fallow deer', white_tail: 'White-tailed deer', red_deer: 'Red deer',
  sheep: 'Wild sheep', ibex: 'Ibex', boar: 'Boar', cow: 'Wild cattle', bison: 'Bison', wildebeest: 'Wildebeest', horse: 'Wild horses',
  grizzly: 'Bears', tiger: 'Tigers', goat: 'Wild goats', pig: 'Wild pigs', donkey: 'Wild asses', ostrich: 'Ostriches',
  red_fox: 'Red foxes', giraffe: 'Giraffes', elephant: 'Elephants', mouse: 'Mice', lizard: 'Lizards', monitor: 'Monitor lizards',
};
declare const ANIMALS: { entries: { name: string }[] };

/** The members of an animal over the island now and their mean mass, kg. */
interface Kind { animal: number; members: number; kg: number }

/** A mass in words: 30 g, 2.5 kg, 47 kg. */
function massWords(kg: number): string {
  if (kg < 1) return `${Math.round(kg * 1000)} g`;
  return `${kg < 10 ? kg.toFixed(1) : Math.round(kg)} kg`;
}

/** The kinds of animal of the cells `cells`: each slot's members split between the two animals it is drawn as. */
function animalKinds(cells: TakerCell[]): Kind[] {
  const by = new Map<number, { members: number; mass: number }>();
  for (const c of cells) {
    for (const s of c.slots) {
      const members = s.adults + s.young, kg = s.adultKg;
      const pick = members > 0 ? pickOfSlot(s) : null;
      if (!pick) continue;
      for (const [k, share] of [[pick.first, pick.share], [pick.second, 1 - pick.share]] as const) {
        if (share <= 0) continue;
        const was = by.get(k) ?? { members: 0, mass: 0 };
        by.set(k, { members: was.members + members * share, mass: was.mass + members * share * kg });
      }
    }
  }
  return [...by.entries()].map(([animal, v]) => ({ animal, members: v.members, kg: v.mass / v.members })).sort((a, b) => b.members - a.members);
}

/** The Animals panel, over the marks `marks` and the walk `walk`; `look` flies the map to a place, `realTime` sets the world's gear to
 * real time. */
export class AnimalsPanel {
  /** The members of each animal at each frame seen of this world. */
  private lines = new Map<number, number[]>();
  private kinds: Kind[] = [];
  private world: World | null = null;
  /** The herds Find goes through, nearest first, and the one it showed last. */
  private found: Herd[] = [];
  private foundAt = -1;
  /** The task that looks again at the herd the view flew to (`reaimAt`). */
  private reaim = 0;

  private readonly take: TakeMe;

  constructor(private root: HTMLElement, private marks: HerdSet, walk: WalkSource, private look: LookAt, private changed: () => void, realTime: () => void) {
    this.take = new TakeMe(root, walk, look, () => this.centre(), realTime);
    this.keep(false);
    root.querySelector('#herd-badges')!.addEventListener('click', () => { marks.badges = !marks.badges; this.keep(true); });
    root.querySelector('#herd-trails')!.addEventListener('click', () => { marks.trails = !marks.trails; this.keep(true); });
    root.querySelector('#animal-kinds')!.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-find]');
      if (b) this.find(Number(b.dataset.find));
    });
    root.querySelector('#animals-clear')!.addEventListener('click', () => { marks.chosen = -1; this.found = []; this.show(); this.changed(); });
  }

  /** Read the switches kept in the browser (`save` false), or keep them (true); then show them and tell the map. */
  private keep(save: boolean): void {
    const m = this.marks;
    try {
      if (save) localStorage.setItem(KEPT_KEY, JSON.stringify({ badges: m.badges, trails: m.trails }));
      else { const kept = JSON.parse(localStorage.getItem(KEPT_KEY) ?? '{}'); if (typeof kept.badges === 'boolean') m.badges = kept.badges; if (typeof kept.trails === 'boolean') m.trails = kept.trails; }
    } catch { /* storage blocked: the defaults, for this visit only */ }
    this.root.querySelector('#herd-badges')!.setAttribute('aria-pressed', String(m.badges));
    this.root.querySelector('#herd-trails')!.setAttribute('aria-pressed', String(m.trails));
    if (save) this.changed();
  }

  /** The takers of world `w` are now `cells` (a new frame's: the members' lines grow by one). */
  set(w: World, cells: TakerCell[]): void {
    if (w !== this.world) { this.world = w; this.lines.clear(); this.found = []; this.marks.chosen = -1; this.take.clear(); }
    this.take.hunters(cells.some(c => c.slots.some(s => s.genes.strength > 0 && s.adults + s.young >= 1 && drawnKind(s.adultKg))));
    this.kinds = animalKinds(cells);
    const seen = new Set(this.kinds.map(k => k.animal));
    for (const k of this.kinds) {
      const line = this.lines.get(k.animal) ?? [];
      line.push(k.members);
      this.lines.set(k.animal, line.slice(-LINE_FRAMES));
    }
    for (const [k, line] of this.lines) if (!seen.has(k)) { line.push(0); this.lines.set(k, line.slice(-LINE_FRAMES)); }
    this.show();
  }

  /** Fill the panel: the summary and a card of each kind. */
  show(): void {
    const total = this.kinds.reduce((a, k) => a + k.members, 0), chosen = this.marks.chosen;
    const sum = this.root.querySelector('#animals-sum')!;
    sum.textContent = this.kinds.length ? `${this.kinds.length} ${this.kinds.length === 1 ? 'kind' : 'kinds'} · ${shortCount(total)} animals` : 'No animals on the island yet.';
    const clear = this.root.querySelector<HTMLElement>('#animals-clear')!;
    clear.hidden = chosen < 0;
    clear.textContent = chosen >= 0 ? `Showing ${this.nameOf(chosen).toLowerCase()} · Clear` : '';
    this.root.querySelector('#animal-kinds')!.innerHTML = this.kinds.map(k => this.card(k)).join('');
  }

  /** The name the page shows of animal `k`. */
  private nameOf(k: number): string { const n = ANIMALS.entries[k]?.name ?? ''; return NAMES[n] ?? n; }

  /** The card of kind `k`. */
  private card(k: Kind): string {
    const colour = colourOf(k.animal), on = this.marks.chosen === k.animal, n = ANIMALS.entries.length;
    const icon = `background-image:url(animal-icons.png);background-size:${n * CARD_ICON_PX}px ${CARD_ICON_PX}px;background-position:${-k.animal * CARD_ICON_PX}px 0`;
    return `<div class="akind${on ? ' on' : ''}" style="--kc:${colour}"><div class="top"><span class="aicon" style="${icon}"></span>${this.line(k.animal, colour)}</div>`
      + `<b>${this.nameOf(k.animal)}</b><small>${shortCount(k.members)} · about ${massWords(k.kg)}</small>`
      + (drawnKind(k.kg) ? `<button type="button" data-find="${k.animal}">${on ? 'Next herd' : 'Find'}</button></div>` : '<p class="unseen">Too small to see on the map.</p></div>');
  }

  /** The line of animal `k`'s members over the frames seen, an SVG `LINE_W` x `LINE_H`. */
  private line(k: number, colour: string): string {
    const v = this.lines.get(k) ?? [];
    if (v.length < 2) return `<svg class="aline" width="${LINE_W}" height="${LINE_H}"></svg>`;
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
    const pts = v.map((m, i) => `${((i / (v.length - 1)) * (LINE_W - 4) + 2).toFixed(1)},${(LINE_H - 3 - ((m - lo) / span) * (LINE_H - 6)).toFixed(1)}`);
    const [ex, ey] = pts[pts.length - 1].split(',');
    return `<svg class="aline" width="${LINE_W}" height="${LINE_H}" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" stroke="${colour}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="${ex}" cy="${ey}" r="2.2" fill="${colour}"/></svg>`;
  }

  /** Show animal `k`: choose it, and fly to its next herd, the nearest to the view's middle first. */
  private find(k: number): void {
    const w = this.world, m = this.marks;
    if (!w) return;
    if (m.chosen !== k || !this.found.length) {
      const at = this.centre();
      const far = (d: Herd) => { const [x, y] = m.at(d); return Math.hypot(x - at[0], y - at[1]); };
      this.found = m.herds.filter(d => d.animal === k).sort((a, b) => far(a) - far(b));
      this.foundAt = -1;
      m.chosen = k;
    }
    if (!this.found.length) { this.show(); this.changed(); return; }
    this.foundAt = (this.foundAt + 1) % this.found.length;
    this.lookAtHerd(this.found[this.foundAt]);
    this.show();
    this.changed();
  }

  /** Fly the map to herd `d`, where it is now, close enough to see its animals (Find, and a tap on its mark). */
  lookAtHerd(d: Herd): void {
    if (!this.world) return;
    const wide = Math.max(2 * d.radius, d.length * HERD_LENGTHS_SHOWN), aim = this.marks.bodiesOf(d);
    schedule.cancel(this.reaim);
    this.look([aim.at], wide);
    if (!aim.made) this.reaim = schedule.after(REAIM_MS, () => this.reaimAt(d, aim.at, wide, 1));
  }

  /** The herd's squares were not read when the view flew to its bodies, so where they stand was a guess: once they are made on the ground read
   * the view flies to them again, once; not if the player moved the view away meanwhile. */
  private reaimAt(d: Herd, from: [number, number], wide: number, tries: number): void {
    const here = this.centre(), now = this.marks.bodiesOf(d);
    if (Math.hypot(here[0] - from[0], here[1] - from[1]) > wide) return;
    if (!now.made) { if (tries < REAIM_TRIES) this.reaim = schedule.after(REAIM_MS, () => this.reaimAt(d, from, wide, tries + 1)); return; }
    if (Math.hypot(now.at[0] - here[0], now.at[1] - here[1]) > wide / REAIM_SHARE) this.look([now.at], wide);
  }

  /** Where the view's middle is now, m from the map's corner (set by the page, `centre`). */
  centre: () => [number, number] = () => [0, 0];
}
