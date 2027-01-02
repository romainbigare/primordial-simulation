// Display choices belong to this browser and survive opening a different world.
import { $ } from './page-state';
import { DEFAULT_ISLAND_CAMERA, type IslandCamera } from './ridge-mesh';
import type { MapView } from './map';

const CAMERA_KEY = 'ew.islandCamera';

export function installIslandCamera(map: Pick<MapView, 'setIslandCamera'>): void {
  const tilt = $<HTMLInputElement>('camera-tilt'), height = $<HTMLInputElement>('camera-height');
  const reset = $<HTMLButtonElement>('camera-reset');
  const defaults = DEFAULT_ISLAND_CAMERA;

  function apply(): IslandCamera {
    const camera = { tilt: tilt.valueAsNumber, exaggeration: height.valueAsNumber };
    const angle = camera.tilt + '°', multiplier = camera.exaggeration + '×';
    $('camera-degrees').textContent = angle;
    $('camera-multiplier').textContent = multiplier;
    tilt.setAttribute('aria-valuetext', angle + ' from vertical');
    height.setAttribute('aria-valuetext', multiplier);
    reset.disabled = camera.tilt === defaults.tilt && camera.exaggeration === defaults.exaggeration;
    map.setIslandCamera(camera);
    return camera;
  }

  // Range inputs enforce the same limits and step on restore as they do while dragging.
  function show(camera: Partial<IslandCamera>): void {
    tilt.value = String(Number.isFinite(camera.tilt) ? camera.tilt : defaults.tilt);
    height.value = String(Number.isFinite(camera.exaggeration) ? camera.exaggeration : defaults.exaggeration);
    apply();
  }

  try { show(JSON.parse(localStorage.getItem(CAMERA_KEY) ?? '{}')); }
  catch { show(defaults); }
  tilt.oninput = height.oninput = () => {
    const chosen = apply();
    try { localStorage.setItem(CAMERA_KEY, JSON.stringify(chosen)); } catch { /* Keep this visit's choice. */ }
  };
  reset.onclick = () => {
    show(defaults);
    try { localStorage.removeItem(CAMERA_KEY); } catch { /* Storage is optional. */ }
  };
}
