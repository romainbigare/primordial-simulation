// The live clock (web/src/live-time.ts): times are real seconds wrapped at `REAL_WRAP_S`.

// How long ago `at` was, s, as `now` and it are wrapped: negative past half a wrap, so negative for a time ahead of now.
fn live_ago(now: f32, at: f32) -> f32 {
  let d = now - at;
  return d - REAL_WRAP_S * round(d / REAL_WRAP_S);
}
