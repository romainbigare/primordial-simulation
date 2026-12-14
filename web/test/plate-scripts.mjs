// The scripted gestures of the plates' streaming, as poses of the camera frame by frame: the fake renderer of
// plate-gesture.mjs plays them, and the page in a headless browser (look/gesture.mjs) plays the same ones.

/** Frames a second the scripts are played at. */
export const FPS = 60;
/** The phone's screen, css px, and the squares' scale at the closest zoom the script goes to, css px a square (0.02 m a css
 * pixel of a 2000 m square). */
const PHONE = { w: 390, h: 844 }, CLOSE = 100000;
/** A pinch takes 1.2 s; a fling goes along this direction (not along an axis, so plates of both rows and columns come in);
 * the pan over a globe's seam is at 3000 css px a square (0.7 m a pixel), about the middle of the island's rows. */
const PINCH_FRAMES = Math.round(1.2 * FPS), FLING = [0.92, 0.39], SEAM_S = 3000;
/** The frame of a gesture at which the rotation happens, in the middle of a pan. */
const ROTATE_AT = 15;
/** The frames of a gesture at which the world changes and the context is lost, in the middle of a pan. */
export const WORLD_CHANGE_AT = 20, LOST_AT = 30;
const smooth = t => { const u = Math.min(Math.max(t, 0), 1); return u * u * (3 - 2 * u); };

/** The camera of a fling: 2500 css px/s for 0.4 s, then 0.6 s of decay, along (`dx`, `dy`); css px moved by `t` s. */
function flung(t) { const u = Math.min(t, 1); return u <= 0.4 ? 2500 * u : 1000 + 2500 * (u - 0.4) - (2500 * (u - 0.4) ** 2) / 1.2; }
const pan = (s, from, dx, dy, screen = () => ({})) => ({
  frames: FPS, rest: FPS, at: f => { const d = flung(f / FPS) / s, n = Math.hypot(dx, dy); return { cx: from[0] + (d * dx) / n, cy: from[1] + (d * dy) / n, s, ...PHONE, ...screen(f) }; },
});
/** `cycles` of a pan of `moveFrames` then a rest of `restFrames`, each pan from further along the same line, a season every 30 s from the second: the rests are too short to draw a view whole and a month in. */
const SEASON_FRAMES = 30 * FPS;
function rhythm(s, from, cycles, moveFrames, restFrames) {
  const span = moveFrames + restFrames, frames = cycles * span;
  const events = Object.fromEntries(Array.from({ length: Math.floor(frames / SEASON_FRAMES) }, (_, k) => [FPS + k * SEASON_FRAMES, 'version']));
  return {
    frames, rest: 3 * FPS, events,
    at: f => { const k = Math.min(Math.floor(f / span), cycles - 1), u = Math.min(f - k * span, moveFrames) / FPS, d = (k * flung(moveFrames / FPS) + flung(u)) / s; return { cx: from[0] + d * FLING[0], cy: from[1] + d * FLING[1], s, ...PHONE }; },
  };
}
const lerpPose = (a, b, e) => ({ cx: a.cx + (b.cx - a.cx) * e, cy: a.cy + (b.cy - a.cy) * e, s: Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * e), ...PHONE });

/** The scenarios, for a map of `size` squares whose close views stand at `at` (squares): a name, whether the map is a globe, its frames, the poses and the events. */
export function scenarios(size, at = [size * 0.4, size * 0.5]) {
  const close = { cx: at[0], cy: at[1], s: CLOSE, ...PHONE }, whole = { cx: size / 2, cy: size / 2, s: PHONE.w / size, ...PHONE };
  // (A pinch zooms about the fingers: the point between them stays where it is, here the middle of the screen.)
  const pinched = { ...close, cx: whole.cx, cy: whole.cy };
  const swap = f => (f >= ROTATE_AT ? { w: PHONE.h, h: PHONE.w } : {});
  return [
    { name: 'fling at 0.02 m/px', ...pan(CLOSE, [close.cx, close.cy], ...FLING) },
    { name: 'pinch out', frames: PINCH_FRAMES, rest: FPS, at: f => lerpPose(pinched, whole, smooth(f / PINCH_FRAMES)) },
    { name: 'pinch in', frames: PINCH_FRAMES, rest: FPS, at: f => lerpPose(whole, pinched, smooth(f / PINCH_FRAMES)) },
    { name: 'rotation in a pan', ...pan(CLOSE, [close.cx, close.cy], ...FLING, swap) },
    { name: 'pan over the seam', globe: true, ...pan(SEAM_S, [size - 0.3, size / 2], 1, 0.2) },
    { name: 'world change in a pan', ...pan(CLOSE, [close.cx, close.cy], ...FLING), events: { [WORLD_CHANGE_AT]: 'version' } },
    { name: 'seasons in a pan and at rest', ...pan(CLOSE, [close.cx, close.cy], ...FLING), events: { [WORLD_CHANGE_AT]: 'version', [LOST_AT + 40]: 'version', [LOST_AT + 50]: 'version' } },
    { name: 'a season in a pan and a long rest', ...pan(CLOSE, [close.cx, close.cy], ...FLING), rest: 4 * FPS, events: { [WORLD_CHANGE_AT]: 'version' } },
    { name: 'a season every sixth of a second', ...pan(CLOSE, [close.cx, close.cy], ...FLING), events: Object.fromEntries(Array.from({ length: 20 }, (_, k) => [5 + 10 * k, 'version'])) },
    { name: 'the owner\'s rhythm: a pan, a short rest, again, a season every 30 s', ...rhythm(CLOSE, [close.cx, close.cy], 18, 120, 84) },
    { name: 'lost context in a pan', ...pan(CLOSE, [close.cx, close.cy], ...FLING), events: { [LOST_AT]: 'lost' } },
  ];
}

