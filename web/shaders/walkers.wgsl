// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl
// The animals that walk over a cell's edge in the gap between two frames of the world (web/src/creatures.ts, web/src/herds.ts
// `windowOf`), over the live map, each in a quad of its own: where the per-pixel draw (animals.wgsl) looks at the herds a pixel
// is near, a walker leaves its herd's site cell, so it is placed by its vertex stage and drawn by the same sprite, shade and
// shadow (lib/herd_marks.wgsl `animal_seen`, `hits_over`), hidden by the same trees. A walker is a member of the table's slot,
// found by its word of the list: at the ends of its walk it stands where the per-pixel draw draws it (`member_alive`,
// `walking_now`: it is drawn by one or the other, never both), so nothing jumps where one hands it to the other.

// The walkers the list holds at most (web/src/herds.ts `WALKERS_MOST`), a word each, and the bits of a word that tell its
// square of the window, its slot and whether it came or went (`windowOf`).
const WALKERS_MOST = 4096;
const WALKER_SQUARE_BITS = 5;
const WALKER_SLOT_BITS = 3;
struct Walkers { words: array<vec4u, 1024> }
@group(0) @binding(4) var<uniform> walkers: Walkers;

// What the vertex stage found of a walker, the same over its quad: where its foot is (m down the draw: x, y; its length, z),
// the animal's cell (the animal, the cell, 1 where mirrored), and the light on it (the ground's, then how much of it shows).
struct Walking {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  @location(1) @interpolate(flat) foot: vec3f,
  @location(2) @interpolate(flat) cell: vec3f,
  @location(3) @interpolate(flat) light: vec4f,
}

// The walker no quad is drawn for: outside the clip.
fn walking_none() -> Walking {
  var v: Walking;
  v.pos = vec4f(0.0, 0.0, 2.0, 1.0);
  return v;
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Walking {
  let word = walkers.words[n / 4u][n % 4u];
  let square = i32(word & ((1u << u32(WALKER_SQUARE_BITS)) - 1u));
  let slot = i32((word >> u32(WALKER_SQUARE_BITS)) & ((1u << u32(WALKER_SLOT_BITS)) - 1u));
  let went = ((word >> u32(WALKER_SQUARE_BITS + WALKER_SLOT_BITS)) & 1u) == 1u;
  let k = i32(word >> u32(WALKER_SQUARE_BITS + WALKER_SLOT_BITS + 1));
  let sq = herds.window.xy + vec2i(square % WINDOW, square / WINDOW);
  let s = slot_of(sq, slot);
  let rank = i32(floor(select(s.counts.x, s.counts.y, went))) + k;
  let place = HerdPlace(sq, slot, rank / max(i32(s.sizes.z), 1));
  let h = herd_of(place);
  let e = herds.corner.w;
  let single = on_its_own(h.adult, e);
  if (h.count < 1 || single <= 0.0 || herds.time.w < 0.5) { return walking_none(); }
  let walk = walk_of(h.s, rank, vec2i(h.sm, rank));
  if (!walking_now(walk, herds.time.x)) { return walking_none(); }
  let c = site_of(place);
  let home = herd_home(c, h.seed);
  let m = member_of(h, rank - h.first, 1.0);
  if (home.z <= 0.0 || m.ent < 0) { return walking_none(); }
  let sp = herds.map.x / herds.map.y;
  // Where it stands, m from its site cell's corner: where its herd's drift and its own walk put it, or the nearest point
  // of the edge it walks by; and on its way between the two, how far along it is (eased at the ends of its walk).
  let wander = member_walk(m);
  let own = home.xy + wander_drift(h.seed, herds.time.y) * SITE_DRIFT * sp + m.own;
  let stands = own + select(vec2f(0.0), wander.at, m.walker);
  let edge = edge_point(walk.edge, own, c);
  let along = walk_along((herds.time.x - walk.start) / (walk.end - walk.start));
  let where_ = mix(select(edge, stands, went), select(stands, edge, went), along.x);
  // The way it heads and its steps: while it speeds up and slows down at the ends it goes as the walk of its place goes.
  let heading = normalize(select(stands - edge, edge - stands, went) + vec2f(1e-6));
  let steps = unit(m.seed, 18) + along.x * length(stands - edge) / (STRIDE * m.len);
  var gait = gait_of(wander);
  if (along.y >= WALKS_FROM) { gait = Gait(along.y, steps, heading); }
  let cell = member_cell(m, gait);
  let ground = tile_at(vec2f(c) * sp + where_);
  let wet = dry_of(ground) * single * herds.map.w;
  // Its quad: the square its sprite and shadow reach, from its foot's pixel.
  let foot = vec2f(c - herds.whole.xy) * sp - herds.corner.xy + where_;
  let reach = SHADOW_REACH * m.len / herds.corner.z;
  let at = draw.rect.xy + foot / herds.corner.z;
  let px = clamp(at + (vec2f(f32(i & 1u), f32(i >> 1u)) * 2.0 - 1.0) * reach, draw.rect.xy, draw.rect.xy + draw.rect.zw);
  var v: Walking;
  v.pos = vec4f(2.0 * px.x / draw.size.x - 1.0, (1.0 - 2.0 * px.y / draw.size.y) * draw.flip, 0.0, 1.0);
  v.px = px;
  v.foot = vec3f(foot, m.len);
  v.cell = vec3f(f32(m.ent), f32(cell.k), select(0.0, 1.0, cell.mirror));
  v.light = vec4f(light_on(ground.slope), wet);
  return v;
}

@fragment fn fs(v: Walking) -> @location(0) vec4f {
  let p = (v.px - draw.rect.xy) * herds.corner.z;
  let seen = animal_seen(p - v.foot.xy, v.foot.z, herds.corner.w, i32(v.cell.x), Cell(i32(v.cell.y), v.cell.z > 0.5));
  if (seen.a <= 0.0 && seen.shade <= 0.0) { return vec4f(0.0); }
  hits_n = 1;
  hits[0] = AnimalHit(v.foot.y, seen.rgb, seen.a * v.light.w, seen.shade * v.light.w, v.light.rgb);
  return hits_over(p, v.px);
}
