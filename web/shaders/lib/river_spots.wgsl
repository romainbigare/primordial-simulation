// How far ground `g` lies in the riparian strip of channel `ch` drawn `line` m half wide from afar (`line_of`), or in
// its damp margin near, seen at `e` m a pixel, 0..1.
fn riparian(g: Tiled, ch: Channel, line: f32, e: f32) -> f32 {
  if (ch.water <= 0.0) { return 0.0; }
  let wide = max(ch.water, line);
  let far = ease(RIPARIAN_FAR_E.x, RIPARIAN_FAR_E.y, e);
  var damp = 0.0;
  if (far > 0.0) {
    let outer = RIPARIAN_LAWS * ch.law * (1.0 + RIPARIAN_VARY * noise_reach(g.along, RIPARIAN_VARY_M, 0.0, RIPARIAN_STREAM));
    let strip = max(outer - wide, select(0.0, RIPARIAN_PX * e, line > 0.0));
    if (strip > 0.0) {
      let spread = strip + e;
      damp = far * strip / spread * ease(0.5 * wide, wide, g.d) * (1.0 - smoothstep(wide, wide + spread, g.d));
    }
  }
  let margin = DAMP_EDGE_M + DAMP_EDGE_SHARE * ch.water;
  let past = abs(g.sd - ch.middle) - wide;
  if (far < 1.0 && past < (1.0 + DAMP_RAG) * margin + e) {
    var rag = 0.0;
    let coarse = shows_at(DAMP_RAG_M.x, e);
    if (coarse > 0.0) { rag += coarse * noise_l(lat_turned(DAMP_RAG_M.x, vec2f(3.0)), 350).x; }
    let fine = 0.5 * shows_at(DAMP_RAG_M.y, e);
    if (fine > 0.0) { rag += fine * noise_l(lat_turned(DAMP_RAG_M.y, vec2f(7.0)), 351).x; }
    damp = max(damp, DAMP_EDGE_DARK * (1.0 - far) * ease(-RAG_SHARE * wide - e, e, past) * (1.0 - smoothstep(0.0, margin * (1.0 + DAMP_RAG * rag) + e, past)));
  }
  return ease(FRINGE_PX.x * e, FRINGE_PX.y * e, 2.0 * wide) * damp;
}

// The least half width a channel of discharge `q` is drawn at where a pixel takes `e` m, m.
fn line_of(q: f32, e: f32) -> f32 {
  if (q <= 0.0) { return 0.0; }
  let css = e * land.samples.w;
  let shows = land.shows.y * css;
  return 0.5 * land.line.x * css * min(pow(q / shows, land.line.y), land.line.z) * ease(shows / LINE_FADE, shows, q);
}
// The half width of the widest line drawn where a pixel takes `e` m, m.
fn line_most(e: f32) -> f32 { return 0.5 * land.line.x * land.line.z * e * land.samples.w; }

// The farthest from its line a channel of discharge `q` marks the ground, seen at `e` m a pixel over a tile of `texel` m texels, m: past it
// the channel is none (`course_at`: its bed, water, strip, stones and banks are those of a point with no channel), so the page draws a plate
// whose tiles all lie farther from every channel without the channels' code (web/src/land-laws.ts `riversReach` says the same). The bed
// is at most 3.05 half widths of the law (`banks_of`) wide (flared by `MOUTH_FLARE` and `MOUTH_OPENS` at a mouth, varied by `BED_VARY`);
// what reads it reaches at most: its edge `BED_OUT.x` beds, its stones `STONES_OUT` beds, its riparian strip `RIPARIAN_LAWS` laws
// (varied by `RIPARIAN_VARY`) or the drawn line's width and `RIPARIAN_PX` pixels, its damp margin two beds (the water and the middle off
// its line), a margin of `DAMP_EDGE_M` m and `DAMP_EDGE_SHARE` of the water, `DAMP_RAG` more, and a pixel, and its banks one fade of
// `BANK_FADE_M` or a texel. The most of them is `RIVERS_REACH_BANKS` half widths; the line, the pixels, the fade and the texel add.
fn rivers_reach(q: f32, e: f32, texel: f32) -> f32 {
  return RIVERS_REACH_BANKS * banks_of(q) + 2.0 * line_most(e) + 3.0 * e + RIVERS_REACH_M + texel;
}
// A channel's bed, its ragged edge and its banks lie within `BED_OUT.x` of its bed's half widths and `BED_OUT.y` m of
// its line.
const BED_OUT = vec2f(2.0, 1.0);
// A channel's bars are the ground's own soil, and where its flow moves stones of `BAR_SAND_STONE` m `BAR_OF_BED` of the
// way to its bed's make (gravel worn from it: no bar is bare rock's colour). A bar rises from the water's edge at
// `BAR_RISE` (rise over run), which is how far up it the water's fringe wets and darkens it; past that fringe its gravel
// drains dry.
const BAR_OF_BED = 0.5; const BAR_RISE = 0.6;
// A bar's top out of the water is washed: `BAR_WASHED` of the way to a dry wash's floor (crag.wgsl `washed`: the floods
// carry the fines away and leave sand and fresh gravel, paler and greyer than the soil about it); within the band the
// water's level swings across (`DAMP_SWING`) its gravel is wet, `BAR_DAMP` as light (wet rough ground reflects about
// half of what it does dry: Lekner and Dorf 1988), the more the nearer the water.
const BAR_WASHED = 0.6; const BAR_DAMP = 0.55;
// Driftwood lies on a bar from `DRIFTWOOD_UP.x` of the way up it to the bank, most from `DRIFTWOOD_UP.y` (the floods' wrack
// line, at the top of the bars).
const DRIFTWOOD_UP = vec2f(0.1, 0.35);
// The water within `EDGE_M` of its edge is lighter by up to `EDGE_LIGHT`: the wash at the bank, where the bed's last
// centimetres show.
const EDGE_M = 0.35; const EDGE_LIGHT = 0.25;

// A river runs into standing liquid through its band of shallows (`mouth` of the way through it, land.wgsl
// `through_band`), where its bed lies under that liquid: its bars go under within `MOUTH_BARS` of the band, so the
// band's pale bed runs on from them; its water keeps its look and widens (rock_channel.wgsl `MOUTH_FLARE`), its signs of flow
// fading and its bed's shape across it flattening into the open water's depth as the band's own does, and from
// `MOUTH_MELTS` of the band on it melts into that water, all of it at the band's end. The sea's foam breaks no nearer
// its line than its bed is half wide, all of it from `MOUTH_CALM` times that; the shore's beach and swash are not drawn
// in its bed.
const MOUTH_BARS = 0.5; const MOUTH_MELTS = 0.3; const MOUTH_CALM = 2.0;
fn mouth_cuts(mouth: f32) -> f32 { return 1.0 - ease(MOUTH_MELTS, 1.0, mouth); }

// The ground of a bar of colour `c` at `edge` m out of the water of channel `ch` (`BAR_WASHED`, `BAR_DAMP`).
fn bar_ground(c: vec3f, edge: f32, ch: Channel) -> vec3f { return washed(c, BAR_WASHED) * mix(BAR_DAMP, 1.0, ease(0.0, damp_of(ch), edge)); }
// How far out of the water of channel `ch` its bed is damp, m (`DAMP_SWING`).
fn damp_of(ch: Channel) -> f32 { return DAMP_M + DAMP_SWING * max(ch.bed - ch.water, 0.0); }

// The share of a channel whose bars and running water can be distinguished.
fn bed_open(ch: Channel, line: f32, e: f32) -> f32 {
  if (bed_unseen() || ch.law <= 0.0) { return 0.0; }
  return ease(BED_PX * e, 2.0 * BED_PX * e, ch.law) * (1.0 - ease(ch.law, 2.0 * ch.law, line));
}

// The spots `s` of a point with its channel `ch` of discharge `q`, which moves stones of `stone` m down a reach of
// slope `fall` (rise over run), on ground `g`, drawn no thinner than `line` m half wide
// (`line_of`): the bed (rock_channel.wgsl `banks_of`) and this month's water in it (lib/river.wgsl `reach_at`), apart where the bed
// takes a few pixels and is wider than the line; the bars' look, the banks' light and the water's depth and signs of
// flow; `mouth` of the way through the shallows of the liquid it runs into (`MOUTH_BARS`); the other channel near it
// `other` (`joined`), whose water joins its own.
// Outlet height in channel depths; distances in m, clear of the flowing water.
const OUTLET_HEIGHT = 4.0; const OUTLET_GAP_M = 1.5; const OUTLET_EDGE_M = 1.0; const OUTLET_BANK_M = 5.0;
// Probe this far upstream, m; standing water must have this depth, m.
const OUTLET_PROBE_M = 24.0; const OUTLET_WATER_M = 0.1;
// Limit the candidate-to-channel projection, m, to bound terrain dependencies.
const OUTLET_CHANNEL_MAX_M = 18.0;
// The cliff group fades out before the outlet group fades in.
const OUTLET_TRANSITION = 0.25;
fn river_spots(s: Spots, g: Tiled, ch: Channel, q: f32, stone: f32, fall: f32, line: f32, mouth: f32, junction: Junction, edges: vec2f) -> Spots {
  let other = junction.profile;
  var out = s;
  let at = s.dry.at;
  let e = s.dry.e;
  let wide = max(ch.bed, line);
  let cuts = mouth_cuts(mouth);
  out.dry.mouth = cuts * (1.0 - ease(wide, MOUTH_CALM * wide + 2.0 * e, g.d));
  // Outside its bed, its banks and its line from afar a channel draws nothing more.
  if (junction.bank > e || other.w <= 0.0) {
    if (g.d > BED_OUT.x * ch.bed + BED_OUT.y + 2.0 * e && g.d > line + 2.0 * e) { return out; }
  }
  // A group can sit on one dry bank near a standing body, clear of the flowing thread.
  let outlet_near = select(0.0, 1.0 - ease(0.0, OUTLET_HEIGHT * max(ch.mean, 1e-6), over_ponds(g, 0.0)), g.water.y > 0.0);
  let bank_clear = ease(max(edges.x, line) + OUTLET_GAP_M, max(edges.x, line) + OUTLET_GAP_M + OUTLET_EDGE_M, g.sd - ch.middle);
  // Finish before either the bed's draw limit or course_at's near limit.
  let bank_limit = min(ch.bed + OUTLET_BANK_M, min(BED_OUT.x * ch.bed + BED_OUT.y, CHANNEL_NEAR * ch.law));
  let bank_outer = select(0.0, 1.0 - ease(ch.bed, max(bank_limit, ch.bed + 1e-6), g.d), bank_limit > ch.bed);
  let other_clear = select(1.0, ease(other.x + OUTLET_GAP_M, other.x + OUTLET_GAP_M + OUTLET_EDGE_M, other.y), other.w > 0.0);
  let thread_clear = ease(max(edges.x, line) + OUTLET_GAP_M, max(edges.x, line) + OUTLET_GAP_M + OUTLET_EDGE_M, abs(g.sd - ch.middle));
  out.dry.stone_group.z *= thread_clear * other_clear;
  var outlet = outlet_near * bank_clear * bank_outer * other_clear * select(1.0, 0.0, s.dry.depth > 0.0);
  // Only visible candidates on an eligible bank need terrain reads. Their direction and
  // upstream test both use the fixed anchor, across tile boundaries through ground_at.
  var outlet_down = vec2f(0.0);
  if (outlet > 0.0 && !thing_unseen(STONE_MOST_M)) {
    let candidate = group_candidate(GROUP_OUTLET_STREAM);
    if (candidate.held) {
      let anchor = pix_origin + (pix_local - candidate.v);
      if (all(anchor >= vec2f(0.0)) && all(anchor < land.map.x * land.map.yz)) {
        let source = ground_at(anchor, false);
        let upstream_at = anchor - source.d * source.d_slope - OUTLET_PROBE_M * source.down;
        if (source.channel.x >= 0 && source.d < OUTLET_CHANNEL_MAX_M && length(source.down) > 0.0 && all(upstream_at >= vec2f(0.0)) && all(upstream_at < land.map.x * land.map.yz)) {
          let upstream = ground_at(upstream_at, false);
          outlet *= upstream.water.y * ease(0.0, OUTLET_WATER_M, standing(upstream));
          outlet_down = source.down;
        } else { outlet = 0.0; }
      } else { outlet = 0.0; }
    } else { outlet = 0.0; }
  } else { outlet = 0.0; }
  out.dry.stone_group.z *= 1.0 - ease(0.0, OUTLET_TRANSITION, outlet);
  if (outlet > OUTLET_TRANSITION) {
    out.dry.stone_group = vec4f(outlet_down, 0.0, outlet * ease(OUTLET_TRANSITION, 2.0 * OUTLET_TRANSITION, outlet));
  }
  let open = bed_open(ch, line, e);
  let r = reach_at(e, g, ch, line, open, stone, reach_kind(q, fall, stone, ch.law), junction, edges);
  let runs = 1.0 - mouth;
  let apart = 1.0 - select(0.0, joined(other.x, other.y), other.x > 0.0);
  let seen = ease(FRINGE_PX.x * e, FRINGE_PX.y * e, 2.0 * max(wide, other.w * (1.0 - apart)));
  out.share = r.share * cuts * seen;
  // The bars' colour (`BAR_OF_BED`); the bed seen through the water is the same, soaked (colour_ground.wgsl `soil`).
  let gravel = mix(s.dry.ground, bed_make_at(at, s.dry.place, e, false).soft, BAR_OF_BED * ease(0.0, BAR_SAND_STONE, stone));
  // On its bars the ground is that gravel, bare, rising from the water's edge, as far as they cover the pixel.
  let bars = r.bars * (1.0 - ease(0.0, MOUTH_BARS, mouth)) * seen;
  out.dry.ground = mix(out.dry.ground, bar_ground(gravel * bar_tone(e, g.along, r), r.edge, ch), bars);
  // The floods strand dead wood high on the bars, as much as woody crowns stand about the channel (the trees' share of
  // the ground of its cells, lib/cover_field.wgsl `STANDS`).
  if (bars > 0.0) { out.dry.driftwood = min(field_at(at, STANDS).a, 1.0) * bars * ease(DRIFTWOOD_UP.x, DRIFTWOOD_UP.y, r.up); }
  let bed = out.share + bars;
  out.dry.sand *= 1.0 - bed;
  out.dry.swash *= 1.0 - bed;
  out.dry.rock *= 1.0 - bars;
  out.dry.cover *= 1.0 - bars;
  out.dry.canopy *= 1.0 - bars;
  out.dry.wet *= 1.0 - bars;
  // The water's edge is damp as far as its level swings (`DAMP_SWING`); past that its fringe wets the bar as it rises.
  let damp = damp_of(ch);
  out.dry.over = mix(out.dry.over, BAR_RISE * max(r.edge - damp, 0.0), bars);
  out.dry.small *= 1.0 - BAR_FINES * r.up;
  out.wet.ground = gravel;
  // The banks' light falls on the ground beside the bed, on its bars and on the water under the bank.
  // A cut bank's face is bare soil (`cut_bank`).
  var banks = 1.0;
  if (open > 0.0) {
    banks = mix(1.0, bank_light(e, g, ch, r), open * runs * apart);
    let cut = cut_bank(e, g, ch, r);
    let face = cut.x * open * runs * apart;
    out.dry.cover *= 1.0 - face;
    out.dry.ground = mix(out.dry.ground, out.dry.ground * cut.y, face);
  }
  out.dry.shade *= banks;
  // Where the bed is drawn apart from the water and the water takes a few pixels, its depth shows: its pools and
  // riffles and its bed's shape across it; else its mean depth.
  let resolved = ease(e, 2.0 * e, ch.water) * open;
  let x = r.across;
  out.wet.depth = mix(ch.mean, depth_across(ch, x) * r.flank, resolved);
  // Combine depths in metres before normalizing. A shallow trickle does not leave a deep stripe across
  // the river. Its current turns into the stronger flow as the two profiles overlap.
  out.down = g.down;
  if (other.z > 0.0) {
    let current = out.down * out.wet.depth + junction.down * other.z;
    out.down = current / max(length(current), 1e-6);
    out.wet.depth = max(out.wet.depth, other.z);
  }
  var thick = out.wet.depth / (BED_MIDDLE * ch.mean);
  if (resolved > 0.0) {
    // (Below a step's white water a steep reach's water lies in a pool: slower, and `STEP_POOL` deeper.)
    let signs = flow_signs(e, g.along, x, ch, r.steep, fall, stone, out.wet.depth);
    let pool = 1.0 + STEP_POOL * resolved * (r.steep - signs.z);
    out.wet.depth *= pool;
    thick *= pool;
    out.flow = resolved * runs * signs;
  }
  // (A channel too narrow for its bed's shape to show is coloured as the river's deep water.)
  out.water = vec2f(mix(1.0, thick, resolved * runs), resolved * runs * apart * (1.0 - ease(0.0, EDGE_M, (1.0 - abs(x)) * ch.water)));
  out.wet.stony *= runs;
  out.wet.blocks *= runs;
  out.wet.sand = 0.0;
  out.wet.cover = vec4f(0.0);
  // The bed's slope across the water, d(depth)/d(distance from its middle) along that distance's own slope; where the
  // water is narrower than a pixel its banks do not show.
  let from_middle = g.d_slope * sign(g.sd) * sign(g.sd - ch.middle);
  let bank = 2.0 * BED_MIDDLE * ch.mean * ch.deep * abs(x) / ch.water * from_middle * select(0.0, 1.0, abs(x) < 1.0) * resolved;
  out.wet.slope = length(g.slope + bank) * earth.look.x;
  out.wet.shade = hill_shade(g.slope + bank, EXAGGERATE * earth.look.x) * banks;
  // Water too narrow for its pools and riffles to show is as broken as a reach on the mean (river_water.wgsl).
  out.flow.x += (1.0 - resolved) * runs * ROUGH_FAR;
  out.shaped = resolved * runs;
  return out;
}
