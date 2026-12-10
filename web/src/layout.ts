// Written by `cargo run -p ew-shade -- layout` (web/shade/src/layout.rs): do not edit; `npm run build` writes it again.
/** The place of each word of the record `HERD_CELL` (view/src/layout.rs), by name. */
export const HERD_CELL = { cell: 0, west: 1, north: 2, east: 3, south: 4, slots: 5 } as const;
/** The words of the record `HERD_CELL`. */
export const HERD_CELL_WORDS = 6;
/** The place of each word of the record `HERD_SLOT` (view/src/layout.rs), by name. */
export const HERD_SLOT = { slot: 0, root: 1, adults: 2, young: 3, adultKg: 4, youngKg: 5, reach: 6, keep: 7, coat: 8, enzyme: 9, strength: 10, roamM: 11, walkMs: 12, forageMs: 13, standM: 14, perMJ: 15, work: 16, drinksPerDay: 17, restW: 18, sprintMs: 19, warmMs: 20 } as const;
/** The words of the record `HERD_SLOT`. */
export const HERD_SLOT_WORDS = 21;
/** The place of each word of the record `HERD_FLOW` (view/src/layout.rs), by name. */
export const HERD_FLOW = { from: 0, fromSlot: 1, to: 2, toSlot: 3, members: 4 } as const;
/** The words of the record `HERD_FLOW`. */
export const HERD_FLOW_WORDS = 5;
/** The place of each word of the record `HERD_KILL` (view/src/layout.rs), by name. */
export const HERD_KILL = { cell: 0, preyGroup: 1, eaterGroup: 2, members: 3 } as const;
/** The words of the record `HERD_KILL`. */
export const HERD_KILL_WORDS = 4;
/** The place of each word of the record `TABLE_ROW` (view/src/layout.rs), by name. */
export const TABLE_ROW = { z: 0, t: 1, cools: 2, ice: 3, top: 4, low: 5, stands: 6, pore: 7, pores: 8, soil: 9, land: 10 } as const;
/** The words of the record `TABLE_ROW`. */
export const TABLE_ROW_WORDS = 11;
/** The place of each word of the record `TABLE_KIND` (view/src/layout.rs), by name. */
export const TABLE_KIND = { root: 0, kg: 1, stem: 2, perM2: 3, height: 4, width: 5, cover: 6, crown: 7, wood: 8, leaf: 9, pigment: 10, moist: 11, frost: 12, fuel: 13, act: 14, frozen: 15, seed: 16, rooted: 17, need: 18, walls: 19, slot: 20, patch: 21 } as const;
/** The words of the record `TABLE_KIND`. */
export const TABLE_KIND_WORDS = 22;
/** The place of each word of the record `TABLE_GROUP` (view/src/layout.rs), by name. */
export const TABLE_GROUP = { perM2: 0, height: 1, stem: 2, width: 3, bound: 4 } as const;
/** The words of the record `TABLE_GROUP`. */
export const TABLE_GROUP_WORDS = 5;
/** The place of each word of the record `TABLE_TAIL` (view/src/layout.rs), by name. */
export const TABLE_TAIL = { deep: 42, wet: 43, strips: 44, rest: 45 } as const;
/** The words of the record `TABLE_TAIL`. */
export const TABLE_TAIL_WORDS = 4;
/** The place of each word of the record `TABLE_PLACE` (view/src/layout.rs), by name. */
export const TABLE_PLACE = { x: 0, y: 1, reach: 2, level: 3 } as const;
/** The words of the record `TABLE_PLACE`. */
export const TABLE_PLACE_WORDS = 4;
/** The place of each word of the record `TABLE_DEAD` (view/src/layout.rs), by name. */
export const TABLE_DEAD = { walls: 0, height: 1, years: 2, lieEast: 3, lieSouth: 4 } as const;
/** The words of the record `TABLE_DEAD`. */
export const TABLE_DEAD_WORDS = 5;
/** The place of each word of the record `BRUSH` (view/src/layout.rs), by name. */
export const BRUSH = { shape: 0, lake: 1, plant: 2, burn: 3, surge: 4, impact: 5, rain: 6, ring_surge: 7 } as const;
/** The words of the record `BRUSH`. */
export const BRUSH_WORDS = 8;
/** The core's `HERD_SLOTS`. */
export const HERD_SLOTS = 8;
/** The core's `GROUPS`. */
export const GROUPS = 4;
/** The core's `PATCHES`. */
export const PATCHES = 3;
/** The core's `NOT_LOW_M`. */
export const NOT_LOW_M = -10000.0;
/** The core's `ASHORE_RADII`. */
export const ASHORE_RADII = 2.6;
/** The core's `FULL_SHARE`. */
export const FULL_SHARE = 0.45;
/** The keys of one row of the key texture (members.wgsl). */
export const KEYS_ACROSS = 64;
/** The texels a key takes in the key texture (members.wgsl). */
export const KEY_TEXELS = 3;
/** The code of a key's animal and pose is `animal * ANIMAL_CODE + pose` (members.wgsl). */
export const ANIMAL_CODE = 16;
/** The most a body's shadow reaches from its foot, in body lengths (lib/herd_marks.wgsl). */
export const SHADOW_REACH = 2.4;
/** The most segments of the trails the ground reads at once (lib/trail.wgsl). */
export const TRAIL_SEGS = 64;
/** The planes of the cells' table, of four numbers a square (land.wgsl), by name. */
export const TABLE_PLANE = { ground: 0, liquid: 1, soil: 2, surface: 3, landIce: 4, view: 5, grainShift: 6 } as const;
/** The planes of the cells' table. */
export const TABLE_PLANES = 7;
/** The number of a square's table where its saturation index goes: the first past the core's row. */
export const TABLE_SATURATED_AT = 11;
/** The binding number of each name a shader binds (the shaders' own text), by the name camel-cased. */
export const BIND = { animalsTex: 40, areas: 13, atlas: 9, backdrop: 1, bodies: 4, brush: 2, cloudSampler: 9, cloudTex: 8, course: 33, courseMore: 35, courseSilt: 36, courseState: 34, cover: 1, coverFieldSampler: 16, coverFieldTex: 15, coverLook: 14, detailSampler: 21, detailTex: 20, draw: 0, earth: 1, felling: 37, fellingTex: 38, fineTex: 7, fire: 27, fireSampler: 26, fireTex: 25, floodTex: 30, flows: 17, groundField: 8, heightField: 2, herds: 3, insideField: 7, keep: 3, keys: 39, kinds: 4, land: 8, marksBox: 22, marksKind: 5, marksReach: 23, marksShows: 6, marksSnow: 7, matterField: 3, motionA: 2, motionB: 3, noiseGradients: 29, others: 24, pages: 10, pick: 3, picture: 1, pictureSampler: 2, rockField: 18, seaTex: 6, shower: 2, smokeTex: 28, smoothSampler: 6, still: 4, storm: 2, surgeTex: 5, table: 12, tileOf: 11, treesRead: 19, treesTex: 31, viewField: 5, waterSampler: 4, waterTex: 3, waves: 2, windSampler: 32, windTex: 31, window: 2 } as const;
