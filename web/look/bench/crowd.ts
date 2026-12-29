// Compare two moving crowds with one camera on the same device. Read pictures only outside the timed frames.
import type { Scene } from './scene';
import phone from './people-phone.json';
import { peopleOf } from './people';

/** Give each scene a second to settle before measuring five seconds of steady walking. */
const WARM_MS = 1000, SAMPLE_MS = 5000;

async function intervals(paint: (seconds: number) => void): Promise<number[]> {
  const next = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
  const start = await next(), gaps = [];
  let last = start;
  do {
    paint((last - start) / 1000);
    const now = await next();
    if (last >= start + WARM_MS && now > last) gaps.push(now - last);
    last = now;
  } while (last < start + WARM_MS + SAMPLE_MS);
  if (!gaps.length) throw new Error('no frames in the sample');
  return gaps;
}

/** The same positions, body lengths, phases and velocities using each of the two ordinary sources. */
export async function compareCrowds(load: (s: Scene, png: null) => Promise<unknown>, paint: (t: number) => void, frame: (t: number) => string) {
  const [x, y] = phone.camera.center;
  const people: Scene = { ...phone, camera: { ...phone.camera, center: [x, y] }, realtime: true };
  const bodies = peopleOf(people.people!).map(({ lengthM, acts }) => {
    const { at, velocity, phase } = acts[0];
    return { animal: 'roe_deer', at, phase, length: lengthM, pose: 'walk' as const, speed: velocity[0] };
  });
  const deer: Scene = { ...people, name: 'deer-phone', people: undefined, bodies };
  const pictures: Record<string, string> = {}, runs = [];
  for (const scene of [deer, people, people, deer]) {
    await load(structuredClone(scene), null);
    // Read once so shader compilation and the first upload finish before timing starts.
    const picture = frame(0);
    if (!pictures[scene.name]) pictures[scene.name] = picture;
    const gaps = await intervals(paint);
    runs.push({ scene: scene.name, gaps });
  }
  return { count: bodies.length, pictures, runs };
}
