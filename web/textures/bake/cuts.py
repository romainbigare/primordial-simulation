"""cuts.py: writes web/shaders/lib/sprite_cuts.wgsl, the two numbers of each sprite that say how much of the ground its sprite covers, from the strips the page loads
(web/textures/strips.json, the layers at 512 x 512) and the sprites' boxes (web/shaders/lib/sprites.wgsl, written by sprites.cjs):

  model_fill  the mean cover of the sprite's content box (the ground its sprite covers, over the box's), read by the cover's marks and by the ground job (models.wgsl);
  model_cut   of each tree, for each level of its mips (the mean of four texels, as the page makes them: detail-worker.ts `photoMips`), the cover at which the share of the
              level's texels that show is `model_fill` (models.wgsl `dense_cover`'s edge), so a crown drawn sharp covers as much ground as one drawn soft, at any size.

Run it after sprites.cjs (or split.py/sizes.py changed a strip), from web/: `python3 textures/bake/cuts.py`. With `--check` it also prints, for the trees, the cover the page draws over
`model_fill` at widths of 3 to 64 px and fails where the median is more than 6 % off from 4 px on.
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
TEXTURES = os.path.join(ROOT, 'textures')
LIB = os.path.join(ROOT, 'shaders', 'lib')
# The levels of a tree's mips whose cut is kept: a sprite's content is `model_w` of 512 texels wide, so level k is its footprint of 2^k texels a pixel.
LEVELS = 9
# The width of a sharpened edge at its widest, in cover (models.wgsl `TREE_EDGE`).
EDGE = 0.25


def table(src, name):
    m = re.search(r'const ' + name + r'_TABLE: array<f32, \d+> = array<f32, \d+>\(([^)]*)\)', src)
    return [float(x) for x in m.group(1).split(',')]


def smooth(a, b, x):
    t = np.clip((x - a) / np.maximum(b - a, 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def strip_layers(names):
    """The cover of each layer of the strips `names`, in order, 0..1."""
    out = []
    for name in names:
        rgba = np.asarray(Image.open(os.path.join(TEXTURES, name)).convert('RGBA'))
        side = rgba.shape[1]
        out += [rgba[y:y + side, :, 3].astype(np.float64) / 255 for y in range(0, rgba.shape[0], side)]
    return out


def box_of(w, h, side, foot):
    """The rows and columns of a sprite's content box in its cell (`side` texels, its foot `foot` texels above the bottom): sprite.html `fillOf`."""
    x0, x1 = round(side / 2 - w * side / 2), round(side / 2 + w * side / 2)
    y1 = side - foot
    return slice(round(y1 - h * side), y1), slice(x0, x1)


def mips(cover):
    out = [cover]
    while out[-1].shape[0] > 1:
        c = out[-1]
        n = c.shape[0] // 2
        out.append(c.reshape(n, 2, n, 2).mean(axis=(1, 3)))
    return out


def cut_for(values, fill):
    """The cover at which the share of `values` that shows, with an edge `EDGE` wide, is `fill`."""
    lo, hi = -EDGE, 1 + EDGE
    for _ in range(40):
        c = (lo + hi) / 2
        if smooth(c - EDGE, c + EDGE, values).mean() > fill:
            lo = c
        else:
            hi = c
    return (lo + hi) / 2


def drawn(levels, cuts, box, wt, fill, px):
    """The mean cover over the box of a tree drawn `px` pixels wide: the page's trilinear mix of two levels and of their cuts, sharpened by the ease of `SHARP_PX`."""
    level = np.clip(np.log2(max(wt / px, 1)), 0, len(levels) - 2)
    k, f = int(level), level - int(level)
    full = lambda lv, j: np.kron(lv, np.ones((2 ** j, 2 ** j)))[box]
    d = (1 - f) * full(levels[k], k) + f * full(levels[k + 1], k + 1)
    c = (1 - f) * cuts[k] + f * cuts[k + 1]
    e = min(EDGE, 0.5 / max(px / (wt / 2 ** level), 1))
    ease = float(smooth(3.0, 6.0, np.array(px)))
    return ((1 - ease) * d + ease * smooth(c - e, c + e, d)).mean() / fill


def main():
    strips = json.load(open(os.path.join(TEXTURES, 'strips.json')))
    sprites = open(os.path.join(LIB, 'sprites.wgsl')).read()
    w, h = table(sprites, 'MODEL_W'), table(sprites, 'MODEL_H')
    trees_n = int(re.search(r'const TREES = (\d+);', sprites).group(1))
    trees, models = strip_layers(strips['trees']), strip_layers(strips['models'])
    fills, cuts, boxes, levels = [], [], [], []
    tree_side = trees[0].shape[0]
    for s in range(len(w)):
        if s < trees_n:
            cell = trees[s]
            box = box_of(w[s], h[s], cell.shape[0], 2)
            fill = cell[box].mean()
            lv = mips(cell)
            cuts.append([cut_for(np.kron(l, np.ones((2 ** k, 2 ** k)))[box], fill) for k, l in enumerate(lv[:LEVELS])])
            boxes.append(box)
            levels.append(lv)
        else:
            k = s - trees_n
            layer, n = models[k // 4], models[0].shape[0] // 2
            cell = layer[(k % 4 // 2) * n:(k % 4 // 2 + 1) * n, (k % 2) * n:(k % 2 + 1) * n]
            fill = cell[box_of(w[s], h[s], n, 2)].mean()
        fills.append(fill)
    if '--check' in sys.argv:
        bad = False
        for px in (3, 4, 5, 6, 8, 12, 24, 64):
            r = np.array([drawn(levels[s], cuts[s], boxes[s], 512 * w[s], fills[s], px) for s in range(trees_n)])
            print(f'{px:3d} px: drawn / fill median {np.median(r):.3f}  p10 {np.percentile(r, 10):.3f}  p90 {np.percentile(r, 90):.3f}')
            bad |= px >= 4 and abs(np.median(r) - 1) > 0.06
        if bad:
            sys.exit('cuts.py: a tree is drawn more than 6 % off its fill')
    num = lambda v: f'{v:.4f}'
    out = [
        '// The sprites\' mean cover and the trees\' cuts, written by web/textures/bake/cuts.py (run it after sprites.cjs or sizes.py: docs/workflow.md 6); do not edit.',
        '// Each sprite\'s mean cover over its content\'s box: the ground its sprite covers.',
        f'const MODEL_FILL_TABLE: array<f32, {len(fills)}> = array<f32, {len(fills)}>({", ".join(num(f) for f in fills)});',
        'fn model_fill(s: i32) -> f32 { return MODEL_FILL_TABLE[s]; }',
        '',
        f'// The levels of a tree\'s mips whose cut is kept (a level is 2^k texels of the sprite\'s content a pixel).',
        f'const CUT_LEVELS = {LEVELS};',
        '// The side of the trees\' layers the levels count from, texels.',
        f'const CUT_SIDE = {tree_side}.0;',
        '// Of each tree, for each level, the cover at which the share of its texels that show is its `model_fill` (models.wgsl `dense_cover`).',
        f'const MODEL_CUT_TABLE: array<f32, {trees_n * LEVELS}> = array<f32, {trees_n * LEVELS}>({", ".join(num(c) for row in cuts for c in row)});',
        'fn model_cut(s: i32, level: i32) -> f32 { return MODEL_CUT_TABLE[s * CUT_LEVELS + level]; }',
        '',
    ]
    open(os.path.join(LIB, 'sprite_cuts.wgsl'), 'w').write('\n'.join(out))
    print(f'sprite_cuts.wgsl: {len(fills)} fills, {trees_n} trees x {LEVELS} cuts')


main()
