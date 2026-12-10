// The numbers the page's TypeScript and its WGSL both hold: one value each, here; the shader's own text carries the same value and
// web/test/shader-consts.test.mjs checks the two agree (a later generated file will write both).

/** The keys of one row of the key texture, and the texels a key takes (shaders/members.wgsl `KEYS_ACROSS`, `KEY_TEXELS`). */
export const KEYS_ACROSS = 64, KEY_TEXELS = 3;
/** The code of a key's animal and pose is `animal * ANIMAL_CODE + pose` (members.wgsl `ANIMAL_CODE`). */
export const ANIMAL_CODE = 16;
/** The most a body's shadow reaches from its foot, in body lengths (shaders/lib/herd_marks.wgsl `SHADOW_REACH`). */
export const SHADOW_REACH = 2.4;
/** The most segments of the trails the ground reads at once (shaders/lib/trail.wgsl `TRAIL_SEGS`). */
export const TRAIL_SEGS = 64;
/** The key texture's binding in members.wgsl (`@binding(39) var keys`). */
export const KEYS_BINDING = 39;
/** The animals' sprites' binding in the programs that draw animals (shaders/lib/herd_marks.wgsl `@binding(40) var animals_tex`). */
export const ANIMALS_BINDING = 40;
