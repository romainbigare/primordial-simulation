// The thrown trees among the bodies of the sprite layer (sprite-layer.ts): the rows of the live row table that hold a tree,
// drawn by programs of their own over the other bodies (shaders/thrown.wgsl: card, shadow and root plate; tree_leaves.wgsl:
// the leaves it sheds, one quad each), so the living and the dead animals' program carries none of their code.
import { BIND, TRAIL_LEAVES, TREE_ROWS_MOST } from './layout';
import { Draw, Gpu, Pass, Uniforms, notMade } from './gpu';

const TREE_PROGRAMS = ['thrown', 'tree_leaves'];

export class ThrownTrees {
  private readonly rows = new Int32Array(TREE_ROWS_MOST);
  private readonly binds: Draw['binds'] = {};
  private readonly drawn: Draw = { rect: [0, 0, 0, 0], instances: 0, binds: this.binds };
  private count = 0;
  private shows = false;

  /** Forget the trees: the next look at the table begins. */
  clear(): void { this.count = 0; this.shows = false; }

  /** Row `slot` of the table holds a tree that shows. */
  add(slot: number): void { if (this.count < TREE_ROWS_MOST) this.rows[this.count++] = slot; }

  /** Ready the draws over the bodies' draw `bodies` (its rectangle and bindings); what is not made yet is told in `waiting`. */
  prepare(gpu: Gpu, bodies: Draw, waiting: string[]): void {
    if (!this.count) return;
    const missing = notMade(gpu, TREE_PROGRAMS);
    waiting.push(...missing);
    this.shows = !missing.length;
    if (!this.shows) return;
    const list = new Uniforms(TREE_ROWS_MOST / 4);
    for (let k = 0; k < this.count; k += 4) list.ivec4(...this.rows.subarray(k, Math.min(k + 4, this.count)));
    this.drawn.rect = bodies.rect;
    Object.assign(this.binds, bodies.binds, { [BIND.treeRows]: list.buffer });
  }

  /** Draw the cards, then the leaves over them, hidden by the trees of `trees`. */
  draw(p: Pass, trees: Draw['binds']): void {
    if (!this.shows) return;
    Object.assign(this.binds, trees);
    p.draw('thrown', { ...this.drawn, instances: this.count }, true);
    p.draw('tree_leaves', { ...this.drawn, instances: this.count * TRAIL_LEAVES }, true);
  }
}
