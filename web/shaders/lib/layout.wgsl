// Written by `cargo run -p ew-shade -- layout` (web/shade/src/layout.rs): do not edit; `npm run build` writes it again.
// The core's `HERD_SLOTS`.
const HERD_SLOTS = 8;
// The core's `GROUPS`.
const GROUPS = 4;
// The core's `PATCHES`.
const PATCHES = 3;
// The core's `NOT_LOW_M`.
const NOT_LOW_M = -10000.0;
// The core's `ASHORE_RADII`.
const ASHORE_RADII = 2.6;
// The core's `FULL_SHARE`.
const FULL_SHARE = 0.45;
// The keys of one row of the key texture (members.wgsl).
const KEYS_ACROSS = 64;
// The texels a key takes in the key texture (members.wgsl).
const KEY_TEXELS = 3;
// The code of a key's animal and pose is `animal * ANIMAL_CODE + pose` (members.wgsl).
const ANIMAL_CODE = 16;
// The most a body's shadow reaches from its foot, in body lengths (lib/herd_marks.wgsl).
const SHADOW_REACH = 2.4;
// The most segments of the trails the ground reads at once (lib/trail.wgsl).
const TRAIL_SEGS = 64;
// The planes of the cells' table (land.wgsl): of the core's numbers, then the page's.
const GROUND = 0;
const LIQUID = 1;
const SOIL = 2;
const SURFACE = 3;
const LAND_ICE = 4;
const VIEW = 5;
const GRAIN_SHIFT = 6;
const PLANES = 7;
