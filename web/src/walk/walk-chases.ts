// Which kills of the world's frames are played as scenes, and when (the census, roadmap 5.9), and the scenes under way: the one
// place the walk asks whether a body is in a chase (`Chases.keyOf`). A scene's ways home are laid when they are wanted, a frame at a
// time (`serve`). The world's frames say a prey member
// is killed; the page's real clock plays it (walk-chase.ts), so a chase lasts seconds whatever the world's speed. In view a scene
// starts only at a census (every `CENSUS_S` of real time), at most `SCENES_MOST` run at once, and a kill that is not played
// happens out of view: its prey fades as any member that dies does (walk-group.ts `visible`).
import type { BodyRef, MotionKey, Nav, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import type { Timetable } from './walk-timetable';
import { CENSUS_S } from './walk-census';
import { fleeTrack, homesOf, huntReachM, planChase } from './walk-chase';
import { Party, Track, placeOf, trackKey } from './walk-track';
import type { Return } from './walk-return';
import type { Budget } from './walk-budget';

/** The scenes that run at once, at most. */
const SCENES_MOST = 3;
/** A scene is dropped this long after it ends, s; a kill tried is remembered this long, s. */
const DROP_AFTER_S = 5, REMEMBER_S = 900;
/** The members that flee a danger (`flee`) are at most this many, the nearest first. */
const FLEE_MOST = 48;
/** The members of the hunter's slot about a prey that are looked among for its hunter, at most, about. */
const HUNTERS_MOST = 4096;

/** A scene under way: its kill's name (none for a flight) and the tracks of the bodies it holds. */
interface Live { id: string; tracks: Track[] }
/** The real time a scene ends (Infinity: a way home is not laid yet). */
const endOf = (s: Live): number => s.tracks.reduce((m, tr) => Math.max(m, tr.end), -Infinity);

/** The kills' scenes the page plays: the one object the walk source (walk-source.ts) is given. */
export class Chases {
  private tracks = new Map<string, Track>();
  private scenes: Live[] = [];
  private tried = new Map<string, number>();
  /** The census whose kills have all been looked at, its real time, and the steps of the look under way. */
  private looked = -Infinity;
  private making: Generator<void, void, number> | null = null;
  /** Grows when a scene starts or ends, or gives up a body: the bodies held are told by it. */
  revision = 0;
  /** The ways home still to lay (walk-return.ts). */
  private homes: Return[] = [];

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
    this.add(`flee:${t}:${from[0]}:${from[1]}`, actors.map(x => x.a.tr), homesOf(nav, actors));
  }

  private add(id: string, tracks: Track[], homes: Return[]): void {
    if (!tracks.length) return;
    for (const tr of tracks) this.tracks.set(tr.place, tr);
    this.scenes.push({ id, tracks });
    this.revision++;
    this.homes.push(...homes);
    this.homes.sort((a, b) => a.dueS - b.dueS);
  }

  /** Lay the ways home wanted at real time `t`, the soonest first, as far as the frame's `budget` has time for. */
  serve(budget: Budget, t: number): void {
    while (this.homes.length && this.homes[0].dueS <= t && budget.open()) {
      const { steps } = this.homes[0];
      budget.charge(() => steps.shift()!(t));
      if (!steps.length) this.homes.shift();
    }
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

  /** The scenes of the kills of `table`'s frame whose prey stand in the groups in view `groups` (the hunters come from the groups
   * near the prey, in view or not) that start at the next census after real time `t`, made a step at a time as far as the frame's budget
   * has time for, at most `SCENES_MOST` running. A census's kills are read until all have been looked at, then no more till the next. */
  consider(table: Timetable, groups: WalkGroup[], nav: Nav, t: number): void {
    if (!this.making) {
      if (Math.ceil(t / CENSUS_S) * CENSUS_S === this.looked) return;
      this.drop(t);
      if (this.scenes.filter(s => endOf(s) > t).length >= SCENES_MOST) return;
      this.making = this.scenesOf(table, groups, nav);
      this.making.next(t);
    }
    while (table.budget.open()) {
      if (table.budget.charge(() => this.making!.next(t)).done) { this.making = null; return; }
    }
  }

  /** The steps of `consider`, each given the real time it is done at: the plans of one group of hunters about a prey, or one scene. */
  private *scenesOf(table: Timetable, groups: WalkGroup[], nav: Nav): Generator<void, void, number> {
    let t = yield;
    for (const k of table.kills(groups)) {
      if (this.scenes.filter(s => endOf(s) > t).length >= SCENES_MOST) return;
      const square = k.sy * table.w + k.sx, prey = groups.find(g => g.square === square && g.slot === k.preyRow && k.preyRank >= g.ranks[0] && k.preyRank < g.ranks[1]);
      const id = `${square}:${k.preyRow}:${k.preyRank}`;
      if (!prey || this.tried.has(id)) continue;
      this.tried.set(id, t);
      const slots = table.cells.square(square), runOf = (row: number) => slots.find(s => s.row === row)?.sprintMs ?? 0, hunterSlot = slots.find(s => s.row === k.hunterRow);
      if (this.busy(placeOf(prey, k.preyRank), t) || runOf(k.preyRow) <= 0 || !hunterSlot) continue;
      const reach = huntReachM(hunterSlot.walkMs, hunterSlot.adultM * Math.max(...hunterSlot.shapes)), [x, y] = prey.keyOf(k.preyRank, t).p0;
      const about = table.near(hunterSlot, [x - reach, y - reach, x + reach, y + reach], HUNTERS_MOST);
      // (A group's first key plans it: one group a step.)
      for (const g of about) { g.keyOf(g.ranks[0], t); t = yield; }
      const start = Math.ceil(t / CENSUS_S) * CENSUS_S, alive = (g: WalkGroup, rank: number) => g.visible(rank, start) && !this.busy(placeOf(g, rank), t);
      const members = (g: WalkGroup, but: number): Party[] => Array.from({ length: g.ranks[1] - g.ranks[0] }, (_, i) => g.ranks[0] + i).filter(r => r !== but && alive(g, r)).map(rank => ({ group: g, rank, sprintMs: runOf(g.slot) }));
      const at = prey.keyOf(k.preyRank, start), near = (p: Party) => Math.hypot(p.group.keyOf(p.rank, start).p0[0] - at.p0[0], p.group.keyOf(p.rank, start).p0[1] - at.p0[1]);
      const hunters = about.flatMap(g => members(g, -1)).sort((a, b) => near(a) - near(b));
      if (!hunters.length || hunters[0].sprintMs <= 0) continue;
      const hunter = hunters[0];
      const plan = planChase({ nav, from: t, start, hunter, pack: members(hunter.group, hunter.rank), prey: { group: prey, rank: k.preyRank, sprintMs: runOf(k.preyRow) }, herd: members(prey, k.preyRank) });
      if (plan) this.add(id, plan.tracks, plan.homes);
      t = yield;
    }
    this.looked = Math.ceil(t / CENSUS_S) * CENSUS_S;
  }

  /** Let go the scenes that ended a while before real time `t`, and the kills tried long ago. */
  private drop(t: number): void {
    const past = (s: Live) => t > endOf(s) + DROP_AFTER_S;
    for (const s of this.scenes) if (past(s)) s.tracks.forEach(tr => { if (this.tracks.get(tr.place) === tr) this.tracks.delete(tr.place); });
    const kept = this.scenes.filter(s => !past(s));
    if (kept.length < this.scenes.length) this.revision++;
    this.scenes = kept;
    for (const [id, at] of this.tried) if (t > at + REMEMBER_S) this.tried.delete(id);
  }

  /** Whether the body at `place` is in a scene still under way at `t`. */
  private busy(place: string, t: number): boolean { return (this.tracks.get(place)?.end ?? -Infinity) > t; }
}
