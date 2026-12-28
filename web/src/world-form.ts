// The form of a new live world (the World panel): its seed, size, variety, climate, shape and weather, first from the
// page's URL (`?seed=1&size=32&variety=8&band=20,65&shape=highlands&weather=strong`), each kept within what the core runs;
// `coldRoster=1` chooses the cold-hardy starting mix; adaptive cells and coarse ground are on unless `adaptive=0`, `coarse=0`;
// and the files the page opens are a saved world, or a tape picked or dropped on it.
import type { IslandShape } from './shape';
import { routes, type Route } from './explore-route';
import { rampAt, rgb } from './earth';
import { WEATHERS, type Weather } from './weather';
import { Choice, chosen, listenPickers, setChoices, setStepper, stepperValue } from './choices';

/** The live world's first size and its least and most, squares a side: the first shows a land with its valleys, a
 * lake and an outlier; the most is the largest island the laws are run on, or on a screen touched with a finger (a
 * phone's, whose browser gives a page a few hundred MB) the largest whose workers fit there (each of the ground's
 * workers holds about 0.4 kB a sample: 110 MB at 32, 250 MB at 48). */
const LIVE_SIZE = 32, SIZE_LEAST = 8, SIZE_MOST = matchMedia('(pointer: coarse)').matches ? 48 : 128;
/** The live world's kinds of cover a cell of one patch may hold, a setting of the world (the core's `Config::variety`),
 * and the most the form offers: the page's choice, under the core's most (`cover::SLOTS`, 16, which a cell of several
 * patches may hold whatever the variety). */
const LIVE_VARIETY = 8, VARIETY_MOST = 12;
/** What a tap on a stepper moves the size by, squares a side, and the variety by. */
const SIZE_STEP = 8, VARIETY_STEP = 1;
/** The most a random seed (the dice) is. */
const SEED_RANDOM_MOST = 100000;
/** The climates a live island may have: a name, and the band of latitudes it stands for (south, north), its air the
 * planet's air over that band. The first is the page's. */
const BANDS: string[][] = [['Wide: 20° to 65°', '20,65'], ['Mixed: 15° to 65°', '15,65'], ['Mild: 30° to 55°', '30,55'], ['Warm: 5° to 50°', '5,50'], ['Tropical: 0° to 22°', '0,22'], ['Subtropical: 18° to 35°', '18,35']];
/** The large shapes a live island may have: the URL's word for it, a name, and a picture of its land on the sea. The first
 * is the page's. */
const SHAPES: Choice[] = [
  { value: 'highlands', name: 'Highlands', note: '', art: highlandsArt() },
  { value: 'dunes', name: 'Dunes', note: '', art: dunesArt() },
  { value: 'drawn', name: 'Drawn', note: '', art: shapeArt('M5 12c2-4 7-5 10-2s1 7-3 8-8-2-7-6zM22 20c3-3 8-3 11 0s2 7-3 8-10-2-8-8zM30 5c3-2 8-1 9 3s-3 6-7 5-4-6-2-8z') },
  { value: 'one', name: 'One island', note: '', art: shapeArt('M8 18c0-7 8-12 17-11 9 1 15 6 14 13s-9 9-18 8S8 24 8 18z') },
];
/** The colours of a climate's picture, from the equator to a pole, evenly: dry land, grass, forest, cold scrub, ice. */
const ZONES = '#dcbb66 #7fae5e #4f8f4c #9fb08c #e8f2f8'.split(' ').map(rgb);
/** The latitude of a pole, degrees; and the colours along a climate's picture. */
const POLE_DEG = 90, BAND_STOPS = 6;

const field = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** What the form asks of a new world (live.ts `Live.newWorld`). */
export interface WorldAsked { seed: number; size: number; band: [number, number]; shape: IslandShape; variety: number; weather: Weather; coldRoster: boolean; adaptive: boolean; coarseGround: boolean }

/** A shape's picture: its land `path` (in a box 48 wide and 32 high) in green. */
function shapeArt(path: string): string {
  return `<svg class="shape" viewBox="0 0 48 32" aria-hidden="true"><path fill="#5a9a52" d="${path}"/></svg>`;
}

/** A high island with a chain of ridges in the other shapes' sea and land colours. */
function highlandsArt(): string {
  return `<svg class="shape" viewBox="0 0 48 32" aria-hidden="true"><path fill="#5a9a52" d="M4 20C3 14 9 10 15 9c5-5 11-5 15-1 7 0 13 5 13 11s-6 9-13 9H15C9 28 5 25 4 20z"/><path fill="#a0b67c" d="M8 22l7-10 4 5 5-9 7 11 3-4 6 8H8z"/><path fill="#e4ead8" d="M12 16l3-4 2 3-2-1-1 2zm8-3l4-5 4 6-4-2-2 2z"/></svg>`;
}

/** A sandy island with curving dune ridges. */
function dunesArt(): string {
  return `<svg class="shape" viewBox="0 0 48 32" aria-hidden="true"><path fill="#d7b96e" d="M5 20c-1-6 5-11 12-12 6-3 12-2 16 1 6 1 10 5 10 10s-5 8-12 9H16C10 28 6 25 5 20z"/><g fill="none" stroke="#ad8749" stroke-width="1.3" stroke-linecap="round"><path d="M10 19c4-4 8-4 12-1s8 3 12-1"/><path d="M11 23c4-3 7-3 11 0s8 2 13-1"/><path d="M15 14c4-2 7-2 10 0s6 2 9 0"/></g></svg>`;
}

/** A climate's picture: a strip of the band of latitudes `S,N` it stands for, its south below. */
function bandArt(band: string): string {
  const [south, north] = bandOf(band);
  const stops = Array.from({ length: BAND_STOPS }, (_, k) => {
    const at = k / (BAND_STOPS - 1);
    return `rgb(${rampAt(ZONES, (south + (north - south) * at) / POLE_DEG)}) ${100 * at}%`;
  });
  return `<i class="band" style="background:linear-gradient(to top,${stops.join(',')})"></i>`;
}

/** Fill the form from the URL's query `q`, else the page's first choices. */
export function fillForm(q: URLSearchParams): void {
  field<HTMLInputElement>('seed').value = q.get('seed') ?? '1';
  field<HTMLInputElement>('cold-roster').checked = q.get('coldRoster') === '1';
  field<HTMLInputElement>('adaptive').checked = q.get('adaptive') !== '0';
  field<HTMLInputElement>('coarse-ground').checked = q.get('coarse') !== '0';
  setStepper(field('size'), Math.floor(+(q.get('size') ?? LIVE_SIZE)), SIZE_LEAST, SIZE_MOST, SIZE_STEP);
  setStepper(field('variety'), Math.floor(+(q.get('variety') ?? LIVE_VARIETY)), 1, VARIETY_MOST, VARIETY_STEP);
  // The climate: a band of latitudes the island stands for, from the URL's `band=S,N` or the first preset (`BANDS`).
  const asked = q.get('band');
  const presets = asked && !BANDS.some(b => b[1] === asked) ? [...BANDS, [`${asked.replace(',', '° to ')}°`, asked]] : BANDS;
  setChoices(field('band'), presets.map(([name, value]) => {
    const [title, note = ''] = name.split(': ');
    return { value, name: title, note, art: bandArt(value) };
  }), asked ?? BANDS[0][1]);
  // The large shape: from the URL's `shape=one|drawn|highlands|dunes` or the first (`SHAPES`).
  setChoices(field('shape'), SHAPES, SHAPES.some(s => s.value === q.get('shape')) ? (q.get('shape') as string) : SHAPES[0].value);
  // The weather: from the URL's `weather=strong|soft|continental` or the first (`WEATHERS`).
  setChoices(field('weather'), WEATHERS, WEATHERS.some(s => s.value === q.get('weather')) ? (q.get('weather') as string) : WEATHERS[0].value);
  refreshReferenceChoice();
}

/** The band of latitudes `S,N`, degrees, south first; [NaN, NaN] (the core's default band) for none,
 * or where S is not below N. */
function bandOf(text: string | null): [number, number] {
  const v = (text ?? '').split(',').map(Number);
  return v.length === 2 && v[0] < v[1] ? [v[0], v[1]] : [NaN, NaN];
}

/** The world the form asks for, each number kept within its least and most. */
export function readForm(): WorldAsked {
  return {
    seed: Math.max(0, Math.floor(+field<HTMLInputElement>('seed').value) || 0),
    size: Math.min(SIZE_MOST, Math.max(SIZE_LEAST, stepperValue(field('size')) || LIVE_SIZE)),
    variety: Math.min(VARIETY_MOST, Math.max(1, stepperValue(field('variety')) || LIVE_VARIETY)),
    band: bandOf(chosen(field('band'))),
    shape: ({ one: 'One', drawn: 'Drawn', highlands: 'Highlands', dunes: 'Dunes' } as const)[chosen(field('shape')) as 'one' | 'drawn' | 'highlands' | 'dunes'],
    weather: chosen(field('weather')) as Weather,
    coldRoster: field<HTMLInputElement>('cold-roster').checked,
    adaptive: field<HTMLInputElement>('adaptive').checked,
    coarseGround: field<HTMLInputElement>('coarse-ground').checked,
  };
}

/** Find the route whose complete starting settings match the form. */
function formRoute(): Route | undefined {
  // The form listeners are installed before the choices have been drawn.
  if (!field('shape').querySelector('[aria-checked="true"]')) return undefined;
  const a = readForm();
  return routes.find(({ world: w }) => !a.adaptive && !a.coarseGround && a.seed === w.seed && a.size === w.size && a.shape.toLowerCase() === w.shape.toLowerCase() &&
    a.band[0] === w.band[0] && a.band[1] === w.band[1] && a.weather === w.weather && a.variety === w.variety && a.coldRoster === w.coldRoster);
}

/** Clear a selected year whenever its settings no longer match. */
function refreshReferenceChoice(): void {
  const reference = field<HTMLInputElement>('reference-year'), route = formRoute();
  const previous = reference.dataset.route;
  reference.disabled = !route;
  if (reference.disabled || previous !== route?.name) reference.checked = false;
  reference.dataset.route = route?.name ?? '';
  const label = field('reference-year-label');
  if (label) label.textContent = route ? `${route.name}, year ${route.world.at}` : '';
  const title = field('reference-grow-title'), dialog = field('reference-grow');
  const growing = route ? `Growing the ${route.name} world` : 'Growing the reference world';
  if (title) title.textContent = growing;
  if (dialog) dialog.setAttribute('aria-label', growing);
}

/** The optional starting date, only while the form still names the route's world. */
export function referenceYearAsked(): number | null {
  const route = formRoute();
  const reference = field<HTMLInputElement>('reference-year');
  return reference.checked && route && reference.dataset.route === route.name ? route.world.at : null;
}

/** A new world (`fresh`) as the form is sent; a saved world (`open`, its gzip) as one is picked; a tape (`tape`, its gzip)
 * as one is picked or dropped on the page. */
export function listenForm(fresh: () => void, open: (gz: ArrayBuffer) => void, tape: (gz: ArrayBuffer) => void): void {
  const picked = (to: (gz: ArrayBuffer) => void) => (e: Event) => { const f = (e.target as HTMLInputElement).files?.[0]; if (f) f.arrayBuffer().then(to); };
  field<HTMLInputElement>('saved').onchange = picked(open);
  field<HTMLInputElement>('file').onchange = picked(tape);
  const form = field<HTMLFormElement>('live');
  listenPickers(form);
  form.addEventListener('input', refreshReferenceChoice);
  form.addEventListener('click', refreshReferenceChoice);
  const preset = field<HTMLSelectElement>('route-preset');
  for (const route of routes) preset.add(new Option(route.name));
  preset.onchange = () => {
    const route = routes.find(r => r.name === preset.value);
    if (!route) return;
    const w = route.world;
    // (A route's places were found on an island of standard cells on the finest ground: `formRoute`.)
    fillForm(new URLSearchParams({ seed: String(w.seed), size: String(w.size), band: w.band.join(','), shape: w.shape, weather: w.weather, variety: String(w.variety), coldRoster: w.coldRoster ? '1' : '0', adaptive: '0', coarse: '0' }));
    preset.value = '';
  };
  field('dice').onclick = () => { field<HTMLInputElement>('seed').value = String(Math.floor(Math.random() * SEED_RANDOM_MOST)); refreshReferenceChoice(); };
  refreshReferenceChoice();
  form.onsubmit = e => { e.preventDefault(); fresh(); };
  // (Entering and leaving the page's elements while dragging: the drop zone shows while the drag is over the page.)
  let depth = 0;
  const zone = field('drop');
  addEventListener('dragenter', e => { e.preventDefault(); depth++; zone.hidden = false; });
  addEventListener('dragleave', () => { if (--depth <= 0) zone.hidden = true; });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); depth = 0; zone.hidden = true; e.dataTransfer?.files[0]?.arrayBuffer().then(tape); });
}
