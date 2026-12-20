// The names serialized by the core and their codes at the WebAssembly boundary.
import { SHAPE_ONE, SHAPE_DRAWN, SHAPE_HIGHLANDS, SHAPE_DUNES } from './layout';

export const SHAPE_CODE = { One: SHAPE_ONE, Drawn: SHAPE_DRAWN, Highlands: SHAPE_HIGHLANDS, Dunes: SHAPE_DUNES } as const;
export type IslandShape = keyof typeof SHAPE_CODE;
