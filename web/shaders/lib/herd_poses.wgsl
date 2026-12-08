// The pose a member of the live map's herds is drawn in (members.wgsl), from what it does (lib/herd_marks.wgsl `Gait`): the frames
// of its walk as far as it goes, or at a rest its head down (grazing while its herd grazes, drinking where liquid lies ahead of
// it) or up; it faces where it goes, or, with no walk baked and at a rest, holds a way for minutes and turns slowly.

// The seconds a resting animal keeps one choice of pose (head down, or head up), and the share of its choices that put its
// head down where its animal grazes.
const POSE_S = 11.0;
const GRAZE_SHARE = 0.7;
// An animal shows its walk's frames from this pace on (`Gait.pace`: its speed over its kind's walking speed), and puts its
// head down (grazes, drinks) below this pace, in the slow steps of a grazer.
const WALKS_FROM = 0.35;
const DOWN_BELOW = 0.25;
// While its herd rests, a member lies down (where its animal has the pose) in this share of the `LIE_S` seconds it keeps one choice.
const LIE_SHARE = 0.6;
const LIE_S = 240.0;
// An animal drinks when liquid lies this far ahead of it, in its lengths (its head reaches there), and a drinker drinks in
// this share of its choices of pose.
const DRINK_AHEAD = 0.7;
const DRINK_SHARE = 0.8;
// An animal with no walk baked, at a rest, faces one way for this many seconds (least and most), then turns slowly over
// `TURN_S` to another way within `TURN_MOST` radians either side of its first, by its own draws.
const HOLD_S = vec2f(60.0, 180.0);
const TURN_S = 4.0;
const TURN_MOST = 0.9;

// The way a member with no walk baked faces at a rest at `seconds`: it holds one way, then turns slowly to another not far
// from the first (`HOLD_S`, `TURN_S`, `TURN_MOST`), so it stands about as an animal does, never swinging to and fro.
fn calm_heading(seed: vec2i, seconds: f32) -> vec2f {
  let hold = mix(HOLD_S.x, HOLD_S.y, unit(seed, 13));
  let clock = seconds / hold + unit(seed, 14);
  let k = i32(floor(clock));
  let first = WANDER_TAU * unit(seed, 15);
  let before = first + TURN_MOST * (2.0 * unit(vec2i(seed.x, seed.y + 977 * (k - 1)), 15) - 1.0);
  let now = first + TURN_MOST * (2.0 * unit(vec2i(seed.x, seed.y + 977 * k), 15) - 1.0);
  let turn = mix(before, now, smoothstep(0.0, TURN_S, fract(clock) * hold));
  return vec2f(sin(turn), -cos(turn));
}

// The frame of animal `ent`'s cycle `pose` (`POSE_WALK`, `POSE_RUN`) at `steps` strides.
fn cycle_frame(ent: i32, pose: i32, steps: f32) -> i32 { return i32(floor(fract(steps) * f32(max(pose_frames(ent, pose_drawn(ent, pose)), 1)))); }

// The pose (`POSE_STAND`, `POSE_HEAD_DOWN` or `POSE_LIE`) of member `m` at a rest as it goes by `gait`, at `at` (m, in the frame of `tile_at`) facing
// `heading`: below `DOWN_BELOW`, while its herd rests it lies down or stands by its own draws in each `LIE_S`; else where liquid lies ahead of it
// and its animal puts its head down, it drinks; else, while its herd grazes, it grazes (head down) or looks up by its own draws in each
// `POSE_S`; else (it steps on) it holds its head up.
fn rest_pose(m: Member, gait: Gait, at: vec2f, heading: vec2f) -> i32 {
  if (gait.pace >= DOWN_BELOW) { return POSE_STAND; }
  let lies = unit(vec2i(m.seed.x, m.seed.y + 313 * i32(floor(herds.time.z / LIE_S + unit(m.seed, 16)))), 20) < LIE_SHARE;
  if (gait.rest > 0.5 && lies && pose_frames(m.ent, POSE_LIE) > 0) { return POSE_LIE; }
  if (pose_frames(m.ent, POSE_HEAD_DOWN) == 0) { return POSE_STAND; }
  let draw = unit(vec2i(m.seed.x, m.seed.y + 131 * i32(floor(herds.time.z / POSE_S + unit(m.seed, 12)))), 19);
  let drinks = draw < DRINK_SHARE && dry_of(tile_at(at + heading * DRINK_AHEAD * m.len)) < 0.5;
  let grazes = gait.graze > 0.5 && animal_grazes(m.ent) && draw < GRAZE_SHARE;
  return select(POSE_STAND, POSE_HEAD_DOWN, drinks || grazes);
}

// The cell of member `m` standing at `at` (m, in the frame of `tile_at`) as it goes by `gait`: a walker from `WALKS_FROM` on shows
// its walk's frames as far as it goes, facing where it goes; any other rests (`rest_pose`), facing where it goes, or, with no
// walk baked and at a rest, facing as it holds (`calm_heading`).
fn member_cell(m: Member, gait: Gait, at: vec2f) -> Cell {
  if (m.walker && gait.pace >= WALKS_FROM) { return pose_cell(m.ent, POSE_WALK, cycle_frame(m.ent, POSE_WALK, gait.steps), gait.heading); }
  let heading = select(gait.heading, calm_heading(m.seed, herds.time.z), !m.walker && gait.pace < DOWN_BELOW);
  return pose_cell(m.ent, rest_pose(m, gait, at, heading), 0, heading);
}
