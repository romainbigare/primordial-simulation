// The ground without its photographs and things (detail.wgsl, things.wgsl, afloat.wgsl), for the programs that draw the world's
// ground but none of it up close (the tape's view, the map's classes): the colour the world gives it alone.
fn soil_detail(p: Spot) -> vec3f { return vec3f(1.0); }
fn rock_detail(e: f32) -> vec3f { return vec3f(1.0); }
fn rock_shows(e: f32) -> f32 { return 0.0; }
fn snow_texture(e: f32) -> vec3f { return vec3f(1.0); }
fn dry_filler(g: vec3f, p: Spot, bare: f32) -> vec3f { return g; }
fn objects(g: vec3f, p: Spot, bare: f32) -> vec3f { return g; }
fn afloat(water: vec3f, p: Spot) -> vec3f { return water; }
// No stone is drawn as a thing: the stones are the tone they give the ground (stone.wgsl `stones`).
fn stone_sprites() -> bool { return false; }
fn stone_sprite(out: vec4f, p: Placed, s: Stony, e: f32, shows: f32, tone: vec3f, water: Awash) -> vec4f { return out; }
// A flat surface of water with no foam's lace (tex.wgsl `waves_read`, `wave_patch`, `waves_shown`, `foam_read`, `foam_fine`).
fn waves_read(e: f32, drift: vec2f, mottle: f32) -> vec3f { return vec3f(0.0, 0.0, 1.0); }
fn wave_patch(e: f32) -> f32 { return 0.0; }
fn waves_shown(e: f32) -> f32 { return 0.0; }
fn foam_read(e: f32, drift: vec2f) -> vec2f { return vec2f(-1.0, 0.5); }
fn foam_fine(e: f32, drift: vec2f) -> f32 { return 0.5; }
// No flood's water is drawn (flood_map.wgsl `flood_over_water`): the lake's.
fn flood_over_water(water: vec3f, bed: vec3f, p: Spot) -> vec3f { return water; }
