// The Jolt of god mode (docs/handover.md 11.3): what the events of the strokes (tool-events.ts) do to the player's
// senses, read from the list at a moment: how far the map stands shaken, the flash of light over the whole view (a blast
// dazzles; its bloom dies away in a moment), and the buzz of a phone. A tool adds events, never its own shake, flash or buzz.
import { GUST_LEAD_S, type ToolEvent, type ToolEvents } from './tool-events';
import { FRONT_AFTER_S } from './god-wave';

/** A flash dies away by e^-(t / `FLASH_MS`); after `FLASH_SPENT` of that it is gone. */
const FLASH_MS = 80, FLASH_SPENT = 6;
/** The flash of strength 1 covers the view with this much of its light: the ground always shows through it. */
const FLASH_MOST = 0.35;
/** A lightning bolt re-strikes as lightning does: each stroke's time, s after the bolt began, and its brightness. */
export const BOLT_STROKES: [number, number][] = [[0, 1], [0.1, 0.7], [0.23, 0.55]];
/** A bolt's flash for one that reaches the ground, and for one in the cloud. */
const FLASH_GROUND = 0.5, FLASH_CLOUD = 0.2;

/** A landing shakes the map by this many css px for a crater of `CRATER_REF_M`, by the square root of its size, at most
 * `LANDING_MOST_PX`; the shake dies away by e^-(t / `LANDING_SHAKE_MS`) and is spent after `SPENT` times that. */
const LANDING_PX = 11, CRATER_REF_M = 300, LANDING_MOST_PX = 30, LANDING_SHAKE_MS = 380, SPENT = 6;
/** The thunder of a bolt comes this long after it, ms, a little more for a farther bolt (`ToolEvent.a`, its distance in
 * cell radii), shakes the map by this many css px for a bolt to the ground and for one in the cloud, and dies away by
 * e^-(t / `THUNDER_MS`). */
const THUNDER_AFTER_MS = 120, THUNDER_PX = 7, THUNDER_CLOUD_PX = 2.5, THUNDER_MS = 340;
/** A wave shakes the map as it breaks by this many css px for a brush of `WAVE_REF_M` (more for a wider one, up to twice,
 * less down to half), dying away over `WAVE_SHAKE_S`, at `WAVE_HZ`. */
const WAVE_PX = 9, WAVE_REF_M = 1000, WAVE_SHAKE_S = 0.6, WAVE_HZ = 17;
/** A phone buzzes this many ms at a landing of a crater of `CRATER_REF_M` (up to twice as long for a larger one), at a bolt to
 * the ground, and as a wave breaks. */
const LANDING_BUZZ_MS = 160, BOLT_BUZZ_MS = 90, WAVE_BUZZ_MS = 220;

/** A boot meets the ground by this many css px of shake for a sole of `SOLE_REF_M` (by the square root of its size, at most
 * `LANDING_MOST_PX`), dying away as a landing's does; a phone buzzes this long, ms. A fingertip meets what it throws by this many css px
 * for a throw of `THROW_REF_M`, over `FINGER_SHAKE_MS`, and a short buzz. */
const BOOT_PX = 12, SOLE_REF_M = 30, BOOT_BUZZ_MS = 120, FINGER_PX = 5, THROW_REF_M = 400, FINGER_SHAKE_MS = 220, FINGER_BUZZ_MS = 60;

/** The tremor of `amp` css px at `ageMs` ms, of the phase `phase`: east and south. */
function tremor(amp: number, ageMs: number, phase: number): [number, number] {
  return [amp * (0.65 * Math.sin(0.083 * ageMs + phase) + 0.35 * Math.sin(0.191 * ageMs + 2 * phase)), amp * (0.6 * Math.cos(0.071 * ageMs + 3 * phase) + 0.4 * Math.sin(0.173 * ageMs + phase))];
}

/** The age at which event `e` strikes, to be heard and felt (s; null: it never does): a landing and a boot as they meet the
 * ground, a fingertip as it meets its strip, a bolt's thunder, a wave as it breaks. */
export function strikeAgeS(e: ToolEvent): number | null {
  if (e.kind === 'impact') return 0;
  if (e.kind === 'boot') return e.c ?? 0;
  if (e.kind === 'gust') return GUST_LEAD_S;
  if (e.kind === 'bolt') return (THUNDER_AFTER_MS * (1 + e.a)) / 1000;
  return e.kind === 'front' ? e.lifeS - FRONT_AFTER_S : null;
}

/** The strength of a landing's blast for a crater of `craterM` m: 0..1. */
export const blastOf = (craterM: number): number => Math.min(0.7 * Math.sqrt(craterM / CRATER_REF_M), 1);

/** What the events do at `nowS` (s): the shake of the map (css px east and south), the flash over the view (0..1) and the
 * buzz a phone is to make (ms; 0: none) of the events whose buzz came after `sinceS`. */
export function joltOf(events: ToolEvents, nowS: number, sinceS = nowS): { shakePx: [number, number]; flash: number; buzzMs: number } {
  let x = 0, y = 0, flash = 0, buzzMs = 0;
  const flashAt = (ageS: number, strength: number) => { if (ageS >= 0 && ageS * 1000 < FLASH_SPENT * FLASH_MS) flash += strength * Math.exp((-ageS * 1000) / FLASH_MS); };
  const buzzAt = (e: ToolEvent, momentS: number, ms: number) => { if (events.ageS(e, sinceS) < momentS && events.ageS(e, nowS) >= momentS) buzzMs = Math.max(buzzMs, ms); };
  events.each(nowS, e => {
    const age = events.ageS(e, nowS);
    if (e.kind === 'impact') {
      const ms = age * 1000, amp = Math.min(LANDING_PX * Math.sqrt(e.size / CRATER_REF_M), LANDING_MOST_PX) * Math.exp(-ms / LANDING_SHAKE_MS);
      if (ms <= SPENT * LANDING_SHAKE_MS) { const [dx, dy] = tremor(amp, ms, (e.seed & 1023) * 1.7); x += dx; y += dy; }
      flashAt(age, e.b);
      buzzAt(e, 0, Math.round(LANDING_BUZZ_MS * Math.min(Math.sqrt(e.size / CRATER_REF_M), 2)));
    } else if (e.kind === 'boot' || e.kind === 'gust') {
      const boot = e.kind === 'boot', at = strikeAgeS(e)!, ms = (age - at) * 1000, decay = boot ? LANDING_SHAKE_MS : FINGER_SHAKE_MS;
      const px = boot ? Math.min(BOOT_PX * Math.sqrt(e.size / SOLE_REF_M), LANDING_MOST_PX) : FINGER_PX * Math.sqrt((e.c ?? 0) / THROW_REF_M);
      if (ms >= 0 && ms <= SPENT * decay) { const [dx, dy] = tremor(px * Math.exp(-ms / decay), ms, (e.seed & 1023) * 1.7); x += dx; y += dy; }
      buzzAt(e, at, boot ? BOOT_BUZZ_MS : FINGER_BUZZ_MS);
    } else if (e.kind === 'bolt') {
      const cloud = e.b > 0, ms = (age - strikeAgeS(e)!) * 1000;
      if (ms >= 0 && ms <= SPENT * THUNDER_MS) { const [dx, dy] = tremor((cloud ? THUNDER_CLOUD_PX : THUNDER_PX) * Math.exp(-ms / THUNDER_MS), ms, (e.seed & 1023) * 1.7); x += dx; y += dy; }
      for (const [at, power] of BOLT_STROKES) flashAt(age - at, power * (cloud ? FLASH_CLOUD : FLASH_GROUND));
      if (!cloud) buzzAt(e, 0, BOLT_BUZZ_MS);
    } else if (e.kind === 'front') {
      const travelS = strikeAgeS(e)!, since = age - travelS;
      if (since >= 0) {
        const amp = WAVE_PX * Math.min(Math.max(e.size / WAVE_REF_M, 0.5), 2) * Math.exp(-since / WAVE_SHAKE_S), p = 2 * Math.PI * WAVE_HZ * since;
        x += amp * Math.sin(p); y += amp * 0.7 * Math.sin(1.37 * p + 1.1);
      }
      buzzAt(e, travelS, WAVE_BUZZ_MS);
    }
  });
  return { shakePx: [x, y], flash: Math.min(flash, 1), buzzMs };
}

/** Show flashes of strength `level` (0..1) over the map with the element `el` (a warm white veil, brightest about the
 * view's middle). */
export function showFlash(el: HTMLElement, level: number): void {
  const shown = level > 0.005;
  el.style.display = shown ? '' : 'none';
  if (shown) el.style.opacity = (FLASH_MOST * level).toFixed(3);
}
