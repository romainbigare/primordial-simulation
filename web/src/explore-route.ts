// A route is a series of places on the existing live map, visited with its camera.
import alpineRoute from './alpine-route.json';
import warmRoutes from './warm-routes.json';
import type { Meta, World } from './data';

export interface Route {
  name: string;
  world: { seed: number; size: number; shape: string; band: number[]; weather: string; variety: number; coldRoster: boolean; at: number };
  scenes: { name: string; about: string; at: number[]; views: number[] }[];
}
export const routes: Route[] = [{ ...alpineRoute, name: 'Alpine Lake' }, ...warmRoutes];

/** A route belongs only to its specified island and starting settings. */
export function matchingRoute(m: Meta, settings?: { weather?: string; variety?: number; coldRoster?: boolean } | null): Route | undefined {
  return routes.find(({ world: w }) => !m.globe && !m.adaptive && !m.coarse_ground && m.seed === w.seed && m.w === w.size && m.h === w.size &&
    m.shape?.toLowerCase() === w.shape.toLowerCase() && m.lat_south === w.band[0] && m.lat_north === w.band[1] &&
    (!settings || ((settings.weather === undefined || settings.weather === w.weather) &&
      (settings.variety === undefined || settings.variety === w.variety) &&
      (settings.coldRoster === undefined || settings.coldRoster === w.coldRoster))));
}

/** The distance along the stream nearest a place, in metres. */
function alpineStreamDistance(stream: number[][], x: number, y: number): number {
  let bestDistance = Infinity, along = 0;
  for (let i = 1; i < stream.length; i++) {
    const a = stream[i - 1], b = stream[i], dx = b[0] - a[0], dy = b[1] - a[1];
    const length2 = dx * dx + dy * dy;
    const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length2)) : 0;
    const distance = (x - (a[0] + t * dx)) ** 2 + (y - (a[1] + t * dy)) ** 2;
    if (distance < bestDistance) { bestDistance = distance; along = a[2] + t * (b[2] - a[2]); }
  }
  return along;
}

/** Step through a route and change its view scale without leaving the map. */
export class ExploreRoute {
  private world: World | null = null;
  private route: Route | null = null;
  private at = 0;
  // Arrive at the stop’s own framing. Explicit scale buttons stay centred on it.
  private scale: number | null = null;
  private version = 0;
  private following = false;
  private stream: number[][] = [];
  private coursePending = false;
  private courseDirty = false;
  private readonly scales = alpineRoute.zoom.filter(zoom => zoom.label !== 'Island');
  private readonly box = document.getElementById('explore-route')!;
  private readonly name = document.getElementById('route-name') as HTMLButtonElement;
  private readonly content = document.getElementById('route-content')!;
  private readonly count = document.getElementById('route-count')!;
  private readonly about = document.getElementById('route-about')!;
  private readonly note = document.getElementById('route-note')!;
  private readonly previous = document.getElementById('route-prev') as HTMLButtonElement;
  private readonly next = document.getElementById('route-next') as HTMLButtonElement;
  private readonly zooms = document.getElementById('route-zooms')!;
  private readonly waterBox = document.getElementById('route-water-box')!;
  private readonly water = document.getElementById('route-water') as HTMLInputElement;
  private readonly distance = document.getElementById('route-distance') as HTMLOutputElement;

  constructor(private readonly current: () => World | null, private readonly groundVersion: () => number,
    private readonly look: (x: number, y: number, mpp: number) => void, private readonly fit: () => void, private readonly follow: (x: number, y: number) => void,
    private readonly course: (at: [number, number]) => Promise<number[][] | null>) {
    this.previous.onclick = () => this.go(this.at - 1);
    this.next.onclick = () => this.go(this.at + 1);
    document.getElementById('route-close')!.onclick = () => this.close();
    this.name.onclick = () => this.collapse(!this.content.hidden);
    this.water.disabled = true;
    this.water.oninput = () => this.followWater();
    const island = document.createElement('button');
    island.type = 'button'; island.textContent = 'Island'; island.title = 'Fit the whole island';
    island.onclick = () => {
      this.scale = -1;
      if (this.following) { this.fit(); this.markScale(); } else this.go(this.at, -1);
    };
    this.zooms.append(island);
    this.scales.forEach((zoom, i) => {
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = zoom.label;
      button.title = `${zoom.mpp} metres per pixel`;
      button.onclick = () => { this.scale = i; if (this.following) this.followWater(true); else this.go(this.at, i); };
      this.zooms.append(button);
    });
  }

  open(world: World, route: Route): void {
    if (matchingRoute(world.meta) !== route) return;
    this.route = route; this.world = world; this.version = this.groundVersion();
    this.stream = []; this.water.disabled = true; this.setDistance(0);
    this.waterBox.hidden = !route.scenes.some(scene => scene.name === 'outlet');
    this.box.hidden = false; this.collapse(false); this.go(0); if (!this.waterBox.hidden) this.groundChanged();
  }

  close(): void { this.box.hidden = true; this.world = null; this.route = null; this.courseDirty = false; }

  /** Read the channel again only when this open route's drawn ground or shore changes. */
  groundChanged(): void {
    if (!this.world || this.waterBox.hidden) return;
    this.courseDirty = true; this.water.disabled = true;
    this.distance.textContent = 'Finding water…';
    if (!this.coursePending) void this.readCourse();
  }

  private async readCourse(): Promise<void> {
    this.coursePending = true;
    try {
      while (this.world && this.courseDirty) {
        this.courseDirty = false;
        const world = this.world, route = this.route, outlet = route?.scenes.find(scene => scene.name === 'outlet');
        const points = outlet ? await this.course([outlet.at[0], outlet.at[1]]) : null;
        if (this.world !== world || this.route !== route) continue;
        if (this.courseDirty) continue;
        this.stream = points ?? [];
        this.water.disabled = this.stream.length < 2;
        if (this.water.disabled) { this.distance.textContent = 'Watercourse unavailable'; continue; }
        this.water.max = String(this.stream[this.stream.length - 1][2]);
        const scene = route!.scenes[this.at];
        this.setDistance(this.following ? Math.min(Number(this.water.value), Number(this.water.max)) : alpineStreamDistance(this.stream, scene.at[0], scene.at[1]));
      }
    } finally { this.coursePending = false; }
  }

  private collapse(collapsed: boolean): void {
    this.content.hidden = collapsed; this.box.classList.toggle('collapsed', collapsed);
    this.name.setAttribute('aria-expanded', String(!collapsed));
    this.setName(this.name.textContent ?? 'Route');
  }

  private setName(name: string): void {
    this.name.textContent = name;
    this.name.setAttribute('aria-label', `${this.content.hidden ? 'Expand route' : 'Collapse route'}: ${name}`);
  }

  private setDistance(distance: number): void {
    this.water.value = String(distance);
    const text = `${(distance / 1000).toFixed(1)} kilometres downstream`;
    this.water.setAttribute('aria-valuetext', text); this.distance.textContent = `${(distance / 1000).toFixed(1)} km`;
  }

  private followWater(changeZoom = false): void {
    if (!this.world || this.current() !== this.world || matchingRoute(this.world.meta) !== this.route) { this.close(); return; }
    const route = this.route!;
    const distance = Number(this.water.value), stream = this.stream;
    if (stream.length < 2) return;
    let next = 1;
    while (next < stream.length - 1 && stream[next][2] < distance) next++;
    const a = stream[next - 1], b = stream[next], span = b[2] - a[2];
    const share = span > 0 ? Math.max(0, Math.min(1, (distance - a[2]) / span)) : 0;
    const x = a[0] + (b[0] - a[0]) * share, y = a[1] + (b[1] - a[1]) * share;
    this.setDistance(distance);
    this.at = route.scenes.reduce((best, scene, i, scenes) =>
      Math.hypot(scene.at[0] - x, scene.at[1] - y) < Math.hypot(scenes[best].at[0] - x, scenes[best].at[1] - y) ? i : best, 0);
    this.previous.disabled = this.at === 0; this.next.disabled = this.at === route.scenes.length - 1;
    this.following = true; this.setName('Following water'); this.count.textContent = '';
    this.about.textContent = 'Move along the outlet towards lower ground.';
    this.note.textContent = this.groundVersion() === this.version ? `Surveyed in year ${route.world.at}. Water can change.` :
      'The ground has changed since this route opened. The water may take another course.';
    if (this.scale === -1) { this.scale = 0; this.look(x, y, this.scales[0].mpp); }
    else if (changeZoom && this.scale !== null) this.look(x, y, this.scales[this.scale].mpp);
    else this.follow(x, y);
    this.markScale();
  }

  private markScale(): void {
    const selected = this.scale;
    Array.from(this.zooms.children).forEach((button, i) => button.setAttribute('aria-pressed', String(selected !== null && i === selected + 1)));
  }

  private go(at: number, scale: number | null = null): void {
    if (!this.world || this.current() !== this.world || matchingRoute(this.world.meta) !== this.route) { this.close(); return; }
    const route = this.route!;
    this.following = false; this.at = Math.max(0, Math.min(route.scenes.length - 1, at));
    const scene = route.scenes[this.at];
    const mpp = scene.views[0];
    const preset = this.scales.findIndex(zoom => zoom.mpp === mpp);
    this.scale = scale ?? (preset >= 0 ? preset : null);
    this.setName(scene.name);
    this.count.textContent = `${this.at + 1} / ${route.scenes.length}`;
    this.about.textContent = scene.about;
    if (this.stream.length >= 2) this.setDistance(alpineStreamDistance(this.stream, scene.at[0], scene.at[1]));
    this.note.textContent = this.groundVersion() === this.version ? `Surveyed in year ${route.world.at}. Land, water and plants can change.` :
      'The ground has changed since this route opened. These places may look different.';
    this.previous.disabled = this.at === 0; this.next.disabled = this.at === route.scenes.length - 1;
    this.markScale();
    if (this.scale === -1) this.fit();
    else this.look(scene.at[0], scene.at[1], this.scale === null ? mpp : this.scales[this.scale].mpp);
  }
}
