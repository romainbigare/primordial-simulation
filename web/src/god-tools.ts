// The tools of god mode (god-types.ts `GodTool`) and the classes and categories that hold them, as the page shows them
// (god-list.ts); the tools to come stand among them as rows that cannot be picked. Each tool paints with the round brush
// (wasm/src/edit/reads.rs `brush`): Raise and Lower land move the ground under it while held, the faster the larger the
// brush, along the brush's path, the map showing the new ground at each of the page's frames, and the world builds its
// samples and settles its liquid over the new ground once the brush rested after the stroke (`settle`); Lake digs
// a basin under it at once, its floor a chosen depth under the lowest point of the brush's rim (or under the level of a
// lake it reaches, which grows over it), and fills it; Plants clears a share of each cell under it and plants a grown
// stand of a starting kind there; Fire heats the remains under it while held, the longer the faster, and those that
// hold enough heat light and burn at once when the stroke ends; Tsunami sends waves in from the open low ground while
// held, each laying a sheet of liquid over the land under it that runs down into the hollows and back, and the plants
// it reached are torn out when the stroke ends; Meteor shower rains bodies under it while held, each cutting a crater
// and heating the ground about it, which burns when the stroke ends. What the world cannot do is said in plain words,
// from the core's own reasons. A new tool is one more entry of `godClasses`, with the `Run` of its stroke (god-types.ts).
import type { IconName } from './icons';
import { BRUSH } from './layout';
import { FINGER_M } from './sweep';
import { AT_MOST, DRAINS, NO_SWIPE, OPEN, TOO_FAR, UNCHANGED, type GodClass, type GodTool, type Probe, type SoonTool, type StartKind } from './god-types';

/** The heights of a tsunami's waves: the depth of the liquid each lays at the brush's centre, m (less toward its edge,
 * a third of it over its disc), with their names; the second the first on. A real tsunami runs up 10 to 40 m on the
 * coasts it hits hardest. */
const WAVE_HEIGHTS: [string, number][] = [['Big', 10], ['Huge', 25], ['Giant', 60]];
/** The time between two waves while Tsunami is held, ms: each rolls in from the open low ground for this long
 * (meteor.ts `WAVE_TRAVEL_S`). */
const WAVE_MS = 2600;
/** The least radius of a tsunami, m: a wave narrower than the land it hits is no wave. */
const WAVE_LEAST_M = 1000;
/** The least radius of the Meteor shower's brush, m: its craters are some 0.6 of it across each way (meteor.ts), and a
 * crater narrower than a few of the terrain's samples (125 m apart) shows as a dent, not a bowl. */
const METEOR_LEAST_M = 600;
/** How hard the Flood tool rains at the brush's centre while held: the depth of liquid it keeps for the deluge each second,
 * m (the core's `Act::Rain`, which lets it fall when the stroke ends), with the names of the three rains; the second the
 * first on. Held `RAIN_HOLD_S` s they keep 0.5, 1 and 2 m: half a metre floods a few km2 of low land for days, a metre
 * and more swells the channels to burst. A cloudburst gives some 100 mm in an hour. */
const RAIN_HOLD_S = 4;
const RAIN_RATES: [string, number][] = [['Heavy', 0.5 / RAIN_HOLD_S], ['Violent', 1 / RAIN_HOLD_S], ['Deluge', 2 / RAIN_HOLD_S]];
/** The least radius of the Flood tool's brush, m: a storm cell narrower than the land's samples (125 m) is no storm. */
const RAIN_LEAST_M = 600;
/** The Flood tool's hold at least this long, s, rains the least that floods the low ground (a tap shows a storm that passes). */
const RAIN_TAP_S = 1.5;
/** The lengths of Stomp's boot sole, m, with their names; the second the first on. A man's hiking boot is 30 cm: this one is a giant's,
 * a hundred times as long, as wide as a house (its sole is a little over a third as wide as it is long). */
const SOLE_LENGTHS: [string, number][] = [['Small', 12], ['Big', 30], ['Huge', 80]];
/** The depths a lake may have, m under its level (the lowest point of the brush's rim, or a lake it reaches), with their
 * names (a choice shows the depth, its title the name); the second the first on. */
const LAKE_DEPTHS: [string, number][] = [['Shallow', 2], ['Middle', 5], ['Deep', 15]];
/** The least radius of a lake, m: it is dug on the terrain's samples, 125 m apart (core/src/space/terrain.rs
 * `SAMPLE_DEPTH`), so a smaller one is a few samples, drawn as a rounded square, not a disc. */
const LAKE_LEAST_M = 300;
/** How fast Raise and Lower move the ground at the brush's centre while it is held still, m/s for each m of the brush's
 * radius (the owner's choice: 250 m/s at a radius of 300 m, so a second's hold makes a hill of 250 m there, and a brush
 * twice as wide moves it twice as fast). */
const SHAPE_SPEED_PER_M = 250 / 300;
/** One paint of Raise or Lower covers at most this long a hold, s: a twentieth of a second (`GodTool.mostS`). */
const SHAPE_PAINT_MOST_S = 0.05;
/** One stroke of Raise or Lower moves the ground at the brush's centre by at most this many m for each m of the brush's
 * radius (about two seconds' hold, `SHAPE_SPEED_PER_M`): a hill as high as its brush is wide stands steeper than loose
 * ground rests and slides out to some twice its brush's width; a longer hold buried the land about it under a cone
 * kilometres wide. */
const SHAPE_STROKE_MOST_PER_M = 1.5;
/** A stroke of Raise or Lower adds at least what this long a hold adds, s: a tap makes a bump that shows. */
const SHAPE_TAP_S = 0.1;
/** How much heat Fire adds at the brush's centre while held, J/m² a second: at the first radius, the remains of a
 * typical place light in about a second (the heat they need: core/src/flame `needed`; a cell holds the heat over all
 * its land, of which the brush covers a share), the wettest in tens. */
const HEAT_J_M2_S = 3e6;
/** Fire's heat doubles every this many seconds it is held, so damp remains light in a few seconds too, not tens; at
 * most this many times (256 times its first rate, about 8e8 J/m² a second: what boils off some 300 kg of liquid a m²).
 * (The core adds no more than lights the remains, and none where nothing can light: core/src/edit/heat.rs.) */
const HEAT_DOUBLING_S = 1, HEAT_DOUBLINGS = 8;
/** The starting kinds in plain words, by the core's name (worldgen/src/life/kinds.rs `KINDS`): a short name and a line. */
const PLAIN_KINDS: Record<string, [string, string]> = {
  'small fast light-eaters': ['Short grass', 'Small plants that grow and spread fast.'],
  'light-eaters': ['Herbs', 'Soft plants of middle size.'],
  'big slow light-eaters': ['Trees', 'Tall woody plants. They grow slowly and live long.'],
  'big light-eaters of wet ground': ['Swamp trees', 'Trees that stand in wet ground.'],
  'woody light-eaters of dry ground': ['Dry shrubs', 'Woody bushes of dry ground.'],
  'tall fast light-eaters': ['Tall grass', 'Tall soft plants that grow fast.'],
  'hardy big light-eaters of wet ground': ['Hardy swamp trees', 'Trees of wet ground that tolerate cold.'],
  'evergreen big light-eaters of mild frost': ['Evergreen trees', 'Evergreen trees that tolerate mild frost.'],
  'hardy small light-eaters': ['Cold-hardy grass', 'Small plants that grow in colder places.'],
  'hardy evergreen light-eaters of wet ground': ['Cold-hardy wet trees', 'Evergreen trees of wet ground that tolerate cold.'],
};
/** The kind Plants starts with, by its plain name. */
const FIRST_KIND = 'Trees';
const OPEN_WATER = 'This is open water. Nothing grows here.';
/** Why a strike does not light a cell, in plain words, by the core's reason (core/src/flame/mod.rs `Unlit`). */
const UNLIT: Record<string, string> = {
  NoLand: 'This is open water. Nothing here can burn.',
  Lifeless: 'Nothing in this world can burn.',
  Bare: 'Nothing lies on the ground here that can burn.',
  Sparse: 'Too little dead leaves and stems lie here. They do not cover the ground, so a fire cannot spread.',
  Thin: 'Too little dead leaves and stems lie here to keep a flame going.',
  Snow: 'Snow covers the ground.',
  Unread: 'Let the world run one month first.',
  Wet: 'The ground is too wet. Much of it is soaked.',
  Damp: 'The dead leaves and stems are too damp to burn.',
};
/** Why a cell was not planted, in plain words, by the core's reason (wasm/src/edit/reads.rs `brush`). */
const UNPLANTED: Record<string, string> = { NoLand: OPEN_WATER, NoRoom: 'The plants found no room to grow.' };

const plainKind = (k: StartKind): [string, string] => PLAIN_KINDS[k.name] ?? [k.name, ''];
/** The picture of a starting kind, by its plain name ("Swamp trees": `kind-swamp-trees`). */
const kindPic = (plain: string) => ({
  'Hardy swamp trees': 'kind-swamp-trees', 'Evergreen trees': 'kind-trees',
  'Cold-hardy grass': 'kind-short-grass', 'Cold-hardy wet trees': 'kind-swamp-trees',
} as Record<string, string>)[plain] ?? `kind-${plain.toLowerCase().replace(/ /g, '-')}`;
/** A tool to come: its name, its picture and what it will do. */
const soon = (label: string, pic: string, about: string): SoonTool => ({ soon: true, label, pic, about });

/** The classes of god mode's tools, with today's tools and those to come, the classes with tools of today first (the
 * list opens on the first); Plants plants one of the world's starting kinds (`kinds`). */
export function godClasses(kinds: () => StartKind[]): GodClass[] {
  const [raise, lower, lake, plant, burn, tsunami, meteor, flood, stomp, flick] = godTools(kinds);
  /** A category with no tools yet. */
  const empty = (label: string, icon: IconName) => ({ label, icon, tools: [] });
  return [
    { label: 'Nature', icon: 'nature', categories: [
      { label: 'Create', icon: 'create', tools: [plant, lake, soon('Mountains', 'mountains', 'A ready-made mountain'), soon('Rivers', 'rivers', 'Draws a river')] },
      { label: 'Edit', icon: 'edit', tools: [raise, lower, soon('Smooth land', 'smooth', 'Softens rough land')] },
    ] },
    { label: 'Destruction', icon: 'bolt', categories: [
      { label: 'Fire', icon: 'fire', tools: [burn, meteor, soon('Volcano', 'volcano', 'A cone that pours lava')] },
      { label: 'Water', icon: 'lake', tools: [tsunami, flood] },
      { label: 'Smash', icon: 'stomp', tools: [stomp, flick] },
      { label: 'Climate', icon: 'heatwave', tools: [
        soon('Drought', 'climate-drought', 'No rain for a long time'), soon('Heatwave', 'heatwave', 'Days of fierce heat'), soon('Glacial times', 'glacial', 'Cold years, spreading ice'), soon('Tornado & storm', 'storm', 'Wind and heavy rain'),
      ] },
    ] },
    { label: 'Animals', icon: 'animals', categories: [empty('Population', 'population')] },
    { label: 'Human', icon: 'human', categories: [
      empty('Population', 'population'), empty('War', 'war'), empty('Culture', 'culture'), empty('Technology', 'technology'),
      empty('Built environment', 'built'),
    ] },
  ];
}

/** Today's tools: Raise and Lower land, Lake, Plants (of the world's starting kinds, `kinds`), Fire, Tsunami, Meteor
 * shower, Flood, Stomp and Flick. */
function godTools(kinds: () => StartKind[]): GodTool[] {
  let row = -1;
  /** The kind Plants plants: the one picked, else the first kind (`FIRST_KIND`) of the world. */
  const plantRow = () => {
    const ks = kinds();
    if (!ks.some(k => k.row === row)) row = ks.find(k => plainKind(k)[0] === FIRST_KIND)?.row ?? ks[0]?.row ?? -1;
    return row;
  };
  const plant: GodTool = {
    icon: 'plant', label: 'Plants', pic: 'plants', ink: '#7ed957', code: BRUSH.plant, row: plantRow, touch: 'sight', run: { kind: 'drag' }, trails: true,
    about: 'Grows the kind you pick',
    hint: 'Drag on the map where to plant. When you let go, the old plants there are cleared and the kind you pick grows. Right-drag moves the map.', verb: 'Hold to plant',
    why: (p: Probe | null) => (!kinds().length ? 'This world has no plants to plant.' : p && p.land <= 0 ? OPEN_WATER : ''),
    reason: why => UNPLANTED[why] ?? why,
    setting: () => {
      const ks = kinds(), on = plantRow();
      return {
        name: 'Kind', look: 'picture', on: ks.findIndex(k => k.row === on), pick: i => { row = ks[i].row; },
        choices: ks.map(k => { const [label, line] = plainKind(k); return { label, title: `${label}. ${line}`, pic: kindPic(label) }; }),
      };
    },
  };
  const burn: GodTool = {
    icon: 'fire', label: 'Fire', pic: 'fire', ink: '#ff8a3d', code: BRUSH.burn, row: () => -1,
    touch: 'sight', run: { kind: 'held', rate: () => HEAT_J_M2_S, doubling: HEAT_DOUBLING_S, doublings: HEAT_DOUBLINGS, settlesLit: true },
    about: 'Lights dry plants',
    hint: 'Hold on the map. The ring fills, then the ground lights.', verb: 'Hold to burn',
    why: (p: Probe | null) => (!p || p.fire === 'yes' ? '' : (UNLIT[p.fire] ?? p.fire)),
    reason: why => UNLIT[why] ?? why,
  };
  /** A ground tool: it moves the ground up or down (`sign`) under the brush while held. */
  const shape = (sign: number): GodTool => ({
    icon: sign > 0 ? 'raise' : 'lower', label: sign > 0 ? 'Raise land' : 'Lower land', pic: sign > 0 ? 'raise' : 'lower',
    ink: sign > 0 ? '#e8c46a' : '#6ab4e8', code: BRUSH.shape, row: () => -1,
    touch: 'sight', run: { kind: 'held', rate: radius => sign * SHAPE_SPEED_PER_M * radius, strokeMost: radius => SHAPE_STROKE_MOST_PER_M * radius, tapS: SHAPE_TAP_S, mostS: SHAPE_PAINT_MOST_S, follows: true },
    rests: true,
    about: sign > 0 ? 'Pushes the land up' : 'Presses the land down',
    hint: `Hold on the map to ${sign > 0 ? 'raise' : 'lower'} the land. Right-drag moves the map.`, verb: `Hold to ${sign > 0 ? 'raise' : 'lower'}`,
    why: () => '',
    reason: why => (why === AT_MOST ? `This is as far as one stroke goes. Let go, then hold again to ${sign > 0 ? 'raise' : 'lower'} more.` : why === UNCHANGED ? 'No ground is left here to take away.' : why),
  });
  let deep = 1;
  const lake: GodTool = {
    icon: 'lake', label: 'Lake', pic: 'lake-brush', ink: '#4aa3e8', code: BRUSH.lake, row: () => -1, touch: 'sight', run: { kind: 'once', amount: () => LAKE_DEPTHS[deep][1] }, least: LAKE_LEAST_M,
    about: 'Digs a lake and fills it',
    hint: 'Click the map to dig a lake. It fills with water at once.', verb: 'Tap to dig',
    why: (p: Probe | null) => (p && p.land <= 0 ? 'This is open water already.' : ''),
    reason: why => (why === DRAINS ? 'The ground here falls to the sea, so a lake would drain away.' : why === OPEN ? 'This is open water already.' : why === UNCHANGED || why === 'NoWay' ? 'No lake can be dug here.' : why),
    setting: () => ({
      name: 'Depth', look: 'depth', on: deep, pick: i => { deep = i; },
      choices: LAKE_DEPTHS.map(([name, m]) => ({ label: `${m} m`, title: `${name}: ${m} m deep` })),
    }),
  };
  let high = 1;
  const tsunami: GodTool = {
    icon: 'wave', label: 'Tsunami', pic: 'tsunami', ink: '#5ec8f0', code: BRUSH.surge, row: () => -1, touch: 'sight', run: { kind: 'waves', amount: () => WAVE_HEIGHTS[high][1], every: WAVE_MS }, least: WAVE_LEAST_M,
    about: 'Giant waves flood the land',
    hint: 'Hold on the map. Waves roll in from the sea nearest to where you hold, break on its coast, and run inland as far as their height and the land let them. Right-drag moves the map.', verb: 'Hold for waves',
    why: () => '',
    reason: why => (why === TOO_FAR ? 'The sea is too far from here for a wave to reach.' : why === UNCHANGED ? 'There is no land here for the wave to flood.' : why),
    setting: () => ({
      name: 'Height', look: 'depth', on: high, pick: i => { high = i; },
      choices: WAVE_HEIGHTS.map(([name, m]) => ({ label: `${m} m`, title: `${name}: ${m} m of water at the middle` })),
    }),
  };
  const meteor: GodTool = {
    icon: 'meteor', label: 'Meteor shower', pic: 'meteor', ink: '#ff6a2b', code: BRUSH.impact, row: () => -1, touch: 'sight', run: { kind: 'shower', surge: BRUSH.ring_surge }, least: METEOR_LEAST_M,
    about: 'Rocks fall from the sky',
    hint: 'Hold on the map. Meteors fall while you hold. On land each digs a huge crater and sets the land on fire. In the sea or a lake it raises giant waves that flood the shore. Right-drag moves the map.', verb: 'Hold for meteors',
    why: () => '',
    reason: why => (why === UNCHANGED ? 'No crater can be dug here.' : why),
  };
  let rain = 1;
  const flood: GodTool = {
    icon: 'flood', label: 'Flood', pic: 'flood', ink: '#6f8fb8', code: BRUSH.rain, row: () => -1, touch: 'sight', run: { kind: 'held', rate: () => RAIN_RATES[rain][1], tapS: RAIN_TAP_S, storm: true }, least: RAIN_LEAST_M,
    about: 'A storm that drowns the land',
    hint: 'Hold on the map. A storm builds over it, and rain pours down while you hold. Lakes and rivers spill over and the low land floods. It does not need the sea. Right-drag moves the map.', verb: 'Hold for a storm',
    why: (p: Probe | null) => (p && p.land <= 0 ? 'This is open water already.' : ''),
    reason: why => (why === 'NoLand' ? 'This is open water. The rain only adds to it.' : why === UNCHANGED ? 'No rain can fall here.' : why),
    setting: () => ({
      name: 'Rain', look: 'depth', on: rain, pick: i => { rain = i; },
      choices: RAIN_RATES.map(([name, m]) => ({ label: name, title: `${name}: ${(m * RAIN_HOLD_S).toFixed(1)} m of rain in ${RAIN_HOLD_S} seconds` })),
    }),
  };
  let sole = 1;
  const stomp: GodTool = {
    icon: 'stomp', label: 'Stomp', pic: 'stomp', ink: '#c98a4b', code: -1, row: () => -1, touch: 'finger', run: { kind: 'blow', gesture: 'tap', sizeM: (grown = 0) => SOLE_LENGTHS[Math.min(sole + grown, SOLE_LENGTHS.length - 1)][1] },
    about: 'A giant boot stamps down',
    hint: 'Click the map. A giant boot comes down where its shadow lies; hold the button still and it grows. What stands under it is crushed, and its print stays in the ground for some months. Right-drag moves the map.', verb: 'Tap to stomp',
    touchHint: 'Tap the map to stomp: the boot comes down when you lift your finger. Hold still and it grows. Two fingers move the map.',
    why: () => '',
    reason: why => why,
    setting: () => ({
      name: 'Boot', look: 'sole', on: sole, pick: i => { sole = i; },
      choices: SOLE_LENGTHS.map(([name, m]) => ({ label: `${m} m`, title: `${name}: a sole ${m} m long` })),
    }),
  };
  const flick: GodTool = {
    icon: 'flick', label: 'Flick', pic: 'flick', ink: '#d8b24a', code: -1, row: () => -1, touch: 'finger', run: { kind: 'blow', gesture: 'swipe', sizeM: () => FINGER_M },
    about: 'A giant finger flicks things away',
    hint: 'Press and drag on the map. A giant finger goes where you go and throws the animals and trees on its way, farther the faster you move. The ground is scraped all along. Right-drag moves the map.', verb: 'Drag to flick',
    touchHint: 'Swipe the map: a giant finger goes where your finger goes. The faster you move, the farther things fly. Two fingers move the map.',
    why: () => '',
    reason: why => (why === NO_SWIPE ? 'Press and drag: the giant finger goes where you go.' : why),
  };
  return [shape(1), shape(-1), lake, plant, burn, tsunami, meteor, flood, stomp, flick];
}
