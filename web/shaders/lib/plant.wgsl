// A plant the marks draw (mark.wgsl decides it, models.wgsl draws it): its numbers, the forms of a tree's crown its
// kind's numbers choose (web/src/form.ts) and how it stands up on the map from its foot.

// A plant: its foot, m from the draw's corner; its crown's width and its height, m; how closed its crown is in leaf; its colour
// and its walls' share; its own random numbers; its design (style.ts `DESIGN`); its form (form.ts `Form`) and how
// surely; its lean (a share of its height, east and south); how far from its foot it may reach sideways and up, m; how dry its kind's
// ground and how tender to frost it is, 0..1 each (form.ts `Form`); the share of its leaves left this season; how
// wet its kind's ground, 0..1; how deep liquid stands over its foot, m (0: on land; mark.wgsl `decide`); and how much of
// the sea influences its foot, how exposed its soil is and how much its kind sheds its leaves, 0..1.
struct Plant {
  at: vec2f, d: f32, h: f32, closed: f32, rgb: vec3f, wood: f32, r: vec3f, design: f32,
  form: f32, sure: f32, lean: vec2f, reach: f32, up: f32, dry: f32, tender: f32, left: f32, wet: f32, wades: f32, salt: f32, exposed: f32, sheds: f32,
}

// A plant's own draw among the sets its kind's numbers choose between (models.wgsl `model_set`, mark.wgsl `plant_of`),
// from its random numbers: one draw for all of them, so a plant drawn soft is a tree from its first height.
fn set_draw(r: vec3f) -> f32 { return fract(r.x * 31.7); }
// A second draw of its own, apart from that one, for whether its kind's tenderness to frost lets it be drawn soft
// (models.wgsl `model_set`).
fn tender_draw(r: vec3f) -> f32 { return fract(r.z * 41.3); }
// A wading tree's own draw for salt tolerance at the boundary between river and sea.
fn shore_draw(r: vec3f) -> f32 { return fract(r.y * 23.0 + r.x * 11.0); }
// The family within a form (acacia or baobab, cabbage tree or cycad), or a tree's height at maturity.
fn family_draw(r: vec3f) -> f32 { return fract(r.z * 29.9 + r.x * 3.3); }
// Whether a plant of a kind that sheds is drawn shedding.
fn shed_draw(r: vec3f) -> f32 { return fract(r.y * 53.1 + r.z * 5.7); }
// Whether a plant of a kind tender to frost is drawn as a succulent (`succulent_share`).
fn succulent_draw(r: vec3f) -> f32 { return fract(r.x * 17.3 + r.y * 7.1); }
// Whether a kind's number `v` lies under `edge` for its plant of set draw `u`: the edge moved by its draw up to half of
// `spread` either way, so as `v` moves through that band the kind's plants cross it one by one, never all at once.
fn under_edge(v: f32, edge: f32, spread: f32, u: f32) -> bool { return v + spread * (u - 0.5) < edge; }

// A woody plant `TREE_M` tall or taller, m, is a tree, a lower one a bush.

// The forms (form.ts `Form`).
const ROUND = 0; const CONE = 1; const COLUMN = 2; const UMBRELLA = 3; const TIERED = 4; const LOBED = 5; const PALM = 6;
// A plant stands up `STAND` of its height on the map; a bush is as deep as `BUSH_DEEP` of its width.
const BUSH_DEEP = 0.45;

// Baked foliage uses the same material boundary in upright trees, cast shadows and fallen crowns.
fn leaf_fraction(rgb: vec3f) -> f32 {
  return smoothstep(LEAF_GREEN.x, LEAF_GREEN.y, rgb.g / max(rgb.r + rgb.g + rgb.b, 1e-4));
}

// As a spray turns to the light, its upper planes take the yellow of direct sun.
// The underside sees cool skylight through the canopy. Keep the luminance of the
// kind in both tints so the mass of leaves reads like the distant field.
const LEAF_SKY = vec3f(0.14, 1.08, 2.15);
const LEAF_SUN = vec3f(1.19, 0.95, 0.45);
const LEAF_SHADOW_RANGE = vec2f(0.32, 0.95);
const LEAF_SUN_RANGE = vec2f(1.08, 1.94);
fn spray_light(base: vec3f, strength: f32) -> vec3f {
  let shade = 1.0 - smoothstep(LEAF_SHADOW_RANGE.x, LEAF_SHADOW_RANGE.y, strength);
  let sun = smoothstep(LEAF_SUN_RANGE.x, LEAF_SUN_RANGE.y, strength);
  // Ochre autumn leaves and dark bare twigs retain their seasonal pigments.
  let fresh = max(base.g - base.r, 0.0);
  let tint = (LEAF_SKY - 1.0) * shade + (LEAF_SUN - 1.0) * sun;
  return strength * max(base + tint * fresh, vec3f(0.0));
}
