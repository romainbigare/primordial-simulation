// What god mode (god.ts) and the live world (live.ts) say to each other, and what a tool of god mode is
// (god-tools.ts): the core's answers about a place, a brush and a stroke's settling; the worker's side of the tools; a
// tool, its setting, and the classes and categories that hold the tools; what the page gives god mode; and where along
// a stroke's path a tool paints.
import type { FloodCourse } from './flood-course';
import type { IconName } from './icons';
import type { RunUp, WaveAim } from './god-wave';
import type { Cue } from './sound-cues';
import type { BlowAsk, BlowPorts } from './blow-types';

/** What the core says of the cell under a place (wasm/src/edit/reads.rs `probe`): the cell, its edges in squares (west,
 * north, east, south), its land (m²), its patches, whether heat added there lights it ("yes", or the core's reason),
 * and the way to the nearest open low ground, squares east and south (null: none). */
export interface Probe { cell: number; bounds: [number, number, number, number]; land: number; patches: number; fire: string; low: [number, number] | null }
/** A starting kind the world's plan places (wasm/src/edit/reads.rs `kinds`): its row and the core's name. */
export interface StartKind { row: number; name: string }
/** What a brush did (wasm/src/edit/reads.rs `brush`), as god mode reads it: of a planting, each cell newly under it, the share
 * of it under the brush, whether each of its edits was made and the core's reason where not; of heat, each cell under
 * it, its share, how much of the heat that lights its remains it holds (`progress`, 0 to 1) and why none would light.
 * (A brush of the ground, or a lake, answers no cells.) And whether it changed the world, and of a lake not dug, why
 * (`why`, core `Undug`; '' or none where there is nothing to say). */
export interface Brushed {
  cells: { cell: number; share: number; done?: boolean[]; progress?: number; why: string }[]; changed: boolean; why?: string;
  /** Of an impact: whether each of its places lay under standing liquid; and where the world settled after it, the
   * cells the flames reached and when (as `Settled.burnt`) and the squares in them. */
  afloat?: boolean[]; burnt?: [number, number][]; slain?: Slain[]; squares?: number[];
}
/** The reasons of a lake not dug (core `Undug`) that have words of their own: liquid stands there already, and the
 * ground falls to the open sea, so none would stay. */
export const OPEN = 'Open', DRAINS = 'Drains';
/** The reason god mode gives a tool (`GodTool.reason`) where a paint whose cells hold no reason changed nothing. */
export const UNCHANGED = 'Unchanged';
/** The reason god mode gives a tool (`GodTool.reason`) whose stroke added the most it may (`GodTool.strokeMost`). */
export const AT_MOST = 'AtMost';
/** The reason a swipe gave (`GodTool.reason`) when the finger was lifted where it came down: it did nothing. */
export const NO_SWIPE = 'NoSwipe';
/** The reason of a wave whose sea lies beyond the reach of its run-up (`Editor.runUp` answers none). */
export const TOO_FAR = 'TooFar';
/** The members of one group of the takers of a cell that edits or their flames killed (core `fauna::TakerSlain`): the
 * cell, the group (its slot's adults from 0, its young from 8: the slot is the group mod 8), the starting kind of its
 * slot, how many died (a real count), the cause, and where their bodies lie if not in their cell (a flood's wrack, a flick's landing), in squares from the map's
 * north-west corner (null: they lie in their cell). */
export interface Slain { cell: number; group: number; root: number; members: number; cause: 'broken' | 'flame' | 'drowned' | 'crushed'; lies: [number, number] | null }
/** What a stroke's settling did (wasm/src/edit/settle.rs `settle`): each cell the flames of its strikes reached, and when, s
 * after the strike, and the squares whose centre lies in one of them; of its planting, why it placed nothing ('' where
 * it placed some, or there was none), the ground it planted, m², and the share of what that ground holds for roots its
 * roots held last month (null: no month ran there yet); whether the stroke can be undone (it changed the world); and
 * the open water it filled with ground, m²; and the takers its edits and their flames killed since the last settling
 * (`slain`). */
export interface Settled {
  burnt: [number, number][]; slain: Slain[]; squares: number[]; unplanted: string; unrained: string; planted: number; roots: number | null; undo: boolean; filled: number;
}
/** The worker's side of the tools (live.ts `Live`): ask what lies under a place, how far a wave runs up the land there
 * (the core's rule, `RunUp`), how high the wave of a crater of a radius is, paint at one or more places (each its x and y
 * in squares and its amount) in one message, end a stroke, and undo the last. */
export interface Editor {
  probe(x: number, y: number, answer: (p: Probe) => void): void;
  /** The height, m, of the wave a crater of radius `craterM` m raises in standing liquid, by the core's rule (wasm/src/edit/reads.rs `splash_height`). */
  splashHeight(craterM: number, answer: (heightM: number) => void): void;
  runUp(x: number, y: number, radiusM: number, heightM: number, tool: number, answer: (r: RunUp | null) => void): void; aimWave(x: number, y: number, radiusM: number, heightM: number, tool: number, answer: (a: WaveAim | null) => void): void; brush(tool: number, stamps: [number, number, number][], radius: number, row: number): void;
  /** A blow of Stomp or Flick: the core lays its mark and kills the takers it names (answered as a brush is, `Brushed.slain`). */
  blow(ask: BlowAsk): void;
  /** Settle what the edits of the stroke under way start, the stroke going on (a fire lit while its event goes on;
   * answered as a brush is, with `burnt` and `squares`). */
  settleWithin(): void;
  settle(): void; undo(): void;
}

/** A tool of god mode. It stands in a category of a class (`GodClass`); a new tool is one more entry there. */
export interface GodTool {
  /** Its icon, its name, its picture (`god/<pic>.jpg` beside the page), and its colour on the map. */
  icon: IconName; label: string; pic: string; ink: string;
  /** What it does, in a few words (its row in the list); how to use it with a mouse, in a short line; and its big
   * button's words on a phone (`GodPage.aim`). */
  about: string; hint: string; verb: string;
  /** The core's brush tool it paints with (wasm/src/tool.rs `Tool`; -1: it paints none, a blow asks the core its own way), and the starting kind it places (-1: none). */
  code: number; row(): number;
  /** How its stroke runs (`Run`; god-run.ts holds what each kind does). */
  run: Run;
  /** How a touch acts on the map with it: `finger`, the finger itself acts (a tap at its lift, a swipe while it moves), and two fingers move the map;
   * `sight`, as a brush (a phone's finger moves the map and the big button acts at the sight). */
  touch: 'finger' | 'sight';
  /** How to use it with a finger, where that differs from `hint`. */
  touchHint?: string;
  /** Whether its stroke settles only once the brush rested `SHAPE_REST_MS` after it was let go (events.ts): a stroke of it
   * begun before then goes on as the same stroke of the core (they share one undo), so the world settles once, not at
   * each lift of the brush. */
  rests?: boolean;
  /** Whether what it does is made when its stroke ends (a planting): the brush's trail is drawn till then. */
  trails?: boolean;
  /** The least radius of its brush, m, and in the terrain's samples, which the world's spacing makes metres: the greater
   * of the two holds (none: the smallest of the sizes). */
  least?: number;
  leastSamples?: number;
  /** Why it cannot act at the place the core answered about (null: none yet), or ''. */
  why(p: Probe | null): string;
  /** The core's reason a cell was not edited (`Brushed`), in plain words; of `UNCHANGED`, why a paint that names no
   * cell's reason changed nothing. */
  reason(why: string): string;
  /** Its own setting besides the brush's size, as it stands now. */
  setting?(): GodSetting;
}

/** How a stroke of a tool runs: one kind each, and a new tool takes one of them (god-run.ts `DRIVERS`). */
export type Run = HeldRun | OnceRun | DragRun | WavesRun | ShowerRun | BlowRun;
/** A tool that paints at each of the page's frames while the pointer is down, held still or not, once the core answered its
 * last paint (by what the time since then adds): Raise, Lower, Fire, Flood. */
export interface HeldRun {
  kind: 'held';
  /** What it adds at the centre of a brush of radius `radius` m each second it is held, in its core tool's unit (m of
   * ground, up or down where less than 0; J/m² of heat; m of rain). */
  rate(radius: number): number;
  /** A stroke of it adds at least what a hold this long adds, s, so a tap shows; none: a tap does nothing (it begins
   * to paint once held `HOLD_MS`, god-run.ts). */
  tapS?: number;
  /** The most time one paint of it covers, s (none: all the time since its last paint): what the core does for a
   * paint grows with the time it covers, so a slow frame or a slow computer slows the tool, never the brush. */
  mostS?: number;
  /** Whether a paint of it lays its amount along the brush's path since its last paint (`along`), so a fast drag
   * leaves an unbroken trace; else all of it where the brush is. */
  follows?: boolean;
  /** The most one stroke of it adds at the centre of a brush of radius `radius` m, in its core tool's unit (none: no
   * limit): past it the stroke paints no more, and says so (`reason` of `AT_MOST`). */
  strokeMost?(radius: number): number;
  /** The time over which its rate doubles while it is held, s (none: it stays), and the most times it doubles. */
  doubling?: number; doublings?: number;
  /** Whether what it starts runs on its own once it took (a fire): its stroke ends as soon as a cell lights; and its
   * brush is drawn as its rim alone, so the ground under it shows as it burns. */
  settlesLit?: boolean;
  /** Whether it brings a storm over the brush while held (storm.ts `Storm`: cloud, rain, lightning); the core lays the
   * deluge with its `rate`. Its brush is drawn as its rim alone. */
  storm?: boolean;
}
/** A tool that makes one thing where its stroke begins, of `amount()` (m of a lake's depth): Lake. */
export interface OnceRun { kind: 'once'; amount(): number }
/** A tool that paints where the brush moves, once the core answered the last paint, and makes its edit when the stroke
 * ends: Plants. */
export interface DragRun { kind: 'drag' }
/** A tap requests one wave. Holding requests another every `every` ms, each `amount()` m high. Each wave rolls in
 * for that interval on the scene clock once its shore is known, even if the player has released the brush.
 * Its brush is drawn as its rim alone, so the waves show. */
export interface WavesRun { kind: 'waves'; amount(): number; every: number }
/** A tool that rains bodies from the sky under the brush while held (meteor.ts `Shower`), each landing a crater; its brush
 * is drawn as its rim alone. `surge`: the core's brush tool that floods the shores where a body strikes liquid
 * (wasm/src/tool.rs `RingSurge`): Meteor shower. */
export interface ShowerRun { kind: 'shower'; surge: number }

/** A tool that strikes once, small: a tap (`gesture` 'tap': Stomp, a boot that comes down where the press is let go) or a swipe
 * ('swipe': Flick, a fingertip that sweeps where the pointer goes, while it goes there). A tap acts when its press is let go,
 * and held still it grows (god.ts). `sizeM(grown)`: the size of what strikes, `grown` sizes above the one set, no further than
 * the largest, m (a boot's sole's length; a fingertip's width). What it does is a moment of its own (blow.ts) and no brush shows: only its shadow
 * lies where it will strike. */
export interface BlowRun { kind: 'blow'; gesture: 'tap' | 'swipe'; sizeM(grown?: number): number }

/** The held kind of tool `t` (none: another kind). */
export const heldOf = (t: GodTool): HeldRun | null => (t.run.kind === 'held' ? t.run : null);
/** The blow kind of tool `t` (none: another kind): it has no brush, only the shadow of what strikes. */
export const blowOf = (t: GodTool): BlowRun | null => (t.run.kind === 'blow' ? t.run : null);
/** The amount tool `t` paints once, or in each wave (none: it paints by its rate or not at all). */
export const amountOf = (t: GodTool): (() => number) | undefined => (t.run.kind === 'once' || t.run.kind === 'waves' ? t.run.amount : undefined);
/** Whether the brush of tool `t` is drawn as its rim alone (what the tool does shows under it). */
export const rimOnly = (t: GodTool): boolean => t.run.kind === 'waves' || t.run.kind === 'shower' || (t.run.kind === 'held' && (t.run.settlesLit === true || t.run.storm === true));
/** A setting of a tool: its name, its choices, the one on, and what picks one. Its choices are drawn as `look` says:
 * cuts through the ground, each deeper than the one before (`depth`), a sole each longer than the one before (`sole`), or each its own picture (`picture`). */
export interface GodSetting {
  name: string; look: 'depth' | 'picture' | 'sole'; on: number; pick(i: number): void;
  /** Each choice's short name, the line that says more of it, and its picture (`god/<pic>.jpg`, of `picture`). */
  choices: { label: string; title: string; pic?: string }[];
}
/** A tool to come: its name and picture; its row shows, and cannot be picked. */
export interface SoonTool { soon: true; label: string; pic: string; about: string }
/** A category of tools: its name, its icon and its tools. */
export interface GodCategory { label: string; icon: IconName; tools: (GodTool | SoonTool)[] }
/** A class of god mode's tools (a part of the list): its name, its icon and its categories. */
export interface GodClass { label: string; icon: IconName; categories: GodCategory[] }
/** What the page gives god mode: the box of the big button held for a stroke (a phone's), and its panel; the map drawn anew; that a tool is in the hand or put
 * away (the world runs at real time at most while one is); that a stroke holds the world (from its first message to its
 * settling); that god mode is done; an event's result line; the side of a square, m; the squares a stroke burnt (`Settled`), where it struck
 * (squares) and where its heat lit the ground, m (god-fire.ts `litSites`, the most lit first), and how far about those
 * places the ground itself is hot, m (front.ts `burnt`); on a phone the
 * place at the sight in the middle of the map, squares (null: the brush is under the pointer); and which samples the
 * world holds and which the ground in view shows. */
export interface GodPage {
  holdBox: HTMLElement; panel: HTMLElement;
  redraw(): void; toolOn(on: boolean): void; held(on: boolean): void; close(): void; squareM(): number; sampleM(): number; burnt(squares: number[], strike: [number, number], lit: [number, number][], hot?: number): void;
  wind(at: [number, number]): [number, number];
  aim(): [number, number] | null;
  /** Record how long the world takes to locate a wave. */
  waveReply(stroke: number, ms: number, status: 'launched' | 'unreachable' | 'cancelled'): void;
  /** Make the programs a tool of run `run` may draw with, when it is picked: none waits for one at its first use. */
  warmTool(run: Run): void;
  /** What the map's layers over it show changed (the aim, the brush): the map is composed again. */
  wake(): void;
  /** The core's course of the flood the waves and the storm bring (flood-course.ts). */
  course: FloodCourse;
  /** The version of the live world's samples, and the version the ground in view is made of (`Land::told`). */
  ground(): [number, number];
  /** Whether a burn of a stroke is about to play on the map or plays now (fire.ts `playing`). */
  burning(): boolean;
  /** Whether the square at `at` (squares) is land (not the sea's). */
  landAt(at: [number, number]): boolean;
  /** The takers a stroke (its number) killed, by the core's records (`Slain`), and a body of the stroke that struck the ground at `at` (m
   * from the map's corner) with a crater of radius `craterM`, m: the page draws their bodies (source-slain.ts). The stroke was undone. */
  slain(records: Slain[], stroke: number): void;
  struck(at: [number, number], craterM: number): void;
  undid(stroke: number): void;
  /** A strike of an event sounds (sound-cues.ts), and the strikes still sounding stop (an event cut short or undone). */
  heard(cue: Cue): void;
  hush(): void;
  /** Show the line of an event's result ('': take it away). */
  told(line: string): void;
  /** A stroke began (`began`) or ended at `at` (squares), with its tool and the brush's radius, m (the debug log). */
  stroked(began: boolean, at: [number, number], tool: string, radiusM: number): void;
  /** What a blow of Stomp or Flick asks of the walk and the bodies (blow-types.ts). */
  blow: BlowPorts;
}

/** The places of a paint of `amount` along a brush's path through `points` (squares) since its last paint: evenly along
 * it, as few as keep them no more than `apart` squares apart (one, at the path's end, where it did not move), each with
 * its share of the amount. */
export function along(points: [number, number][], apart: number, amount: number): [number, number, number][] {
  const legs = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  const length = legs.reduce((a, b) => a + b, 0), n = Math.max(1, Math.ceil(length / apart));
  const out: [number, number, number][] = [];
  for (let s = 1, leg = 0, walked = 0; s <= n; s++) {
    const want = (length * s) / n;
    while (leg < legs.length - 1 && walked + legs[leg] < want) walked += legs[leg++];
    const f = legs[leg] > 0 ? Math.min((want - walked) / legs[leg], 1) : 1, [a, b] = [points[leg], points[leg + 1]];
    out.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), amount / n]);
  }
  return out;
}
