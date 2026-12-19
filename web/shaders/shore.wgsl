// uses: draw.wgsl ragged.wgsl water.wgsl style.wgsl land.wgsl land_tile.wgsl land_fields.wgsl land_cells.wgsl land_soil.wgsl land_state.wgsl season.wgsl between.wgsl rock.wgsl rock_flows.wgsl rock_channel.wgsl
// The ground's fine height and standing liquid over a window of the world, a texel each, for the page to read back
// (web/src/map.ts `groundWindow`, the Ground look's accessor for the tools that draw over the map on a GPU of their own:
// the waves). Red and green: the height as a 16-bit number, to 0.0625 m, over `HEIGHT_MIN_M`; blue: the depth of the
// standing liquid over the ground, as the square root of its share of `DEPTH_MAX_M`; alpha: whether a tile of the ground holds it.

// The window: its north-west corner and its size, m from the map's north-west corner.
struct Window { rect: vec4f }
@group(0) @binding(2) var<uniform> window: Window;

// The lowest height held, m, and its range (a 16-bit number of 1/16 m); the deepest liquid held, m.
const HEIGHT_MIN_M = -256.0; const HEIGHT_RANGE_M = 4096.0; const DEPTH_MAX_M = 64.0;

@fragment fn fs(v: Varying) -> @location(0) vec4f {
  let at = window.rect.xy + (v.px / draw.size) * window.rect.zw;
  // (Through a spline, as the map shades it: the contours of a height read bilinearly are straight stretches.)
  let g = ground_at(at, true);
  let h = u32(round(clamp((g.h - HEIGHT_MIN_M) / HEIGHT_RANGE_M, 0.0, 1.0) * 65535.0));
  let depth = sqrt(clamp(standing(g) / DEPTH_MAX_M, 0.0, 1.0));
  // (Alpha: 1 where a tile of the ground holds the point, 0.5 where only the cells' mean heights do.)
  return vec4f(f32(h >> 8u) / 255.0, f32(h & 255u) / 255.0, depth, select(0.5, 1.0, page_at(at).x >= 0.0));
}
