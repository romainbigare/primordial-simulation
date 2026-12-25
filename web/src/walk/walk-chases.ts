// Which kills of the world's frames are played as stories, and the stories under way: the one place the walk asks whether a body is in
// one (`Chases.keyOf`). A kill is one story on the page's real clock, its stalk, chase and meal (walk-chase.ts), and the page may join it
// at any point. What happens is a function of the kill, the ground and the clock, never of the view or of when the page looked: its
// start is drawn over the month of real time after its month's list came, or is at once where the player asks to see it (`wished`), its hunter is the one the counts give (kills.ts), and its prey is
// the member of the prey's slot nearest that hunter at the start. A story's ways home are laid when they are wanted, a frame at a time
// (`serve`).
import type { BodyRef, MotionKey, Nav, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import type { Timetable } from './walk-timetable';
import type { KillScene, SquareSlot } from '../herd-cells';
import { CENSUS_S } from './walk-census';
import { MONTH_MS } from '../gear-law';
import { unit, seedOf } from '../seed';
import { EAT_MOST_S, STALK_MOST_S, CHASE_MOST_S, fleeTrack, homesOf, huntReachM, planChase } from './walk-chase';
import type { Fallen } from './walk-meal';
import { Party, Track, placeOf, keyPlace, trackKey, whereIs } from './walk-track';
import type { Return } from './walk-return';
import type { Budget } from './walk-budget';

/** The stories that run before their meal (each needs searches of the ground), at most, and those at their meal. */
const STALKS_MOST = 3, MEALS_MOST = 12;
/** A story under way is shown to the player who asks for a hunt only while its hunter's charge is at least this far off, s: a view flown
 * to later is left by the chase as it comes. */
const HUNT_LEFT_S = 10;
/** A month of real time, s: the starts of a month's kills are drawn over it. */
const MONTH_S = MONTH_MS / 1000;
/** A scene is dropped this long after it ends, s; a kill tried is remembered this long, s. */
const DROP_AFTER_S = 5, REMEMBER_S = 900;
/** The members that flee a danger (`flee`) are at most this many, the nearest first. */
const FLEE_MOST = 48;
/** The members of the prey's slot about a hunter that are looked among for its prey, at most, about. */
const PREY_MOST = 4096;
/** The stream of the draws of a story's start. */
const START_STREAM = 210;

/** A story under way: its kill's name (none for a flight), the tracks of the bodies it holds, the real times it begins, its hunter charges, is at the
 * body and leaves it (-Infinity: a flight), the hunter (a flight: none) and the member caught, its ways home and the fall of its prey. */
interface Live { id: string; tracks: Track[]; startS: number; chargeS: number; mealS: number; eatEndS: number; hunter: Party | null; prey: Party | null; homes: Return[]; fallen: Fallen | null }
/** A hunt to look at: its story's name; where its hunter and prey are at real time `t`, m from the map's corner (null: the story is let
 * go); their lengths, m, and the hunter's sprint, m/s. */
export interface Hunt { id: string; at(t: number): [V2, V2] | null; hunterM: number; preyM: number; hunterMs: number }
/** A kill with its hunter and prey named: what a story is planned from. */
interface Cast { id: string; hunter: Party; prey: Party; startS: number; awayM: number }
/** The real time a scene ends (Infinity: a way home is not laid yet). The track of a member caught, the one that is `early`, has no
 * end of its own. */
const endOf = (s: Live): number => s.tracks.reduce((m, tr) => (tr.early ? m : Math.max(m, tr.end)), -Infinity);
const apartOf = (a: V2, b: V2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** The name of the kill `k` in a map `w` squares across. */
const idOf = (w: number, k: KillScene): string => `${k.month}:${k.sy * w + k.sx}:${k.hunterRow}:${k.n}`;
/** The real time the story of the kill `k` begins, a census's: a few seconds after its list came, and a drawn share of a month on. */
const startOf = (k: KillScene): number => Math.ceil((k.atS + CENSUS_S + unit(seedOf(k.sx, k.sy, k.hunterRow, k.month, k.n), START_STREAM) * MONTH_S) / CENSUS_S) * CENSUS_S;

/** The kills' stories the page plays: the one object the walk source (walk-source.ts) is given. */
export class Chases {
  private tracks = new Map<string, Track>();
  private scenes: Live[] = [];
  private tried = new Map<string, number>();
  /** The kills whose story was told (their prey is caught in it, so none is told twice). */
  private told = new Set<string>();
  private making: Generator<void, void, number> | null = null;
  /** The prey of the stories that have not been handed to the bodies that lie (`takeFallen`). */
  private fallen: Fallen[] = [];
  /** Grows when a scene starts or ends, or gives up a body: the bodies held are told by it. */
  revision = 0;
  /** The ways home still to lay (walk-return.ts), with the real time each was made. */
  private homes: (Return & { madeS: number })[] = [];

  /** All is let go (a new world). */
  clear(): void {
    this.tracks.clear(); this.tried.clear(); this.told.clear(); this.scenes = []; this.homes = []; this.fallen = []; this.making = null;
    this.revision++;
  }

  /** The key a scene gives the body of `group`'s member `rank` at real time `t`, or none where it is in no scene. */
  keyOf(group: WalkGroup, rank: number, t: number): MotionKey | null {
    const tr = this.tracks.get(placeOf(group, rank));
    return tr ? trackKey(tr, t) : null;
  }

  /** The members `runners` (the nearest first) flee `from` a place (m from the map's corner) that a danger came to at real time `t`, as the herd of a
   * chase does (walk-chase.ts `fleeTrack`): the first `FLEE_MOST` of those that no scene holds, as one scene. */
  flee(runners: Party[], from: V2, t: number, nav: Nav): void {
    const free = runners.filter(p => !this.busy(placeOf(p.group, p.rank), t)).slice(0, FLEE_MOST);
    const actors = free.map(p => ({ p, a: fleeTrack(nav, p, from, t) }));
    this.add({ id: `flee:${t}:${from[0]}:${from[1]}`, tracks: actors.map(x => x.a.tr), startS: t, chargeS: -Infinity, mealS: -Infinity, eatEndS: -Infinity, hunter: null, prey: null, homes: [], fallen: null }, homesOf(nav, actors), t);
  }

  private add(scene: Live, homes: Return[], t: number): void {
    if (!scene.tracks.length) return;
    for (const tr of scene.tracks) this.tracks.set(tr.place, tr);
    scene.homes = homes.map(h => ({ ...h, madeS: t }));
    this.scenes.push(scene);
    this.revision++;
    this.homes.push(...(scene.homes as (Return & { madeS: number })[]));
    this.homes.sort((a, b) => a.dueS - b.dueS);
  }

  /** Lay the ways home wanted at real time `t`, the soonest first, as far as the frame's `budget` has time for. A story joined after a way
   * was wanted has it laid as of then, as one watched from its start had. */
  serve(budget: Budget, t: number): void {
    while (this.homes.length && this.homes[0].dueS <= t && budget.open()) {
      const home = this.homes[0];
      budget.charge(() => home.steps.shift()!(home.madeS > home.dueS ? home.dueS : t));
      if (!home.steps.length) this.homes.shift();
    }
  }

  /** The prey that have fallen by real time `t`, each given once: from then it is a body that lies (source-slain.ts). */
  takeFallen(t: number): Fallen[] {
    const down = this.fallen.filter(f => f.atS <= t);
    if (down.length) this.fallen = this.fallen.filter(f => f.atS > t);
    return down;
  }

  /** Member `rank` of `group` is in no scene any more (it died). */
  release(group: WalkGroup, rank: number): void { if (this.tracks.delete(placeOf(group, rank))) this.revision++; }

  /** Whether the body at `place` is held by a scene (not by its group): the scene gives its key from when it starts to when it is dropped. */
  holds(place: string): boolean { return this.tracks.has(place); }

  /** Whether some scene holds a body (it is drawn wherever it stands, whether or not a group of the timetable is in view). */
  any(): boolean { return this.tracks.size > 0; }

  /** The bodies the scenes hold, each with what asks its key: a scene's while it lasts, else its group's timetable's (a body that
   * walks in from out of view, or whose frame's census holds it no more, is no member listed with its group). */
  bodies(): BodyRef[] {
    return [...this.tracks.values()].map(tr => ({
      rank: tr.rank,
      group: { keyOf: (_rank: number, t: number) => trackKey(tr, t) ?? tr.group.keyOf(tr.rank, t), changing: () => true },
    }));
  }

  /** Make the stories of the kills of `table`'s cells of the groups in view `groups` that are not tried yet, a step at a time as far as the
   * frame's budget has time for, at real time `t`; `mid`: the middle of the view, m from the map's corner. */
  consider(table: Timetable, groups: readonly WalkGroup[], nav: Nav, t: number, mid: V2): void {
    this.drop(t);
    if (!this.making) {
      const fresh = table.kills(groups).filter(k => !this.tried.has(idOf(table.w, k)) && table.readable(k.sx, k.sy));
      if (!fresh.length) return;
      this.making = this.storiesOf(table, fresh, nav, mid);
      this.making.next(t);
    }
    while (table.budget.open()) {
      if (table.budget.charge(() => this.making!.next(t)).done) { this.making = null; return; }
    }
  }

  /** The hunt the player asked for (walk-seek.ts): of `kills`, the best first, the first that runs well before its charge or can be told now, its
   * story begun at once; `not` names one to pass over. Each step is given the real time it is done at, and yields true while it waits for
   * the ground of a kill's square. None: no kill can be a scene now. */
  *wished(table: Timetable, kills: readonly KillScene[], nav: Nav, not: string): Generator<boolean | void, Hunt | null, number> {
    let t = yield;
    for (const k of kills) {
      const id = idOf(table.w, k), on = this.scenes.find(s => s.id === id);
      if (id === not) continue;
      // (A story told that has not begun is told again, now.)
      if (on && on.startS > t) this.forget(on);
      else if (on && t <= on.chargeS - HUNT_LEFT_S) return this.huntOf(on);
      else if (this.told.has(id)) continue;
      while (!table.readable(k.sx, k.sy)) t = yield true;
      const c = yield* this.castOf(table, k, t, t, new Set());
      if (!c) continue;
      t = yield;
      const story = this.tell({ ...c, id, awayM: 0 }, nav, t, true);
      if (story) { this.tried.set(id, t); return this.huntOf(story); }
    }
    return null;
  }

  /** The story `s` as a hunt to look at. */
  private huntOf(s: Live): Hunt {
    const hunter = s.hunter!, prey = s.prey!;
    const at = (p: Party, t: number): V2 => { const key = this.keyOf(p.group, p.rank, t); return key ? keyPlace(key, t) : whereIs(p, t); };
    // (A prey that has fallen lies where it fell: its group is where it was no more.)
    const lies = (t: number): V2 | null => (s.fallen && t >= s.fallen.atS ? [s.fallen.x, s.fallen.y] : null);
    return { id: s.id, at: t => (this.scenes.includes(s) ? [at(hunter, t), lies(t) ?? at(prey, t)] : null), hunterM: hunter.group.spec.adultM, preyM: prey.group.spec.adultM, hunterMs: hunter.sprintMs };
  }

  /** Let a story that has not begun go, its kill free to be told again. */
  private forget(s: Live): void {
    s.tracks.forEach(tr => { if (this.tracks.get(tr.place) === tr) this.tracks.delete(tr.place); });
    this.scenes = this.scenes.filter(x => x !== s);
    this.homes = this.homes.filter(h => !s.homes.includes(h));
    this.fallen = this.fallen.filter(f => f !== s.fallen);
    this.told.delete(s.id);
    this.revision++;
  }

  /** The steps of `consider`, each given the real time it is done at. The kills are cast in the order of their data, so which hunter has
   * which does not hang on the view; they are then planned the largest prey first, then the nearest to the middle of the view. */
  private *storiesOf(table: Timetable, kills: KillScene[], nav: Nav, mid: V2): Generator<void, void, number> {
    let t = yield;
    const cast: Cast[] = [], claimed = new Set<string>();
    for (const k of [...kills].sort((a, b) => a.month - b.month || a.sy - b.sy || a.sx - b.sx || a.n - b.n)) {
      const id = idOf(table.w, k), startS = startOf(k);
      this.tried.set(id, t);
      // (A story long over is not made.)
      if (startS + STALK_MOST_S + CHASE_MOST_S + EAT_MOST_S <= t) continue;
      const c = yield* this.castOf(table, k, startS, t, claimed);
      if (!c) continue;
      claimed.add(placeOf(c.hunter.group, c.hunter.rank)).add(placeOf(c.prey.group, c.prey.rank));
      cast.push({ id, ...c, awayM: apartOf(whereIs(c.prey, startS), mid) });
    }
    cast.sort((a, b) => b.prey.group.body.kg - a.prey.group.body.kg || a.awayM - b.awayM);
    for (const c of cast) {
      t = yield;
      if (this.busy(placeOf(c.hunter.group, c.hunter.rank), t) || this.busy(placeOf(c.prey.group, c.prey.rank), t)) continue;
      this.tell(c, nav, t);
    }
  }

  /** Who is in the story of the kill `k` that begins at `startS`: the hunter the counts name, and the member of the prey's slot nearest
   * it then that it can reach (none where either is not drawn or no prey is near). A step for each group looked at. */
  private *castOf(table: Timetable, k: KillScene, startS: number, now: number, claimed: Set<string>): Generator<void, Omit<Cast, 'id' | 'awayM'> | null, number> {
    const slots = table.cells.square(k.sy * table.w + k.sx), bySlot = (row: number) => slots.find(s => s.row === row);
    const hunterSlot = bySlot(k.hunterRow), preySlot = bySlot(k.preyRow);
    if (!hunterSlot || !preySlot || hunterSlot.sprintMs <= 0 || preySlot.sprintMs <= 0) return null;
    const group = table.groupOfRank(hunterSlot, k.hunterRank);
    if (!group || !group.visible(k.hunterRank, now)) return null;
    const hunter: Party = { group, rank: k.hunterRank, sprintMs: hunterSlot.sprintMs };
    const place = placeOf(group, hunter.rank);
    if (claimed.has(place) || this.busy(place, now)) return null;
    // (A group's first key plans it: one group a step.)
    group.keyOf(hunter.rank, startS);
    now = yield;
    const prey = yield* this.preyNear(table, preySlot, whereIs(hunter, startS), huntReachM(hunterSlot.walkMs, hunterSlot.sprintMs, preySlot.sprintMs, hunterSlot.adultM * Math.max(...hunterSlot.shapes)), k.preyStood, startS, now, claimed);
    return prey && { hunter, prey, startS };
  }

  /** The member of slot `s` (of the first `stood` of its square) nearest `at` at real time `atS`, within `reachM` m, that is drawn and free. */
  private *preyNear(table: Timetable, s: SquareSlot, at: V2, reachM: number, stood: number, atS: number, now: number, claimed: Set<string>): Generator<void, Party | null, number> {
    const groups = table.near(s, [at[0] - reachM, at[1] - reachM, at[0] + reachM, at[1] + reachM], PREY_MOST);
    const least = (g: WalkGroup) => apartOf(g.home, at) - g.roamM;
    let best: Party | null = null, far = reachM;
    for (const g of groups.sort((a, b) => apartOf(a.home, at) - apartOf(b.home, at))) {
      if (least(g) > far) continue;
      g.keyOf(g.ranks[0], atS);
      now = yield;
      for (let rank = g.ranks[0]; rank < Math.min(g.ranks[1], stood); rank++) {
        const place = placeOf(g, rank);
        if (!g.visible(rank, now) || claimed.has(place) || this.busy(place, now)) continue;
        const d = apartOf(whereIs({ group: g, rank, sprintMs: 0 }, atS), at);
        if (d <= far) { far = d; best = { group: g, rank, sprintMs: s.sprintMs }; }
      }
    }
    return best;
  }

  /** Plan the story of cast `c` and hold it, where it is still running at real time `t` and there is room for it (a story `wished` for is
   * told whatever runs); the story held, or none. */
  private tell(c: Cast, nav: Nav, t: number, wished = false): Live | null {
    if (this.told.has(c.id)) return null;
    const members = (p: Party): Party[] => Array.from({ length: p.group.ranks[1] - p.group.ranks[0] }, (_, i) => ({ ...p, rank: p.group.ranks[0] + i }))
      .filter(m => m.rank !== p.rank && m.group.visible(m.rank, t) && !this.busy(placeOf(m.group, m.rank), t));
    if (!wished && this.running(t, true) >= STALKS_MOST && this.running(t, false) >= MEALS_MOST) return null;
    const plan = planChase({ nav, from: Math.min(t, c.startS), start: c.startS, hunter: c.hunter, pack: members(c.hunter), prey: c.prey, herd: members(c.prey) });
    if (!plan || plan.eatEndS <= t) return null;
    const before = t < plan.mealS;
    if (!wished && this.running(t, before) >= (before ? STALKS_MOST : MEALS_MOST)) return null;
    const story: Live = { id: c.id, tracks: plan.tracks, startS: c.startS, chargeS: plan.chargeS, mealS: plan.mealS, eatEndS: plan.eatEndS, hunter: c.hunter, prey: c.prey, homes: [], fallen: plan.fallen };
    this.add(story, plan.homes, t);
    this.told.add(c.id);
    this.fallen.push(plan.fallen);
    return story;
  }

  /** The stories under way at `t` that are (`before`) on their way to the body, else at their meal. */
  private running(t: number, before: boolean): number { return this.scenes.filter(s => t < s.eatEndS && (t < s.mealS) === before).length; }

  /** Let go the scenes that ended a while before real time `t`, and the kills tried long ago. A member caught that its group's count
   * still holds is born again. */
  private drop(t: number): void {
    const past = (s: Live) => t > endOf(s) + DROP_AFTER_S;
    const gone = this.scenes.filter(past);
    for (const s of gone) {
      s.tracks.forEach(tr => { if (this.tracks.get(tr.place) === tr) this.tracks.delete(tr.place); });
      if (s.prey) s.prey.group.census.born(s.prey.rank - s.prey.group.ranks[0], t);
    }
    if (gone.length) { this.scenes = this.scenes.filter(s => !past(s)); this.revision++; }
    for (const [id, at] of this.tried) if (t > at + REMEMBER_S) { this.tried.delete(id); this.told.delete(id); }
  }

  /** Whether the body at `place` is in a scene still under way at `t`. */
  private busy(place: string, t: number): boolean { return (this.tracks.get(place)?.end ?? -Infinity) > t; }
}
