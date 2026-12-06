// The animals of a kill told apart: the page's programs built again (variant.mjs) from a copy of web/shaders in which the animals of the
// kills are pure colours, the hunters red and the prey magenta, in the quads of members.wgsl that hold them: a herd's member that is
// killed, and the scene's instances (the prey's, then the hunter's, of each kill).
import { programs, patch } from './variant.mjs';

const HUNTER = 'vec3f(1.0, 0.0, 0.0)', PREY = 'vec3f(1.0, 0.0, 1.0)';
/** The changes to the shaders' text, each [file, text, its replacement]; each text must stand once in its file. */
const PATCHES = [
  ['members.wgsl', '  @location(3) @interpolate(flat) light: vec4f,\n}', '  @location(3) @interpolate(flat) light: vec4f,\n  @location(4) @interpolate(flat) role: f32,\n}'],
  ['members.wgsl', '  return animal_quad(i, st.foot, m, member_cell(m, st.gait, world_of(st.foot)), alive * single);',
    '  var quad = animal_quad(i, st.foot, m, member_cell(m, st.gait, world_of(st.foot)), alive * single);\n  if (killed) { quad.role = 1.0; }\n  return quad;'],
  ['members.wgsl', '  if (w >= kills.head.x) { return kill_scene(i, w - kills.head.x); }',
    '  if (w >= kills.head.x) { var scene = kill_scene(i, w - kills.head.x); scene.role = 1.0 + f32((w - kills.head.x) % 2u); return scene; }'],
  ['members.wgsl', '  return hit_over(AnimalHit(v.foot.y, seen.rgb,',
    `  return hit_over(AnimalHit(v.foot.y, select(select(seen.rgb, ${PREY}, v.role > 0.5), ${HUNTER}, v.role > 1.5),`],
];

/** The programs of the roles build, as the JSON web/shade writes (for `page.site`). */
export const rolesShaders = () => programs('roles', dir => PATCHES.forEach(([file, text, by]) => patch(dir, file, text, by, 'roles.mjs')));
