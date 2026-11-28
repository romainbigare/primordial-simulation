// The Layers panel's grid: a tile for each layer of the world, by group, a small picture of the layer (pictures.ts)
// with its name and icon. A tap on a tile shows the layer or clears it; the pictures are drawn only while the panel is
// open, and again as the frame changes.
import type { RGB } from './earth';
import type { World } from './data';
import { IconName, iconSvg } from './icons';
import { GROUP_ICONS, LAYER_GROUPS, LAYER_ICONS, layerLabel } from './inspect';
import { layerPicture, rampTable } from './pictures';

/** The name of the group of the layers outside the others. */
const OTHER = 'Other';

export class LayerTiles {
  /** Each layer's picture and tile, and its ramp's colours (made when first drawn). */
  private pictures = new Map<string, HTMLCanvasElement>();
  private tiles = new Map<string, HTMLElement>();
  private ramps = new Map<string, RGB[]>();

  /** The grids go in `host`; `pick` hears the layer a tap names. */
  constructor(private host: HTMLElement, private pick: (name: string) => void) {}

  /** The tiles of the layers `names` of `world`, in the groups of the panel. */
  build(world: World, names: string[]): void {
    const grouped = LAYER_GROUPS.map(([g, labels]): [string, string[]] => [g, Object.keys(labels).filter(n => names.includes(n))]);
    const others = names.filter(n => !grouped.some(([, ns]) => ns.includes(n)));
    this.pictures.clear(); this.tiles.clear(); this.ramps.clear();
    this.host.replaceChildren(...[...grouped, [OTHER, others] as [string, string[]]].filter(([, ns]) => ns.length).map(([g, ns]) => {
      const group = document.createElement('div'), grid = document.createElement('div');
      group.className = 'layergroup'; grid.className = 'tilegrid';
      group.innerHTML = `<h3>${iconSvg(GROUP_ICONS[g])}${g}</h3>`;
      grid.replaceChildren(...ns.map(n => this.tile(n, GROUP_ICONS[g], world)));
      group.append(grid);
      return group;
    }));
  }

  /** The tile of layer `name` of `world`, with the icon `groupIcon` where the layer has none. */
  private tile(name: string, groupIcon: IconName, world: World): HTMLElement {
    const b = document.createElement('button'), cv = document.createElement('canvas');
    cv.width = world.meta.w; cv.height = world.meta.h;
    b.className = 'tile'; b.type = 'button'; b.dataset.layer = name; b.title = layerLabel(name); b.setAttribute('aria-pressed', 'false');
    b.innerHTML = `<span class="art"><span class="badge">${iconSvg(LAYER_ICONS[name] ?? groupIcon)}</span><span class="tick">${iconSvg('check')}</span></span><span class="nm">${layerLabel(name)}</span>`;
    b.querySelector('.art')!.prepend(cv);
    b.onclick = () => this.pick(name);
    this.pictures.set(name, cv); this.tiles.set(name, b);
    return b;
  }

  /** Mark the tile of the layer shown (none: `null`). */
  mark(layer: string | null): void {
    this.tiles.forEach((b, n) => b.setAttribute('aria-pressed', String(n === layer)));
  }

  /** Show the tiles whose names hold the text searched for, and the groups that hold one of them. */
  find(text: string): void {
    const q = text.trim().toLowerCase();
    this.host.querySelectorAll<HTMLElement>('.layergroup').forEach(g => {
      let any = false;
      g.querySelectorAll<HTMLElement>('.tile').forEach(b => { const on = b.title.toLowerCase().includes(q); b.hidden = !on; any ||= on; });
      g.hidden = !any;
    });
  }

  /** Draw each layer of frame `frame` of `world` in its tile; `sea` marks the squares of the sea. */
  draw(world: World, frame: number, sea: Uint8Array): void {
    this.pictures.forEach((cv, name) => {
      if (!this.ramps.has(name)) this.ramps.set(name, rampTable(name));
      layerPicture(cv, world, frame, name, this.ramps.get(name)!, sea);
    });
  }
}
