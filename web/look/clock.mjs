// The page's clock for a film (film.mjs). The god tools time their waves and storms by `performance.now()`
// (web/src/god.ts, storm.ts), and a page drawing in software takes seconds a frame, so a film cannot play in real
// time. The page gets a `performance.now` the tool holds still at a chosen time, and a `Math.random` that draws the same
// numbers each run (the storm's bolts), so two films of one build show the same event.

/** The script put in the page before its own: the held clock (`window.__clock`) and the seeded `Math.random`. The clock runs
 * with the real time (`run`) until it is held at a time (`hold`: ms), and runs on from there when let go. */
export const CLOCK = `(() => {
  const real = performance.now.bind(performance);
  let offset = 0, held = null;
  performance.now = () => held ?? real() + offset;
  window.__clock = {
    hold: ms => { held = ms; },
    run: () => { if (held !== null) { offset = held - real(); held = null; } },
    held: () => held !== null,
  };
  // (The frames' own time is this clock's too: the page stamps what it holds with performance.now and the guard that lets go of a world held too long reads the frame's time, so the two must be one clock, or a held clock far behind the real one makes the guard settle a stroke that has barely begun.)
  const frame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = cb => frame(() => cb(performance.now()));
  let s = 12345;
  Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
})();`;

/** Hold the page's clock at `ms` (its own ms, as `performance.now` tells), and the water's real time with it
 * (between.ts `hold`: a held clock never beats, so a picture waits on nothing). */
export const holdAt = (page, ms) => page.evaluate(ms => { window.__clock.hold(ms); window.__ew.between.hold(1, ms); }, ms);

/** Let the page's clock run on from where it was held, and the page's own clock with it. */
export const letRun = page => page.evaluate(() => { window.__clock.run(); window.__ew.between.hold(null); });

/** The page's clock now, ms. */
export const nowOf = page => page.evaluate(() => performance.now());
