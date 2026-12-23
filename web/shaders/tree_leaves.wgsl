// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl hollows.wgsl gullies.wgsl relief.wgsl snag_sprites.wgsl sprites.wgsl heights.wgsl tex.wgsl plant.wgsl cast.wgsl lay.wgsl live_depth.wgsl live_view.wgsl trees_read.wgsl swarm.wgsl wander.wgsl animals.wgsl herd_marks.wgsl herd_poses.wgsl body_marks.wgsl rows.wgsl live_time.wgsl keys.wgsl leaves.wgsl body_tree.wgsl placed.wgsl thrown.wgsl detail_names.wgsl
// The leaves the thrown trees of the live map shed (web/src/sprite-trees.ts), bunches drawn as a flick's are
// (lib/leaves.wgsl), each its own quad over the trees (thrown.wgsl): `TRAIL_LEAVES` of each tree's row (lib/thrown.wgsl).
// Each left the crown `age` s ago (one in each part of `LEAF_TRAIL_S`, from the tree's launch): where the crown was then (the
// card rolled and lifted as it was), then it kept the tree's speed less and less and fell `LEAF_FALL` m/s, till it lay; when
// the tree lies they lie scattered about its crown (`tip` of the way).

// Where leaf `i` of the tree `t` is now, m from its foot (east, south), and how much of it shows (its stream's thinning).
struct Shed { at: vec2f, shown: f32 }
fn shed_leaf(t: Thrown, i: i32, h: vec4f) -> Shed {
  let m = t.map;
  let k = t.k;
  let len = k.len;
  let air = t.st.air;
  let way = t.st.way;
  let dir = t.st.heading;
  let age = LEAF_TRAIL_S * (f32(i) + h.x) / f32(TRAIL_LEAVES);
  // Where it lies when the tree lies: in the crown's length and across it.
  let side = vec2f(-dir.y, dir.x);
  let lies = dir * (len * TREE_LIE_LENGTH * (0.1 + 0.9 * h.z)) + side * ((h.y - 0.5) * 0.9 * m.ws * TREE_LIE_WIDEN) + vec2f(h.w - 0.5, h.x - 0.5) * LEAF_SCATTER * len;
  var pos = lies;
  var shown = m.tip;
  if (m.tip < 1.0 && age <= t.st.s) {
    // Where it left the crown: the card as it was `age` s ago, rolled by the roll it had then, lifted by the height it had.
    let rate = -air.roll / max(air.left, 0.05);
    let p0 = vec2f(0.0, -TREE_PIVOT * m.hs);
    let phi = -rate * (air.left + age);
    let c = cos(phi);
    let sn = sin(phi);
    let card = vec2f((h.y - 0.5) * 0.8 * m.ws, -m.hs * (0.35 + 0.6 * h.z) + 0.0);
    let born = p0 + vec2f((card.x) * c - (card.y - p0.y) * sn, card.x * sn + (card.y - p0.y) * c);
    let z_then = max(air.z - way.z * age - 0.5 * GRAVITY * age * age, 0.0);
    let high = z_then - born.y;
    // (Then it falls till it lies, and keeps the tree's speed, a little less all the time.)
    let fell = min(age, max(high, 0.0) / LEAF_FALL);
    let lag = leaf_lag(fell, age);
    let flutter = 0.04 * m.hs * sin(6.2832 * (h.w + age * (0.5 + h.x)));
    let left = max(high - LEAF_FALL * age, 0.0);
    let flies = vec2f(born.x + way.x * lag + flutter + LEAF_WIND * age * (0.5 + h.x), way.y * lag + 0.35 * LEAF_WIND * age * h.y - left * MAP_VIEW.y);
    pos = mix(flies, lies, m.tip);
    shown = 1.0;
  }
  // (A bunch keeps its true size in metres, and the stream thins as it ages; a lying tree's leaves stay.)
  return Shed(pos, shown * mix(leaf_thin(age), 1.0, m.tip));
}

struct TreeLeafVertex {
  @builtin(position) pos: vec4f,
  @location(0) px: vec2f,
  // The bunch's middle from its tree's foot, m, its thinning and the draw of its noise.
  @location(1) @interpolate(flat) place: vec4f,
  @location(2) @interpolate(flat) h: vec4f,
  // The tree's foot (m from the screen's corner), its decay and its leaves' look.
  @location(3) @interpolate(flat) foot: vec4f,
  @location(4) @interpolate(flat) light: vec4f,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> TreeLeafVertex {
  var v: TreeLeafVertex;
  v.pos = NOWHERE;
  let k = key_at(tree_row(n / u32(TRAIL_LEAVES)));
  if (!tree_shows(k)) { return v; }
  let t = thrown_of(k);
  let j = i32(n) % TRAIL_LEAVES;
  let h = vec4f(unit(vec2i(j, 31), TREE_STREAM), unit(vec2i(j, 32), TREE_STREAM), unit(vec2i(j, 33), TREE_STREAM), unit(vec2i(j, 34), TREE_STREAM));
  let leaf = shed_leaf(t, j, h);
  if (leaf.shown <= 0.0) { return v; }
  let e = view_mpp();
  let at = (t.st.foot + leaf.at) / e;
  let reach = leaf_reach(h, e) / e;
  let q = placed(i, at - reach, at + reach);
  v.pos = q.pos;
  v.px = q.px;
  v.place = vec4f(leaf.at, leaf.shown, k.draw);
  v.h = h;
  v.foot = vec4f(t.st.foot, k.decay, k.look);
  v.light = t.light;
  return v;
}

@fragment fn fs(v: TreeLeafVertex) -> @location(0) vec4f {
  let e = view_mpp();
  let p = v.px * e;
  let q = p - v.foot.xy;
  let bunch = leaf_bunch(q, q - v.place.xy, v.h, e, v.place.z, v.place.w, v.foot.z, leaf_of(v.foot.w));
  if (bunch.a <= 0.0) { return vec4f(0.0); }
  return hit_over(AnimalHit(v.foot.y, bunch.rgb / bunch.a, bunch.a * v.light.w, 0.0, v.light.rgb), p, v.px);
}
