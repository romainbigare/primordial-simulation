// Presentation-only levels of the voices that go on (sound.ts), from actual visible places. Values are normalized shares, not physical measurements.
export type Voice = 'surf' | 'river' | 'canopy' | 'meadow' | 'wind' | 'sand' | 'rain' | 'fire';
export const VOICES: Voice[] = ['surf', 'river', 'canopy', 'meadow', 'wind', 'sand', 'rain', 'fire'];
export interface AmbientPoint { pan: number; surf: number; river: number; canopy: number; meadow: number; wind: number; sand: number; rain: number; fire: number }
export type AmbientMix = Record<Voice, { level: number; pan: number }>;
export const soundShare = (x: number): number => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0));
/** Equal-area samples of the visible map: an absent source adds nothing, and panning follows its position. */
export function ambientMix(points: AmbientPoint[]): AmbientMix {
  const result = {} as AmbientMix;
  for (const voice of VOICES) {
    let total = 0, position = 0;
    for (const p of points) { const strength = soundShare(p[voice]); total += strength; position += strength * Math.max(-1, Math.min(1, p.pan)); }
    result[voice] = { level: points.length ? soundShare(total / points.length) : 0, pan: total ? position / total : 0 };
  }
  return result;
}
