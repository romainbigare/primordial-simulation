import { AmbientWorld } from './ambient-world';
import { AmbientSound } from './ambient-sound';
import { pageState as page, $ } from './page-state';
import { events, holds, map, vegetation } from './page-parts';
import { stormSpec } from './tool-specs';

/** Milliseconds between spatial mix samples. */
const MIX_INTERVAL_MS = 600;

/** Install once. Sound is off on every page load and can only start from this button's gesture. */
export function installAmbient(): void {
  const button = $<HTMLButtonElement>('ambient-toggle'), volume = $<HTMLInputElement>('ambient-volume'), status = $('ambient-status');
  const world = new AmbientWorld(); let sound: AmbientSound | null = null, timer = 0, generation = 0;
  const tick = (): void => {
    const current = sound; if (!current) return;
    // A held world is still audible during a tool stroke: the real storm must be able to sound.
    const asleep = document.hidden || !page.world || page.growing || holds.hasReason('arrival') || (!page.live && !page.playing);
    if (asleep) { void current.pause(); return; }
    void current.resume(); current.set(world.sample(page, map, vegetation, stormSpec(events.seen, performance.now() / 1000, page.world!.meta.cell_m)), Number(volume.value) / 100);
  };
  button.onclick = async () => {
    const id = ++generation;
    if (sound) {
      const old = sound; sound = null; window.clearInterval(timer); button.setAttribute('aria-pressed', 'false'); button.textContent = 'Sound off'; status.textContent = '';
      await old.stop(); return;
    }
    const next = new AmbientSound(); sound = next;
    try {
      await next.start();
      if (id !== generation) { await next.stop(); return; }
      button.setAttribute('aria-pressed', 'true'); button.textContent = 'Sound on'; status.textContent = 'Environmental sound on.';
      tick(); timer = window.setInterval(tick, MIX_INTERVAL_MS);
    } catch {
      if (id === generation) { sound = null; button.setAttribute('aria-pressed', 'false'); button.textContent = 'Sound off'; status.textContent = 'Sound could not start in this browser.'; }
      await next.stop();
    }
  };
  volume.oninput = tick;
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('pagehide', () => {
    ++generation; window.clearInterval(timer);
    const old = sound; sound = null;
    if (old) void old.stop();
    button.setAttribute('aria-pressed', 'false'); button.textContent = 'Sound off'; status.textContent = '';
  });
}
