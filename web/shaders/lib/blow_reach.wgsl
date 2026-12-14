// How far a tree a boot's print laid flat (blows.wgsl `blows_foot`) reaches over the ground (blow_mats.wgsl draws it): its crown, pressed out, lies
// wider than it stood, `MAT_RADIUS` of the crown sprite's width from its foot, and its torn leaves lie beyond that by `SCRAP_REACH` of it, at most
// `SCRAP_FAR_M` m. The marks' decision widens the plant's box to it (mark_plant.wgsl `mark_box`), so the mat is drawn whole, not cut at the standing sprite's edge.
const MAT_RADIUS = 0.62; const SCRAP_REACH = 1.6; const SCRAP_FAR_M = 4.0;
fn mat_radius(fit: ModelFit) -> f32 { return MAT_RADIUS * fit.w; }
fn crushed_reach(q: Plant) -> f32 {
  let r = mat_radius(model_fit(q));
  return r + min(SCRAP_REACH * r, SCRAP_FAR_M);
}
// How far the splinters of a dead tree `h` m tall a print broke lie from its foot: its height's `SPLINTER_REACH` share, at most `SCRAP_FAR_M` m.
const SPLINTER_REACH = 0.4;
fn splinter_reach(h: f32) -> f32 { return min(SPLINTER_REACH * h, SCRAP_FAR_M); }
