// The months since a plant a burn killed died, as its ground's byte (`ground_shares`): 1 more than them, at most the
// byte's top but one (0: living). `dead_months` reads it back.
fn dead_word(months: f32) -> f32 { return min(1.0 + round(max(months, 0.0)), 254.0) / 255.0; }

// The code of a dead tree's mark (`dead_decided`): past every living mark's.
fn dead_code() -> u32 { return u32(i32(land.map.y) * i32(land.map.z) * kinds_n() * GROUPS * PLACE_STEPS); }

// The dead tree cell k of lattice l may hold (snag.wgsl; its kind -1: none), the dead trees its cells hold on the
// mean (0: none) and the height of the stems that died, m: on the trees' lattice, on the ground of the patch whose plants flames killed whole and whose walls
// still stand there (the patch the fire made: cover_patch.wgsl `foot_patch`, `patch_dead`), as many as those walls make
// (`snag_kg`, each as heavy as a stem of its height), in clumps inside it (fire.wgsl `dead_in_cell`); as tall as the
// plants that died, broken down by the years since they died (`snag_of`). `fp` is the patch at its foot (`foot_patch`).
struct Dead { q: Snag, mean: f32, tall: f32 }
// A surge threw the dead trees of the ground it ran over uphill, the more of them the more wrack it laid (`SURGE_FELLED_KG`:
// none to `SURGE_LYING` of them), and all that stood on ground it scoured to the bed: the way they lie, east and south,
// its length the share lying; none where no surge ran. A dead tree stands in a sheet no deeper than `SURGE_STANDS` of its
// height.
const SURGE_FELLED_KG = vec2f(0.5, 10.0); const SURGE_LYING = 0.7; const SURGE_STANDS = 0.6;
fn surge_lie(at: vec2f) -> vec2f {
  let wrack = flood_at(at).y;
  if (wrack <= 0.0) { return vec2f(0.0); }
  let up = tile_height_at(at).yz;
  let scoured = bed_shows(loose_at(sample_place(at, 0.0)));
  return up / max(length(up), 1e-9) * max(SURGE_LYING * ease(SURGE_FELLED_KG.x, SURGE_FELLED_KG.y, wrack), scoured);
}
// The way the trees lie (`surge_lie`) as a dead mark carries it (`Mark.tint`, `Mark.under`: the way as a turn, and its
// length), and back.
fn lie_marked(lie: vec2f) -> vec2f { return vec2f(fract(atan2(lie.y, lie.x) / (2.0 * PI) + 1.0), min(length(lie), 1.0)); }
fn lie_read(m: Seen) -> vec2f { return m.under * vec2f(cos(2.0 * PI * m.tint), sin(2.0 * PI * m.tint)); }
fn dead_at(l: i32, k: vec2f, fp: vec3i, lie: vec2f) -> Dead {
  var out = Dead(Snag(-1, 0, 0.0, 0.0, 0.0, 1.0, vec3f(1.0), 0.0, vec2f(0.0), vec2i(0), vec2f(0.0)), 0.0, 0.0);
  if (l != STANDS) { return out; }
  let at = cover.corner.xy + mark_foot(l, k);
  let dead = patch_dead(fp);
  if (dead.x <= 0.0 || dead.y <= 0.0) { return out; }
  let side = cover.grid[l].z;
  var burnt = 0.0;
  if (fire.map.x > 0.0) { burnt = burn_of(fire_at(at), dead.z); }
  out.q = snag_of(cover.base[l].xy + vec2i(k), dead.z, dead.y, cover.reach[l].x * side, (cover.grid[l].w + cover.reach[l].x) * side, f32(margin(l)) * side, burnt, select(lie, patch_fell(fp), length(patch_fell(fp)) > 0.0));
  out.mean = dead_in_cell(at, dead.x / snag_kg(dead.y), side);
  out.tall = dead.y;
  return out;
}

// The dead tree of cell k (`id` in the world, its foot at `at`) of lattice l where no living plant claims it
// (`decide`): with the chance its mean makes (`dead_at`; its own draw, fixed in the world, so a cell's dead tree stays
// as long as the walls that make it stand), those of a burn spread over the rest of its cell standing on the land it
// burnt (fire_burn.wgsl `dead_on_scar`), on open ground (`ground_open`) with no liquid over `FILM_M` and loose ground
// over the bed, as deep in snow as shows it: a mark of `dead_code` and its box (`dead_box`). `fp` is the patch at its
// foot (`foot_patch`).
fn dead_decided(l: i32, k: vec2f, id: vec2i, at: vec2f, fp: vec3i) -> Mark {
  let none = NO_MARK;
  let lie = select(vec2f(0.0), surge_lie(at), patch_dead(fp).x > 0.0);
  let dead = dead_at(l, k, fp, lie);
  if (dead.q.kind < 0) { return none; }
  var on_scar = 1.0;
  if (fp.x == 0 && fire.map.x > 0.0) {
    let f = fire_at(at);
    on_scar = dead_on_scar(f, patch_dead(fp).z, scar_of(f, burn_at(at, cover.seen.x), at, cover.seen.x).x);
  }
  if (unit(id, 41) >= dead.mean * on_scar) { return none; }
  let f = foot(at);
  // (A tree stands in a flood's sheet as deep as its trunk is tall, or lies where the surge scoured the ground bare: `surge_lie`.)
  let wades = wading(f);
  if (wades > SURGE_STANDS * dead.q.h || !ground_open(at) || (dead.q.kind != KIND_FELLED && bed_shows(loose_at(sample_place(at, 0.0))) > 0.5)) { return none; }
  // (They show as things by the ground they cover, as their specks far away give way to them, burn.wgsl `dead_far`.)
  let shows = above_snow(f.snow * f.snow_m, dead.q.h) * as_crown(dead_seen_w(dead.tall), cover.seen.x);
  if (shows <= 0.0) { return none; }
  // (A scrape or a heap tears a snag out as it does a tall plant; a print breaks it: its box holds the splinters, blow_reach.wgsl.)
  var broken = 0.0;
  if (blow_count() > 0 && dead.q.kind != KIND_FELLED) {
    let hit = blows_foot(vec2f(0.0), at);
    if (hit.torn > 0.0) { return none; }
    broken = select(0.0, splinter_reach(dead.q.h), hit.squash > 0.0);
  }
  return Mark(dead_code() + 1u, shows, wades, f.lit, f.shade, ground_shares(f.snow, vec3f(0.0)), dead_box(l, dead.q, broken), lie_marked(lie).x, lie_marked(lie).y);
}

// The box dead tree q of lattice l covers about its foot, as `mark_box`: its sprite with its lean, and its shadow.
fn dead_box(l: i32, q: Snag, lie: f32) -> f32 {
  let g = cover.grid[l];
  let r = cover.reach[l].x;
  let w = q.w;
  if (q.kind == KIND_FELLED) {
    // (Its crown spreads `FELL_CROWN` of its length to each side of its trunk's line; the box holds the trunk's way and the crown.)
    // (A trunk the current carried lies `off` from its foot: the box holds it there.)
    let pad = FELL_CROWN * q.h + w;
    let m = pad + q.h * vec4f(max(-q.fell.x, 0.0), max(q.fell.x, 0.0), max(-q.fell.y, 0.0), max(q.fell.y, 0.0)) + vec4f(max(-q.off.x, 0.0), max(q.off.x, 0.0), max(-q.off.y, 0.0), max(q.off.y, 0.0));
    let far = f32(margin(l));
    let steps = min(ceil(max(m, vec4f(lie)) / g.z * box_steps(l)), vec4f(far) * box_steps(l));
    return steps.x + 64.0 * (steps.y + 64.0 * (steps.z + 64.0 * steps.w));
  }
  let body = 0.5 * w + abs(sin(q.lean)) * q.h;
  let c = snag_cast(q, r * g.z);
  let reach = cast_reach(c);
  let m = max(vec4f(body, max(body, reach.x), q.h, reach.y), vec4f(lie));
  let steps = min(ceil(m / g.z * box_steps(l)), vec4f(r, r, r + g.w, r) * box_steps(l));
  return steps.x + 64.0 * (steps.y + 64.0 * (steps.z + 64.0 * steps.w));
}
