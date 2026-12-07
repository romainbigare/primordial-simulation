// The pose a body of the live map is drawn in (members.wgsl), from its key (web/src/walk-types.ts `MotionKey`): the frame of its walk
// as far as it has gone, a pose it stands in (head up, head down), or lying dead, facing where it heads. An animal that has not the
// pose baked stands.

// The poses of web/src/walk-types.ts `Pose`, in its order.
const POSE_STAND = 0;
const POSE_HEAD_DOWN = 1;
const POSE_WALK = 2;
const POSE_DEAD = 5;

// The pose of animal `ent` on its walk at `steps` strides: the frame of its walk the strides are at.
fn walk_pose(ent: i32, steps: f32) -> i32 { return animal_walk0(ent) + i32(floor(fract(steps) * f32(animal_walk(ent)))) % animal_walk(ent); }

// The one lookup of the sprite's cell: animal `ent` in pose `pose` (`Pose`), `steps` strides into its walk, facing the unit vector
// `heading` (east, south).
fn pose_cell(ent: i32, pose: i32, steps: f32, heading: vec2f) -> Cell {
  if (pose == POSE_WALK && animal_walk(ent) > 0) { return cell_of(ent, walk_pose(ent, steps), heading); }
  if (pose == POSE_HEAD_DOWN && animal_down(ent) >= 0) { return cell_of(ent, animal_down(ent), heading); }
  if (pose == POSE_DEAD) { return cell_of(ent, animal_dead_k(ent) / ANIMAL_HEADINGS, heading); }
  return cell_of(ent, POSE_STAND, heading);
}
