// The marks the page lays on the ground in the draw (a part of the ground program, land.wgsl `part marks`: its twin is
// no_marks_on.wgsl, which the plates that hold none are drawn with): the animals' trails and the small god tools' marks, with
// the relief of the tools' marks.

// What a trail does to the ground it lies on, by the ground the spot already draws: under crowns (`TRAIL_WOOD`, the canopy from
// where to where it closes) it is a gap in the cover, bare soil and litter; on a sward (`TRAIL_SWARD`, its cover) the plants of its core
// are trodden away to bare packed soil, and in the verge about it the grass lies lodged, still there (`TRAIL_LODGED_KEEP` of it) and
// paler (`TRAIL_LODGED_LIGHT`); on sand it scuffs the ground darker (`TRAIL_SCUFF`); on bare rock it is
// none.
const TRAIL_WOOD = vec2f(0.25, 0.6); const TRAIL_SWARD = vec2f(0.3, 0.7);
const TRAIL_LODGED_KEEP = 0.6; const TRAIL_LODGED_LIGHT = 0.5; const TRAIL_SCUFF = 0.15;

// Spot `p` with the trail on dry ground at it, as the ground it lies on is worn by it (`Spot.trail` is the share left to bare, packed
// soil and litter, read by colour_ground.wgsl `ground_of`).
fn trodden(p: Spot) -> Spot {
  var q = p;
  if (p.depth > 0.0) { return q; }
  let w = trail_at(p.at, p.e) * (1.0 - min(p.rock, 1.0));
  if (w.z <= 0.0) { return q; }
  let t = w.x;
  let wood = ease(TRAIL_WOOD.x, TRAIL_WOOD.y, min(p.canopy, 1.0));
  let sward = (1.0 - wood) * ease(TRAIL_SWARD.x, TRAIL_SWARD.y, p.cover.a) * (1.0 - min(p.sand, 1.0));
  let bare = mix(t, w.y, sward);
  let lodged = w.z * (1.0 - w.y) * sward;
  q.trail = bare;
  let living = mix(1.0 - t, (1.0 - w.y) * (1.0 - (1.0 - TRAIL_LODGED_KEEP) * lodged), sward);
  q.cover = vec4f(p.cover.rgb * living * (1.0 + TRAIL_LODGED_LIGHT * lodged), p.cover.a * living);
  q.low = p.low * (1.0 - bare);
  q.ground = p.ground * (1.0 - TRAIL_SCUFF * t * min(p.sand, 1.0));
  return q;
}

// What a tool's mark (blows.wgsl) does to the ground it lies on, as the ground it lies on is: where it tears the ground bare (`w.x`) no plant is left
// and the soil shows, fresh, darker and wet (`BLOW_FRESH_DARK`, `BLOW_FRESH_WET` of the way to soaked) as long as it is young; where it lays the plants flat (`w.y`) they lie lodged, `BLOW_LODGED_KEEP` of them there, paler and yellower (`BLOW_LODGED_LIGHT`), and the soil under them is pressed as far as `BLOW_PRESSED`.
const BLOW_LODGED_KEEP = 0.7; const BLOW_LODGED_LIGHT = vec3f(0.3, 0.25, 0.0); const BLOW_PRESSED = 1.0; const BLOW_FRESH_DARK = 0.4; const BLOW_FRESH_WET = 0.75;
fn blown(p: Spot) -> Spot {
  var q = p;
  if (p.depth > 0.0 || blow_count() == 0) { return q; }
  let w = blows_on(pix_origin, pix_local, p.e) * (1.0 - min(p.rock, 1.0));
  if (w.x <= 0.0 && w.y <= 0.0) { return q; }
  let living = (1.0 - w.x) * (1.0 - (1.0 - BLOW_LODGED_KEEP) * w.y);
  q.cover = vec4f(p.cover.rgb * living * (vec3f(1.0) + BLOW_LODGED_LIGHT * w.y), p.cover.a * living);
  q.low = p.low * (1.0 - w.x);
  q.canopy = p.canopy * (1.0 - w.x);
  q.trail = max(p.trail, BLOW_PRESSED * w.y);
  q.ground = p.ground * (1.0 - BLOW_FRESH_DARK * w.z * w.x);
  q.wet = max(p.wet, BLOW_FRESH_WET * w.z * w.x);
  return q;
}

// The relief of the tools' marks (blows.wgsl) added to the ground's fine relief `fine` and to the horizon `horizon` of its
// self-shade: their height and slope are the ground's own relief, and their shade its own.
fn blown_relief(fine: Relief, horizon: f32, e: f32) -> Marked {
  var m = Marked(fine, horizon);
  if (blow_count() > 0) {
    let blow = blows_relief(pix_origin, pix_local, e);
    m.fine.h += blow.h;
    m.fine.slope += blow.slope;
    m.fine.knob = vec2f(fine.knob.x + blow.h, length(vec2f(fine.knob.y, length(blow.slope))));
    m.horizon = max(horizon, blow.horizon);
  }
  return m;
}
