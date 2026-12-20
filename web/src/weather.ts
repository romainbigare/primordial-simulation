// The new world's weather choices and their codes at the WebAssembly boundary.
import { iconSvg } from './icons';

export const WEATHERS = [
  { value: 'strong', name: 'Strong', note: '', art: iconSvg('wind'), code: 0 },
  { value: 'soft', name: 'Soft', note: '', art: iconSvg('breeze'), code: 1 },
  { value: 'continental', name: 'Continental', note: 'Dry air', art: iconSvg('wind'), code: 2 },
] as const;
export type Weather = typeof WEATHERS[number]['value'];
