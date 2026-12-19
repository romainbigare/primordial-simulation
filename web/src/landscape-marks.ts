// Bind only marks reaching this screen copy; the books bound their count.
import type { Draw } from './gpu';
import type { MapState } from './map-state';

/** The key changes when the books or their blend change. */
export function landscapeMarksKey(st: MapState, share: number): string {
  return `${st.trails?.contents(share) ?? ''}/${st.blows?.contents(share) ?? ''}`;
}

/** frame.src is in map squares and frame.rect is in device pixels. */
export function landscapeMarksBinds(st: MapState, frame: { src: number[]; rect: number[] }, least: number, share: number): Draw['binds'] {
  const p = [0, 0, least, least, frame.src[0] * st.cellM, frame.src[1] * st.cellM];
  const size: [number, number] = [frame.rect[2], frame.rect[3]];
  const enabled = st.look.mode !== 'layer';
  return { ...st.trails?.binds(enabled ? p : null, size, share), ...st.blows?.binds(enabled ? p : null, size, share) };
}
