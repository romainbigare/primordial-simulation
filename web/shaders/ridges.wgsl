// uses: draw.wgsl
// One strip per terrain quad, in order north to south. Orthographic sight
// lines stay in a column. Where a ridge folds across itself the nearer
// (southern) face draws last, the same intersection as RidgeMesh.planY.
@group(0) @binding(51) var ridge_nodes: texture_2d<f32>;
@group(0) @binding(2) var ridge_paint: texture_2d<f32>;
@group(0) @binding(3) var ridge_sampler: sampler;

struct Ridge {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) grade: vec3f,
}

@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> Ridge {
  let cells = max(textureDimensions(ridge_nodes), vec2u(2u)) - 1u;
  let index = vec2u(n % cells.x, n / cells.x) + vec2u(i & 1u, i >> 1u);
  let uv = vec2f(index) / vec2f(cells);
  let node = textureLoad(ridge_nodes, vec2i(index), 0);
  // Rotate south and up about the east axis. The source is the full
  // ground footprint of the tilted camera, with the sight plane at its centre.
  let south = (uv.y - 0.5) * draw.rect.w;
  let rise = node.x * draw.rect.z;
  let y = south * draw.src.x - rise * draw.src.y;
  var v: Ridge;
  v.pos = vec4f(2.0 * uv.x - 1.0, -2.0 * y / draw.size.y * draw.flip, 0.0, 1.0);
  v.uv = uv;
  v.grade = node.yzw;
  return v;
}

// Warm direct light from the north-west, cool sky on the lee slope.
// The material already holds local contact and cast shadows.
const SUN_WASH = vec3f(0.19, 0.148, 0.082);
const SKY_WASH = vec3f(0.34, 0.286, 0.191);
const HOLLOW = 0.17;
// Mineral faces catch less snow than the gentle tops. Only bare, nearly
// neutral high values receive this treatment. Water and green cover keep
// their own pigments.
const ROCK_FACE = vec3f(0.54, 0.385, 0.318);
const SNOW_GRADE = vec2f(0.45, 1.50);
@fragment fn fs(v: Ridge) -> @location(0) vec4f {
  let colour = textureSampleLevel(ridge_paint, ridge_sampler, v.uv, 0.0).rgb;
  let normal = normalize(vec3f(-v.grade.xy, 1.0));
  let key = vec3f(-0.530, -0.848, draw.src.z);
  let direct = clamp(dot(normal, key) / key.z - 1.0, -1.0, 1.0);
  let tint = 1.0 + max(direct, 0.0) * SUN_WASH + min(direct, 0.0) * SKY_WASH;
  let grade = length(v.grade.xy);
  let exposed = smoothstep(SNOW_GRADE.x, SNOW_GRADE.y, grade) * draw.rect.x;
  let snow = smoothstep(0.51, 0.84, min(colour.r, min(colour.g, colour.b)));
  let rock = ROCK_FACE * (0.8 + 0.34 * colour.g);
  let pigment = mix(colour, rock, snow * exposed * 0.68);
  return vec4f(pigment * mix(vec3f(1.0), tint * (1.0 - HOLLOW * v.grade.z), draw.src.w), 1.0);
}
