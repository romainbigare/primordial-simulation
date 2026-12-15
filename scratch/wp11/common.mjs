// Shared set-up of the wp11 probes (run from the repo root): the look tools, and the owner's world, from $WORLD_DIR (a folder with the snapshots; $WORLD_FILE names one, else the newest) where set, else made as scenes.json says.
import { readFileSync, copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
export const ROOT = process.cwd();
const W = join(ROOT, 'web/look/');
export const P = await import(W + 'page.mjs');
export const { programs, patch } = await import(W + 'variant.mjs');
const { worlds, dates } = await import(W + 'worlds.mjs');
const SC = JSON.parse(readFileSync(W + 'scenes.json', 'utf8'));
const set = SC.sets.owner, world = SC.worlds[set.world];
export let at;
if (process.env.WORLD_DIR) {
  const dir = process.env.WORLD_DIR, f = process.env.WORLD_FILE ?? readdirSync(dir).filter(n => n.endsWith('.bin.gz')).sort().at(-1);
  mkdirSync(join(P.OUT, 'worlds/owner223'), { recursive: true });
  copyFileSync(join(dir, f), join(P.OUT, 'worlds/owner223', f));
  at = `worlds/owner223/${f}`;
} else at = worlds(set.world, world, dates(world))[world.at];
