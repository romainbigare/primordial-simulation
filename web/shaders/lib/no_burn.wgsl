// No marks of fire (burn.wgsl), for the maps where none is known (a tape's map, earth.wgsl, and its classes,
// class.wgsl) and the plates of the ground program that hold none (land.wgsl `part marks`): their programs hold none of the marks' code.
fn burnt_floor(c: vec3f, p: Spot) -> vec4f { return vec4f(c, 0.0); }
fn sooted(c: vec3f, p: Spot) -> vec3f { return c; }
