// The pose a body of the live map is drawn in (members.wgsl), from its key (web/src/walk/walk-types.ts `MotionKey`): the frame of its walk
// or run as far as it has gone, the frame of its grazing round it is at, or a pose it stands in (head up, lying, dead), facing where it heads. An animal that has
// not the pose baked is drawn in the nearest it has (`pose_drawn`).

// The round of a grazing body: a head in the grass that lifts a little to chew, again and again, then lifts right up to look about and goes back down. It is
// a list of holds, each a level of the head's lift (0 in the grass; `GRAZE_UP` right up, the standing pose; in between the head-down frames, from the one in the
// grass on) and the units of the round the head is held at it (`GRAZE_UNITS` units a round, `GRAZE_CYCLES` rounds in an epoch of the keys' times, a whole number, so
// the round runs on from one epoch to the next). The head goes up and down through every level in turn, so each step is a part of the way and the frames read as motion.
const GRAZE_UNITS = 64;
const GRAZE_UP = 3;
const GRAZE_HOLDS = 13;
const GRAZE_LEVEL = array<i32, GRAZE_HOLDS>(0, 1, 0, 1, 0, 1, 0, 1, 2, 3, 2, 1, 0);
const GRAZE_HELD = array<i32, GRAZE_HOLDS>(10, 2, 8, 2, 10, 2, 8, 2, 1, 12, 1, 2, 4);

// The level of the head's lift of a body `round` rounds into its grazing (its own start and the clock's: members.wgsl `graze_round`), 0 to `GRAZE_UP`.
fn graze_level(round: f32) -> i32 {
  var left = i32(floor(fract(round) * f32(GRAZE_UNITS)));
  for (var h = 0; h < GRAZE_HOLDS; h++) {
    left -= GRAZE_HELD[h];
    if (left < 0) { return GRAZE_LEVEL[h]; }
  }
  return 0;
}

// The cell of animal `ent` grazing, `round` rounds into its grazing, facing `heading`: the head-down frame of the level of its head's lift, the standing pose where
// the head is right up. An animal with one head-down frame holds it (it sways instead, members.wgsl `sway_dip`).
fn graze_cell(ent: i32, round: f32, heading: vec2f) -> Cell {
  let frames = pose_frames(ent, POSE_HEAD_DOWN);
  let lift = graze_level(round) * frames / GRAZE_UP;
  return pose_cell(ent, select(POSE_HEAD_DOWN, POSE_STAND, lift >= frames), select(lift, 0, lift >= frames), heading);
}

// The frame of animal `ent`'s cycle `pose` (`POSE_WALK`, `POSE_RUN`) at `steps` strides.
fn cycle_frame(ent: i32, pose: i32, steps: f32) -> i32 { return i32(floor(fract(steps) * f32(max(pose_frames(ent, pose_drawn(ent, pose)), 1)))); }

// The cell of animal `ent` in the pose of a key, `steps` strides into its cycle where the pose is one, `round` rounds into its grazing where it grazes with its head
// down and has the frames for it, facing the unit vector `heading` (east, south).
fn key_cell(ent: i32, pose: i32, steps: f32, round: f32, heading: vec2f) -> Cell {
  if (pose == POSE_HEAD_DOWN && pose_frames(ent, pose) > 1) { return graze_cell(ent, round, heading); }
  let cycle = pose == POSE_WALK || pose == POSE_RUN;
  return pose_cell(ent, pose, select(0, cycle_frame(ent, pose, steps), cycle), heading);
}
