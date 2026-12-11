// Where each cell of the animals' sprites is kept (web/shaders/lib/animals.wgsl `cell_box`): the words the bake wrote (web/textures/animals.json `table`, web/textures/bake/animals.cjs
// `cellWords`) as the uniform block the animals' programs read at `BIND.animalCells`.

declare const ANIMALS: { table: number[] };

/** The cells' uniform block: four 32-bit words to a four-wide member, two cells to a member. */
export const ANIMAL_CELLS: ArrayBuffer = Int32Array.from(ANIMALS.table).buffer;
