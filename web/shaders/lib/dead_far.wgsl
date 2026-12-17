// The dead trees of a patch seen from afar, in the ground's colour (a part of no variant: dead trees stand where no fire burnt).
// Far away, where they are not drawn one by one (cover.wgsl, snag.wgsl), the Earth view draws the dead trees standing
// on a patch as specks of their bark and shadow (cover_field.wgsl `specks`), as many as the marks draw near: one at
// most a cell of the trees' lattice (fire.wgsl `dead_in_cell`), each as wide as the ground one covers (fire.wgsl
// `dead_seen_w`).
const DEAD_BARK = vec3f(0.035, 0.032, 0.03);

// The dead trees standing at spot p as its field is read (cover_patch.wgsl `dead_here`: the rest of the cells' and its
// patch's over the share of it the patch takes) seen from afar, in the Earth view, where it lies dry: specks as many as
// their walls make, those of a burn spread over its cell on the land it burnt (fire_burn.wgsl `dead_on_scar`), as far as the
// marks do not draw them one by one, and no more than the marks would. The fire's numbers there are `f`, where `fired`
// (`burnt_spot`). Where no square holds the trees' lattice (side 0), the marks draw no dead tree, nor do the specks.
fn dead_far(p: Spot, f: FireAt, fired: bool) -> Spot {
  var q = p;
  let side = cover_look.sides[STANDS];
  if (p.depth > 0.0 || !styled() || side <= 0.0) { return q; }
  let dead = dead_here();
  if (dead.x <= 0.0 || dead.y <= 0.0) { return q; }
  // (Drawn one by one as they take pixels enough, by the test the marks take them by: mark_dead.wgsl `dead_decided`.)
  let w = dead_seen_w(dead.y);
  let near = cover_look.shown[STANDS] * as_crown(w, p.e);
  if (near >= 1.0) { return q; }
  var on_scar = 1.0;
  if (cell_patch == 0 && fired) { on_scar = dead_on_scar(f, dead.z, p.scar.x); }
  let per_m2 = min(on_scar * dead_in_cell(p.at, dead.x / snag_kg(dead.y), side), 1.0) / (side * side);
  let seen = specks(p.at, w, per_m2 * 0.25 * PI * w * w, p.e, 89);
  let share = seen.on * (1.0 - near);
  q.cover = vec4f(DEAD_BARK * seen.tone * share + q.cover.rgb * (1.0 - share), share + q.cover.a * (1.0 - share));
  return q;
}

