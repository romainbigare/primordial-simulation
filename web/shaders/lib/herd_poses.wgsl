// The pose a body of the live map is drawn in (members.wgsl), from its key (web/src/walk/walk-types.ts `MotionKey`): the frame of its walk
// or run as far as it has gone, or a pose it stands in (head up, head down, lying, dead), facing where it heads. An animal that has
// not the pose baked is drawn in the nearest it has (`pose_drawn`).

// The frame of animal `ent`'s cycle `pose` (`POSE_WALK`, `POSE_RUN`) at `steps` strides.
fn cycle_frame(ent: i32, pose: i32, steps: f32) -> i32 { return i32(floor(fract(steps) * f32(max(pose_frames(ent, pose_drawn(ent, pose)), 1)))); }

// The cell of animal `ent` in the pose of a key, `steps` strides into its cycle where the pose is one, facing the unit vector `heading`
// (east, south).
fn key_cell(ent: i32, pose: i32, steps: f32, heading: vec2f) -> Cell {
  let cycle = pose == POSE_WALK || pose == POSE_RUN;
  return pose_cell(ent, pose, select(0, cycle_frame(ent, pose, steps), cycle), heading);
}
