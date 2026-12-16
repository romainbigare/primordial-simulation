// The crowns' mask: the page's programs built again (variant.mjs) from a copy of web/shaders in which the trees' crowns
// are pure magenta: the bodies of the marks of the lattice of stands (cover.wgsl: `lattice` names the lattice, `plant`
// paints the body) and the far field of stands (cover_field.wgsl `lattice_field`).
import { programs, patch } from './variant.mjs';

const MAGENTA = 'vec3f(1.0, 0.0, 1.0)';
/** The changes to the shaders' text, each [file, text, its replacement]; each text must stand once in its file. */
const PATCHES = [
  ['cover.wgsl', 'fn lattice(dst: ptr<function, vec4f>',
    'var<private> mask_stands: bool = false;\nfn lattice(dst: ptr<function, vec4f>'],
  ['cover.wgsl', '      plant(dst, shade, q, p, e,',
    '      mask_stands = l == STANDS;\n      plant(dst, shade, q, p, e,'],
  ['cover.wgsl', 'over(dst, burnt_plant(m.rgb, 1.0, burnt.x, burnt.y) * lit * (1.0 - CROWN_CAST * laid), m.a * fade);',
    `over(dst, select(burnt_plant(m.rgb, 1.0, burnt.x, burnt.y) * lit * (1.0 - CROWN_CAST * laid), ${MAGENTA}, mask_stands), m.a * fade);`],
  ['lib/cover_field.wgsl', '  let col = stands_colour(kinds, kinds.share)', '  var col = stands_colour(kinds, kinds.share)'],
  ['lib/cover_field.wgsl', '  let share = min(crowns, 1.0) * unshown * leafy;\n  far_crowns = share + far_crowns * (1.0 - share);\n  return vec4f(col * share',
    `  if (l == STANDS) { col = ${MAGENTA}; }\n  let share = min(crowns, 1.0) * unshown * leafy;\n  far_crowns = share + far_crowns * (1.0 - share);\n  return vec4f(col * share`],
];

/** The programs of the mask build, as the JSON web/shade writes (for `page.site`). */
export const maskShaders = () => programs('mask', dir => PATCHES.forEach(([file, text, by]) => patch(dir, file, text, by, 'mask.mjs')));
