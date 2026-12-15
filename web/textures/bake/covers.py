"""covers.py: writes web/shaders/lib/sprite_ground.wgsl, how much of the ground each sprite covers when it is drawn `dense` times as dense, from the strips the page loads
(web/textures/strips.json, the layers at 512 x 512) and the sprites' boxes (web/shaders/lib/sprites.wgsl, written by sprites.cjs):

  For each sprite the texels of its content box at the finest level, in `COVER_BINS` bins of their cover (`COVER_EDGES`): each bin's share of the box and its mean cover.
  `sprite_ground(s, dense)` is the sum over the bins of share x layered_cover(mean, dense) (models.wgsl): the mean cover of the box, which the page draws, at any `dense`
  and exactly the box's mean cover at 1. A texel with half its leaves shows twice as much with two layers of them, a texel with all of them shows no more, so the box's cover
  over `dense` layers is not layered_cover of its mean.

Run it after sprites.cjs (or split.py/sizes.py changed a strip), from web/: `python3 textures/bake/covers.py`. With `--check` it also prints the largest error of the bins against the
texels, for `dense` 1 to 8.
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
# The edges of the bins of cover (0..1): the empty texels, then finer where a texel's cover changes the layered cover most. The last edge is over 1.
COVER_EDGES = [0, 0.004, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99, 1.01]
COVER_BINS = len(COVER_EDGES) - 1


def table(src, name):
    m = re.search(r'const ' + name + r'_TABLE: array<f32, \d+> = array<f32, \d+>\(([^)]*)\)', src)
    return [float(x) for x in m.group(1).split(',')]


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


def layered(a, dense):
    return 1 - (1 - np.minimum(a, 1)) ** dense


def main():
    strips = json.load(open(os.path.join(TEXTURES, 'strips.json')))
    sprites = open(os.path.join(LIB, 'sprites.wgsl')).read()
    w, h = table(sprites, 'MODEL_W'), table(sprites, 'MODEL_H')
    trees_n = int(re.search(r'const TREES = (\d+);', sprites).group(1))
    trees, models = strip_layers(strips['trees']), strip_layers(strips['models'])
    bins, worst = [], 0.0
    for s in range(len(w)):
        if s < trees_n:
            v = trees[s][box_of(w[s], h[s], trees[s].shape[0], 2)].ravel()
        else:
            k = s - trees_n
            layer, n = models[k // 4], models[0].shape[0] // 2
            cell = layer[(k % 4 // 2) * n:(k % 4 // 2 + 1) * n, (k % 2) * n:(k % 2 + 1) * n]
            v = cell[box_of(w[s], h[s], n, 2)].ravel()
        idx = np.digitize(v, COVER_EDGES) - 1
        share = np.bincount(idx, minlength=COVER_BINS) / len(v)
        mean = np.array([v[idx == i].mean() if (idx == i).any() else 0.0 for i in range(COVER_BINS)])
        bins.append((share, mean))
        for dense in (1, 2, 4, 8):
            exact = layered(v, dense).mean()
            worst = max(worst, abs((share * layered(mean, dense)).sum() - exact) / max(exact, 1e-3))
    if '--check' in sys.argv:
        print(f'bins against texels: largest error {worst:.4f} of the cover, dense 1 to 8')
    num = lambda v: f'{v:.4f}'
    cells = ', '.join(f'vec2f({num(sh)}, {num(m)})' for share, mean in bins for sh, m in zip(share, mean))
    out = [
        '// How much of the ground each sprite covers, written by web/textures/bake/covers.py (run it after sprites.cjs or sizes.py: docs/workflow.md 6); do not edit.',
        '// The bins of the covers of each sprite\'s content box (its texels at the finest level): the share of the box in a bin and the bin\'s mean cover.',
        f'const COVER_BINS = {COVER_BINS};',
        f'const SPRITE_COVER_TABLE: array<vec2f, {len(bins) * COVER_BINS}> = array<vec2f, {len(bins) * COVER_BINS}>({cells});',
        '// The mean cover of sprite s\'s content box drawn `dense` times as dense (models.wgsl `dense_cover`): the ground it covers over its box\'s; at 1 its mean cover.',
        'fn sprite_ground(s: i32, dense: f32) -> f32 {',
        '  var ground = 0.0;',
        '  for (var i = 0; i < COVER_BINS; i++) {',
        '    let bin = SPRITE_COVER_TABLE[s * COVER_BINS + i];',
        '    ground += bin.x * layered_cover(bin.y, dense);',
        '  }',
        '  return ground;',
        '}',
        '',
    ]
    open(os.path.join(LIB, 'sprite_ground.wgsl'), 'w').write('\n'.join(out))
    print(f'sprite_ground.wgsl: {len(bins)} sprites x {COVER_BINS} bins')


main()
