// The animals of a kill told apart: the page's programs built again (variant.mjs) from a copy of web/shaders in which the animals of the
// kills are pure colours, the hunters red and the prey magenta, in both draws that hold them: the per-pixel draw (lib/herd_marks.wgsl: a
// hunter of a kill, a prey that is killed) and the scene's instances (walkers.wgsl: the prey's, then the hunter's, of each kill).
import { programs, patch } from './variant.mjs';

const HUNTER = 'vec3f(1.0, 0.0, 0.0)', PREY = 'vec3f(1.0, 0.0, 1.0)';
/** The changes to the shaders' text, each [file, text, its replacement]; each text must stand once in its file. */
const PATCHES = [
  ['walkers.wgsl', '  @location(3) @interpolate(flat) light: vec4f,\n}', '  @location(3) @interpolate(flat) light: vec4f,\n  @location(4) @interpolate(flat) role: f32,\n}'],
  ['walkers.wgsl', '  if (n >= kills.head.x) { return kill_scene(i, n - kills.head.x); }',
    '  if (n >= kills.head.x) { var scene = kill_scene(i, n - kills.head.x); scene.role = 1.0 + f32((n - kills.head.x) % 2u); return scene; }'],
  ['walkers.wgsl', '  hits[0] = AnimalHit(v.foot.y, seen.rgb,',
    `  hits[0] = AnimalHit(v.foot.y, select(select(seen.rgb, ${PREY}, v.role > 0.5), ${HUNTER}, v.role > 1.5),`],
  ['lib/herd_marks.wgsl', '    let seen = animal_seen(q, m.len, e, m.ent, member_cell(m, gait_of(wander), on));',
    `    var seen = animal_seen(q, m.len, e, m.ent, member_cell(m, gait_of(wander), on));\n    if (prey_killed(h.s, rank)) { seen.rgb = ${PREY}; } else if (hunt >= 0 && hunt < i32(kills.head.y)) { seen.rgb = ${HUNTER}; }`],
];

/** The programs of the roles build, as the JSON web/shade writes (for `page.site`). */
export const rolesShaders = () => programs('roles', dir => PATCHES.forEach(([file, text, by]) => patch(dir, file, text, by, 'roles.mjs')));
