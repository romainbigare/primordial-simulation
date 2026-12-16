// uses: draw.wgsl
// The plates' scratch (web/src/plate-arrays.ts `scratch`) copied texel for texel into a plate's layers: its first layer into the colour, its second into the
// first of the water's numbers, and no trees (the trees' depth bytes 0). A pass never draws into a layer of an array it reads, so what is drawn of a plate is
// drawn into the scratch first and laid into the plate by the pass that writes it: the ground where no plant cover is drawn over it (web/src/plate-draw.ts), and
// a plate's water lit at the real time (web/src/beat.ts), which draws into the colour alone. (A target the draw has none for takes nothing.)

@group(0) @binding(46) var plate_scratch: texture_2d_array<f32>;

struct Copied { @location(0) colour: vec4f, @location(1) motion: vec4f, @location(2) depth: vec4f }
@fragment fn fs(v: Varying) -> Copied {
  let t = vec2i(v.px);
  return Copied(textureLoad(plate_scratch, t, 0, 0), textureLoad(plate_scratch, t, 1, 0), vec4f(0.0));
}
