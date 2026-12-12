// The view block of the live layer (web/src/live-view.ts), written once a frame and read by every live program: where the screen lies on the map.
// A place is a map square and the metres into it, so it keeps its digits at any zoom (a square is a few kilometres: a float holds its metres to
// a tenth of a millimetre), and the target's pixel of a place is `to_screen`.
struct LiveView {
  // The map square at the target's top-left pixel (x, y: whole numbers) and the metres into it (z, w).
  corner: vec4f,
  // The target's pixels a metre takes, its pixels a css px takes, the metres a square takes, and the page's real time (s, wrapped at `REAL_WRAP_S`: lib/live_time.wgsl).
  scale: vec4f,
  // Where the slow picture lies on the target (px: x, y, width, height), whose trees' depth lib/trees_read.wgsl reads.
  pic: vec4f,
}
@group(0) @binding(42) var<uniform> live_view: LiveView;

// The metres a pixel of the target takes.
fn view_mpp() -> f32 { return 1.0 / live_view.scale.x; }

// The place `metres` into map square `square`, as metres from the target's corner (east, south).
fn view_metres(square: vec2f, metres: vec2f) -> vec2f {
  return (square - live_view.corner.xy) * live_view.scale.z + (metres - live_view.corner.zw);
}

// The target's pixel of the place `metres` into map square `square`.
fn to_screen(square: vec2f, metres: vec2f) -> vec2f { return view_metres(square, metres) * live_view.scale.x; }

// The metres from the map's corner of the target's corner, in the frame of `tile_at`.
fn view_world() -> vec2f { return live_view.corner.xy * live_view.scale.z + live_view.corner.zw; }

// The page's real time, s, wrapped at `REAL_WRAP_S` (lib/live_time.wgsl).
fn view_now() -> f32 { return live_view.scale.w; }
