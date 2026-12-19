/** Captures must use the same scene but come from different instrumented page builds. */
export function checkManifests(a, b) {
  const { build: buildA, ...settingsA } = a, { build: buildB, ...settingsB } = b;
  if (JSON.stringify(settingsA) !== JSON.stringify(settingsB)) throw new Error('capture settings or saved world differ');
  if (!/^[a-f0-9]{64}$/.test(buildA ?? '') || !/^[a-f0-9]{64}$/.test(buildB ?? '')) throw new Error('capture is missing its rendered build digest');
  if (buildA === buildB) throw new Error('captures use the same rendered build');
}
