// The sound's switch in the World panel: on or off, its volume, and whether the land itself is heard too, all kept
// between visits. A browser starts no sound before the player's gesture, so the page's first one does (sound.ts). While
// it is on, the voices that go on are mixed from what the view shows.
import { AmbientWorld } from './ambient-world';
import { sound } from './sound';
import { pageState as page, $ } from './page-state';
import { events, fire, holds, map, vegetation } from './page-parts';
import { stormSpec } from './tool-specs';

/** Milliseconds between samples of the mix. */
const MIX_INTERVAL_MS = 600;
/** The key the sound's choices are kept under. */
const SOUND_KEY = 'ew.sound';
/** What a gesture that a browser lets start sound ends in. */
const GESTURES = ['pointerup', 'touchend', 'keydown'];

interface Choices { on: boolean; land: boolean; volume: number }

/** The choices kept, else those of a first visit: the tools are heard, the land is not. */
function keptChoices(): Choices {
  const first: Choices = { on: true, land: false, volume: 35 };
  try {
    const k = JSON.parse(localStorage.getItem(SOUND_KEY) ?? '{}');
    return { on: typeof k.on === 'boolean' ? k.on : first.on, land: typeof k.land === 'boolean' ? k.land : first.land, volume: typeof k.volume === 'number' ? k.volume : first.volume };
  } catch { return first; }
}

/** Install once. */
export function installSound(): void {
  const button = $<HTMLButtonElement>('sound-toggle'), volume = $<HTMLInputElement>('sound-volume'), land = $<HTMLInputElement>('sound-land'), status = $('sound-status');
  const world = new AmbientWorld(), choices = keptChoices();
  let timer = 0;
  const show = (): void => { button.setAttribute('aria-pressed', String(choices.on)); button.textContent = choices.on ? 'Sound on' : 'Sound off'; };
  const keep = (): void => { try { localStorage.setItem(SOUND_KEY, JSON.stringify(choices)); } catch { /* A browser that keeps nothing: the choice holds for this visit. */ } };
  const tick = (): void => {
    if (!sound.on) return;
    // (A held world is still heard during a tool's stroke.)
    const asleep = document.hidden || !page.world || page.growing || holds.hasReason('arrival') || (!page.live && !page.playing);
    if (asleep) { void sound.pause(); return; }
    void sound.resume();
    sound.mix(world.sample(page, map, vegetation, stormSpec(events.seen, performance.now() / 1000, page.world!.meta.cell_m), i => fire.alightAt(i), choices.land));
  };
  const stop = (): void => { window.clearInterval(timer); timer = 0; void sound.stop(); };
  // (Called inside a gesture: the context is made before anything is awaited.)
  const wake = (): void => {
    if (!choices.on) return;
    if (sound.on) { if (!document.hidden) void sound.resume(); return; }
    void sound.start(choices.volume / 100).then(() => { status.textContent = ''; timer ||= window.setInterval(tick, MIX_INTERVAL_MS); tick(); },
      () => { status.textContent = 'Sound could not start in this browser.'; stop(); });
  };
  for (const kind of GESTURES) window.addEventListener(kind, wake, { capture: true, passive: true });
  button.onclick = () => { choices.on = !choices.on; keep(); show(); if (choices.on) wake(); else stop(); };
  volume.value = String(choices.volume);
  volume.oninput = () => { choices.volume = Number(volume.value); keep(); sound.setVolume(choices.volume / 100); };
  land.checked = choices.land;
  land.onchange = () => { choices.land = land.checked; keep(); tick(); };
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('pagehide', stop);
  show();
}
