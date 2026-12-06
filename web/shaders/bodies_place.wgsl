// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl between.wgsl rock.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_ground.wgsl herd_way.wgsl herd_marks.wgsl herd_flock.wgsl herd_poses.wgsl herd_walks.wgsl
// Where members of the takers' herds stand at this moment (web/src/body-places.ts): the places of the members that an edit or
// its flames killed, which the page draws as bodies (bodies.wgsl) where they fell. The herds' places are a pure function of
// seeds and time (lib/herd_marks.wgsl), computed on the GPU, so the draw of the bodies asks the same functions the draw of the
// animals does and reads the answer back: one place for what a herd member's place is.
//
// The draw is one row of texels, `PLACE_TEXELS` to a member asked about (in `Places`): the member's place in the herd's site cell
// (m from the cell's corner, in 24 bits each over `PLACE_SPAN` site cells), the animal it is, its site cell, and its length. Each is
// a texel of four bytes (the bytes' shares of 255).

// The members asked about at most (web/src/body-places.ts `PLACES_MOST`): the window's square of each, its slot, its rank in
// the square and its age (`AGE_OWN`, `AGE_ADULT` or `AGE_YOUNG`).
const PLACES_MOST = 64;
struct Places { items: array<vec4i, PLACES_MOST> }
@group(0) @binding(4) var<uniform> places: Places;

// The texels to a member: its place across (24 bits) and the animal (8 bits); its place down (24 bits) and whether it stands (8
// bits: 255); its site cell (16 bits each way); its length (16 bits over `LENGTH_MOST_M`).
const PLACE_TEXELS = 4;
// A place in a site cell is held between -`PLACE_SPAN`/3 and 2 `PLACE_SPAN`/3 of its sites' sides: the herd's spread and drift never
// reach farther (`HERD_RADIUS_MOST`, `SITE_DRIFT`, `SITE_JITTER`).
const PLACE_SPAN = 3.0;
const LENGTH_MOST_M = 16.0;

fn bytes24(v: f32) -> vec3f {
  let n = u32(clamp(v, 0.0, 1.0) * 16777215.0 + 0.5);
  return vec3f(f32(n >> 16u), f32((n >> 8u) & 255u), f32(n & 255u)) / 255.0;
}

fn bytes16(n: u32) -> vec2f { return vec2f(f32((n >> 8u) & 255u), f32(n & 255u)) / 255.0; }

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let texel = i32(floor(v.px.x));
  let k = texel / PLACE_TEXELS;
  let part = texel % PLACE_TEXELS;
  if (k >= PLACES_MOST || herds.time.w < 0.5) { return vec4f(0.0); }
  let ask = places.items[k];
  let sq = herds.window.xy + vec2i(ask.x % WINDOW, ask.x / WINDOW);
  let s = slot_of(sq, ask.y);
  let place = HerdPlace(sq, ask.y, ask.z / max(i32(s.sizes.z), 1));
  let h = herd_of(place);
  if (h.count < 1) { return vec4f(0.0); }
  let j = ask.z - h.first;
  let m = member_of(h, j, 1.0, ask.w);
  if (m.ent < 0) { return vec4f(0.0); }
  let st = member_stands(place, h, m, j);
  let sp = herds.map.x / herds.map.y;
  let at = world_of(st.foot);
  let c = vec2i(floor(at / sp));
  if (!st.ok || any(c < vec2i(0))) { return vec4f(0.0); }
  let held = ((at - vec2f(c) * sp) / sp + PLACE_SPAN / 3.0) / PLACE_SPAN;
  if (part == 0) { return vec4f(bytes24(held.x), f32(m.ent) / 255.0); }
  if (part == 1) { return vec4f(bytes24(held.y), 1.0); }
  if (part == 2) { return vec4f(bytes16(u32(c.x)), bytes16(u32(c.y))); }
  return vec4f(bytes16(u32(m.len / LENGTH_MOST_M * 65535.0 + 0.5)), 0.0, 0.0);
}
