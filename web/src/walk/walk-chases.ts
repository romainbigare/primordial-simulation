// Which kills of the world's frames are played as scenes, and when (the census, roadmap 5.9), and the scenes under way: the one
// place the walk asks whether a body is in a chase (`Chases.keyOf`). The world's frames say a prey member
// is killed; the page's real clock plays it (walk-chase.ts), so a chase lasts seconds whatever the world's speed. In view a scene
// starts only at a census (every `CENSUS_S` of real time), at most `SCENES_MOST` run at once, and a kill that is not played
// happens out of view: its prey fades as any member that dies does (walk-group.ts `visible`).
import type { BodyRef, MotionKey, Nav, V2 } from './walk-types';
import type { WalkGroup } from './walk-group';
import type { Timetable } from './walk-timetable';
import { CENSUS_S } from './walk-census';
import { Party, Track, fleeTrack, huntReachM, planChase, placeOf, trackKey } from './walk-chase';

/** The scenes that run at once, at most. */
const SCENES_MOST = 3;
/** A scene is dropped this long after it ends, s; a kill tried is remembered this long, s. */
const DROP_AFTER_S = 5, REMEMBER_S = 900;
/** The members that flee a danger (`flee`) are at most this many, the nearest first (each one's way back is searched for). */
const FLEE_MOST = 48;
/** The members of the hunter's slot about a prey that are looked among for its hunter, at most, about. */
const HUNTERS_MOST = 4096;

/** A scene under way: its kill's name, the real time it ends, and the bodies it holds (by `placeOf`). */
interface Live { id: string; end: number; places: string[] }

/** The kills' scenes the page plays: the one object the walk source (walk-source.ts) is given. */
export class Chases {
  private tracks = new Map<string, Track>();
  private scenes: Live[] = [];
  private tried = new Map<string, number>();

  /** The key a scene gives the body of `group`'s member `rank` at real time `t`, or none where it is in no scene. */
  keyOf(group: WalkGroup, rank: number, t: number): MotionKey | null {
    const tr = this.tracks.get(placeOf(group, rank));
    return tr ? trackKey(tr, t) : null;
  }

  /** The members `runners` (the nearest first) flee `from` a place (m from the map's corner) that a danger came to at real time `t`, as the herd of a
   * chase does (walk-chase.ts `fleeTrack`): the first `FLEE_MOST` of those that no scene holds, as one scene. */
  flee(runners: Party[], from: V2, t: number, nav: Nav): void {
    const free = runners.filter(p => !this.busy(placeOf(p.group, p.rank), t)).slice(0, FLEE_MOST);
    const tracks = free.map(p => fleeTrack(nav, p, from, t));
    for (const tr of tracks) this.tracks.set(tr.place, tr);
    if (tracks.length) this.scenes.push({ id: `flee:${t}:${from[0]}:${from[1]}`, end: Math.max(...tracks.map(tr => tr.end)), places: tracks.map(tr => tr.place) });
  }

  /** Member `rank` of `group` is in no scene any more (it died). */
  release(group: WalkGroup, rank: number): void { this.tracks.delete(placeOf(group, rank)); }

  /** The scenes held (a name of them, to tell a new layout of the bodies by). */
  layout(): string { return this.scenes.map(s => s.id).join(','); }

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
   * near the prey, in view or not) that start at the next census after real time `t`: at most one is made at a time (it costs the ways it
   * searches), and at most `SCENES_MOST` run. */
  consider(table: Timetable, groups: WalkGroup[], nav: Nav, t: number): void {
    for (const s of this.scenes) if (t > s.end + DROP_AFTER_S) s.places.forEach(p => this.tracks.delete(p));
    this.scenes = this.scenes.filter(s => t <= s.end + DROP_AFTER_S);
    for (const [id, at] of this.tried) if (t > at + REMEMBER_S) this.tried.delete(id);
    if (this.scenes.filter(s => s.end > t).length >= SCENES_MOST) return;
    const start = Math.ceil(t / CENSUS_S) * CENSUS_S, slots = table.table.bySquare;
    for (const k of table.table.kills) {
      const square = k.sy * table.w + k.sx, prey = groups.find(g => g.square === square && g.slot === k.preyRow && k.preyRank >= g.ranks[0] && k.preyRank < g.ranks[1]);
      if (!prey) continue;
      const id = `${square}:${k.preyRow}:${k.preyRank}`;
      if (this.tried.has(id)) continue;
      const runOf = (row: number) => slots.get(square)?.find(s => s.row === row)?.sprintMs ?? 0;
      const alive = (g: WalkGroup, rank: number) => g.visible(rank, start) && !this.busy(placeOf(g, rank), t);
      const members = (g: WalkGroup, but: number): Party[] => Array.from({ length: g.ranks[1] - g.ranks[0] }, (_, i) => g.ranks[0] + i).filter(r => r !== but && alive(g, r)).map(rank => ({ group: g, rank, sprintMs: runOf(g.slot) }));
      this.tried.set(id, t);
      const preyParty: Party = { group: prey, rank: k.preyRank, sprintMs: runOf(k.preyRow) };
      if (this.busy(placeOf(prey, k.preyRank), t) || preyParty.sprintMs <= 0) continue;
      const at = prey.keyOf(k.preyRank, start), near = (p: Party) => Math.hypot(p.group.keyOf(p.rank, start).p0[0] - at.p0[0], p.group.keyOf(p.rank, start).p0[1] - at.p0[1]);
      const hunterSlot = slots.get(square)?.find(s => s.row === k.hunterRow);
      if (!hunterSlot) continue;
      const reach = huntReachM(hunterSlot.walkMs, hunterSlot.adultM * Math.max(...hunterSlot.shapes)), [x, y] = at.p0;
      const hunters = table.near(hunterSlot, [x - reach, y - reach, x + reach, y + reach], HUNTERS_MOST).flatMap(g => members(g, -1)).sort((a, b) => near(a) - near(b));
      if (!hunters.length || hunters[0].sprintMs <= 0) continue;
      const hunter = hunters[0], friends = members(hunter.group, hunter.rank);
      const plan = planChase({ nav, from: t, start, hunter, pack: friends, prey: preyParty, herd: members(prey, k.preyRank) });
      if (!plan) continue;
      for (const tr of plan.tracks) this.tracks.set(tr.place, tr);
      this.scenes.push({ id, end: Math.max(...plan.tracks.map(tr => tr.end)), places: plan.tracks.map(tr => tr.place) });
      return;
    }
  }

  /** Whether the body at `place` is in a scene still under way at `t`. */
  private busy(place: string, t: number): boolean { return (this.tracks.get(place)?.end ?? -Infinity) > t; }
}
