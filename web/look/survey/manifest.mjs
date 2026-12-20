// Paired seeds make differences attributable to the changed setting. Reserved seeds are never used for selection.
export const trainingSeeds = Array.from({ length: 24 }, (_, i) => i + 1);
export const reservedSeeds = [101, 102, 103, 104, 105, 106];
export const bands = { wide: [20, 65], warm: [5, 50], mild: [30, 55], subtropical: [18, 35], tropical: [0, 22], cove: [0, 25] };

export function cases() {
  const result = [];
  const add = (set, seed, size, shape, band, reference = null) => result.push({
    id: `${set}-${seed}-${size}-${shape}-${band}`, set, seed, size, shape, band,
    south: bands[band][0], north: bands[band][1], ...(reference ? { reference } : {})
  });
  for (const seed of trainingSeeds) {
    add('training', seed, 32, 'highlands', 'wide');
    for (const shape of ['drawn', 'one', 'dunes']) add('training', seed, 32, shape, 'wide');
    for (const band of ['warm', 'mild', 'subtropical', 'tropical']) add('training', seed, 32, 'highlands', band);
    for (const size of [8, 48]) add('training', seed, size, 'highlands', 'wide');
  }
  for (const seed of reservedSeeds) {
    for (const shape of ['highlands', 'drawn', 'one', 'dunes']) add('reserved', seed, 32, shape, 'wide');
    for (const band of ['warm', 'mild', 'subtropical', 'tropical']) add('reserved', seed, 32, 'highlands', band);
  }
  add('reference', 3, 32, 'drawn', 'warm', 'high_basin');
  add('reference', 3, 24, 'drawn', 'cove', 'tropical_cove');
  add('reference', 5, 24, 'dunes', 'subtropical', 'sandy_ridges');
  return result;
}
