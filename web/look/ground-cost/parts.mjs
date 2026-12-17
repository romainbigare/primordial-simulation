// The parts of the ground program (web/shaders/land.wgsl) the ground-cost bench turns off, one at a time. Bench only: the page's own shaders are
// never touched. A part is a list of edits of the WGSL text, made before web/shade translates it; a function that is stubbed returns its neutral
// value (nothing added, nothing drawn), so the compiler can drop it and what only it reads. What a part's switch also drops is an estimate.
//   ['stub', file, fn, expr]   the body of `fn` in lib/file becomes `{ return expr; }` (no `expr`: an empty body)
//   ['text', file, from, to]   the text `from` (once) in lib/file becomes `to`
// `files` are the WGSL files a part owns (for its line count).

export const PARTS = {
  rivers: {
    about: 'rivers and channels: the channel through a point, its banks, its water, its bed, its stones',
    files: ['river.wgsl', 'river_spots.wgsl', 'river_water.wgsl', 'rock_channel.wgsl', 'rock_flows.wgsl', 'flow.wgsl'],
    edits: [
      ['stub', 'live_land_spots.wgsl', 'land_channel', 'LandChannel(0.0, 0.0, false, Next(lg.reach, 0.0), vec2f(0.0))'],
      ['stub', 'rock_channel.wgsl', 'channel_of', 'Channel(0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0)'],
      ['stub', 'river_spots.wgsl', 'river_spots', 's'],
      ['stub', 'river_spots.wgsl', 'riparian', '0.0'],
      ['stub', 'river_water.wgsl', 'river_on', 'Shaded(g.rgb, 1.0, BARE)'],
      ['stub', 'live_map.wgsl', 'other_of', 'vec4f(0.0)'],
    ],
  },
  gullies: {
    about: 'gullies and rills (the branching cuts in steep ground) and the dry washes',
    files: ['gullies.wgsl', 'hollows.wgsl'],
    edits: [
      ['stub', 'gullies.wgsl', 'gullies', 'Gullies(0.0, vec2f(0.0), 0.5, 0.5, 0.5, 0.0)'],
      ['stub', 'gullies.wgsl', 'braids', '0.0'],
    ],
  },
  herbs: {
    about: 'herbs, sward, field and patch cover: the low plants, their lush look, their clumps, their tufts',
    files: ['cover_herbs.wgsl', 'cover_sward.wgsl', 'cover_patch.wgsl', 'cover_roots.wgsl', 'cover_layers.wgsl', 'lush.wgsl', 'clumps.wgsl'],
    edits: [
      ['stub', 'cover_field.wgsl', 'low_cover', 'vec4f(0.0)'],
      ['stub', 'lush.wgsl', 'lush_of', '0.0'],
      ['stub', 'lush.wgsl', 'herb_mottle', 'vec3f(1.0)'],
      ['stub', 'lush.wgsl', 'herb_drift', 'vec3f(0.0)'],
    ],
  },
  crowns: {
    about: 'the far-field crowns of the trees (the lattice of stands, their grain, their clumps) and the felling force',
    files: ['crowns.wgsl', 'felled.wgsl'],
    edits: [
      ['text', 'cover_field.wgsl', 'dst = lattice_field(at, e, STANDS, h.trees, h.wide, b, h.hold[STANDS], h.leafy[STANDS], dst, h.tc, 0.0, 0.0);', ''],
      ['stub', 'felled.wgsl', 'force_at', 'Force(0.0, 0.0, vec2f(0.0), 1.0)'],
    ],
  },
  detail: {
    about: 'fine detail: the photographs and carpets of soil, rock and sand (detail_*, tex)',
    files: ['detail.wgsl', 'detail_soil.wgsl', 'detail_grass.wgsl', 'tex.wgsl'],
    edits: [
      ['stub', 'detail_soil.wgsl', 'soil_detail', 'vec3f(1.0)'],
      ['stub', 'detail_grass.wgsl', 'rock_detail', 'vec3f(1.0)'],
      ['stub', 'detail_grass.wgsl', 'grass_detail', 'vec3f(1.0)'],
      ['stub', 'detail.wgsl', 'detail', 'vec3f(1.0)'],
      ['stub', 'detail.wgsl', 'detail_turned', 'vec3f(1.0)'],
      ['stub', 'detail.wgsl', 'carpet', 'vec3f(1.0)'],
      ['stub', 'tex.wgsl', 'photo', 'vec3f(1.0)'],
      ['stub', 'tex.wgsl', 'photo_light', '1.0'],
    ],
  },
  things: {
    about: 'things on the ground: stones, sticks, lichen and moss mats, sprites and snags',
    files: ['things.wgsl', 'sprites.wgsl', 'snag_sprites.wgsl', 'heights.wgsl'],
    edits: [
      ['stub', 'things.wgsl', 'objects', 'g'],
      ['stub', 'things.wgsl', 'bed_photos', 'under'],
      ['stub', 'things.wgsl', 'stone_sprite', 'out'],
      ['stub', 'detail_snow.wgsl', 'dry_filler', 'g0'],
    ],
  },
  fire: {
    about: 'fire, burn scars, trails and the small god tools\' marks',
    files: ['fire.wgsl', 'fire_burn.wgsl', 'burn.wgsl', 'trail.wgsl', 'blows.wgsl'],
    edits: [
      ['stub', 'burn.wgsl', 'burnt_spot', 'p'],
      ['stub', 'burn.wgsl', 'burnt_floor', 'vec4f(c, 0.0)'],
      ['stub', 'burn.wgsl', 'sooted', 'c'],
      ['stub', 'live_spots.wgsl', 'trodden', 'p'],
      ['stub', 'live_spots.wgsl', 'blown', 'p'],
    ],
  },
  rock: {
    about: 'rock, stone, crag and relief: the bed, scree and channel stones, the rock face and the fine noise relief',
    files: ['rock.wgsl', 'stone.wgsl', 'crag.wgsl', 'relief.wgsl'],
    edits: [
      ['text', 'relief.wgsl', 'if (shows_at(RELIEF_LONGEST_M, e) <= 0.0)', 'if (true)'],
      ['stub', 'live_spots.wgsl', 'stony', 's'],
      ['stub', 'stone.wgsl', 'stones', 'vec4f(0.0)'],
      ['stub', 'crag.wgsl', 'rock_face', 'bed'],
      ['stub', 'crag.wgsl', 'floor_of', 'c'],
      ['stub', 'crag.wgsl', 'lag_of', '0.0'],
      ['stub', 'live_land_spots.wgsl', 'channel_stones', 'Stones(p0, 0.0, 0.0)'],
      ['stub', 'rock.wgsl', 'bed_make_at', 'Make(vec3f(0.0), vec3f(0.0))'],
    ],
  },
  water: {
    about: 'water and flood: standing liquid, its colour and waves, puddles, the flood\'s sheet, floating leaves',
    files: ['water.wgsl', 'motion.wgsl', 'running.wgsl', 'flood.wgsl', 'flood_ways.wgsl', 'flood_map.wgsl', 'afloat.wgsl'],
    edits: [
      ['stub', 'land_state.wgsl', 'flood_over', '0.0'],
      ['stub', 'rock_flows.wgsl', 'flood_at', 'vec4f(0.0)'],
      ['stub', 'colour.wgsl', 'under_liquid', 'Shaded(g.rgb * lit, lit, BARE)'],
      ['stub', 'colour.wgsl', 'puddles', 'Puddle(0.0, 0.0, vec2f(0.0), 0.0)'],
      ['stub', 'afloat.wgsl', 'afloat', 'water'],
    ],
  },
  ice: {
    about: 'ice and snow: the snow share, its texture, standing ice and floes',
    files: ['ice.wgsl', 'detail_snow.wgsl', 'land_state.wgsl'],
    edits: [
      ['stub', 'ice.wgsl', 'ice_cover', '0.0'],
      ['stub', 'ice.wgsl', 'ice_on', 'water'],
      ['stub', 'detail_snow.wgsl', 'snow_texture', 'vec3f(1.0)'],
      ['stub', 'land_state.wgsl', 'snow_at', 'share'],
    ],
  },
  colour: {
    about: 'the colour and style work: tints, relief light, the painted look, the dry shade',
    files: ['colour_spot.wgsl', 'colour.wgsl', 'colour_ground.wgsl', 'style.wgsl'],
    edits: [
      ['stub', 'colour_ground.wgsl', 'lit_by', 'c * lit'],
      ['stub', 'colour_ground.wgsl', 'lit_at', '1.0'],
      ['stub', 'style.wgsl', 'bare_tint', 'vec3f(1.0)'],
      ['stub', 'style.wgsl', 'relief_tint', 'c * lit'],
      ['stub', 'style.wgsl', 'painted', 'c'],
      ['stub', 'style.wgsl', 'dry_shade', '1.0'],
    ],
  },
};

/** Cuts of the program after a stage, to say where the pipeline's cost lies (not parts: what a stage costs with the stages after it gone). */
export const STAGES = {
  // The program ends after `land_spots`: the ground's tiles, relief, channel, water, cover and marks are read; no colour is made.
  spots: {
    about: 'stage cut: only land_spots (tiles, relief, channel, water, cover) is worked out; no colour',
    edits: [['text', 'live_map.wgsl', 'let spots = land_spots(at, earth.frame.w);',
      'let spots = land_spots(at, earth.frame.w);\n  if (true) { let a = spots.dry; let b = spots.wet; return vec4f(a.z * 1e-4 + a.slope + a.shade + a.fill + a.snow + a.rock + a.loose + a.deposit.x + a.depth + spots.pool, dot(a.cover, vec4f(1.0)) + a.canopy + a.low + a.shed + a.scar.x + a.trail + a.hollow + a.basin + a.wash + spots.fold + spots.rill + spots.tone, b.depth + b.river_depth + spots.share + spots.horizon + spots.knob.x + spots.damp + a.grain.x + a.over + a.wet + a.stony + a.stone, 1.0); }']],
  },
  // The plants share at each texel (the ground's own: `ground_of` ends at 1) is the colour's red: the bench counts the texels the cover hides.
  probe: {
    about: 'diagnostic, not a part: the share of the texel the plants cover, in the red byte',
    edits: [['text', 'live_map.wgsl', 'let spots = land_spots(at, earth.frame.w);',
      'let spots = land_spots(at, earth.frame.w);\n  if (true) { return Mapped(vec4f(clamp(spots.dry.cover.a * stands_in(spots.dry.depth, 0.0), 0.0, 1.0), 0.0, 0.0, 1.0), vec4f(0.0)); }']],
  },
  // The ground's colour is made (`ground_for`) but the colour of the liquid and the style are not.
  ground: {
    about: 'stage cut: land_spots and ground_for (the ground\'s own colour); no liquid colour, no style',
    edits: [
      ['text', 'live_map.wgsl', 'if (k == LAYER_RIVER) { o = river_on(p, g, spots.flow, spots.water, spots.down, spots.shaped); } else { o = colour_on(p, g); }',
        'o = Shaded(g.rgb * (1.0 + g.bare + g.seen + g.peat + g.warm + g.grain.x), 1.0, g.kind);'],
    ],
  },
};

/** The WGSL text `src` of a lib file with the edit `edit` made; throws where a stub's function or a text is not found exactly once. */
export function apply(src, edit, name) {
  const [kind, , target, replacement] = edit;
  if (kind === 'text') {
    const at = src.indexOf(target);
    if (at < 0 || src.indexOf(target, at + 1) >= 0) throw new Error(`${name}: text not found once: ${target.slice(0, 60)}`);
    return src.slice(0, at) + replacement + src.slice(at + target.length);
  }
  const head = new RegExp(`^fn ${target}\\(`, 'm').exec(src);
  if (!head) throw new Error(`${name}: no fn ${target}`);
  // The body opens at the first `{` after the parameters' closing `)` (a return type holds none), and closes at its match (comments are skipped).
  let depth = 0, i = head.index, params = 0, open = -1;
  for (; i < src.length; i++) {
    if (src.startsWith('//', i)) { i = src.indexOf('\n', i); continue; }
    const c = src[i];
    if (c === '(') params++;
    else if (c === ')') params--;
    else if (c === '{' && params === 0) { open = i; break; }
  }
  for (i = open; i < src.length; i++) {
    if (src.startsWith('//', i)) { i = src.indexOf('\n', i); continue; }
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return src.slice(0, open) + (replacement === undefined ? '{ }' : `{ return ${replacement}; }`) + src.slice(i + 1);
}
