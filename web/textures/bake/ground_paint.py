"""Build Summer gouache material strips from the split source strips.

python3 bake/ground_paint.py RAW_DIR OUT_DIR
Run sizes.py on the output to make the smaller texture sizes. The source
directory holds the unpainted 512 px strips, including strips.json. Colours
are albedo samples. The shader applies daylight and shadow in world space.
"""
from pathlib import Path
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

from water import SIDE, wave_layer

# Stroke half widths in texels. A broad underpainting joins the grains
# of each material. Shorter marks follow the edge of a pebble or a leaf.
WASH = 9
BRUSH = 4
# Ground layer numbers from detail_names.wgsl.
STONE = (0, 1, 7, 8, 17)
FOLIAGE = (3, 9, 10, 13, 16)
RIPPLES = (4, 5, 14, 15, 18)
# Warm light on raised grains and a cool pigment at their base.
LIGHT = np.array([1.08, 1.035, .91])
SHADE = np.array([.88, .98, 1.15])


def strokes(image, source, rng, layer, radius):
    """Follow the tangent to each local edge. Cross a seam on both sides."""
    blur = gaussian_filter(source, (radius * .42, radius * .42, 0), mode='wrap')
    tone = blur.mean(axis=2)
    dy, dx = (np.roll(tone, -1, axis=i) - np.roll(tone, 1, axis=i) for i in (0, 1))
    angle = np.arctan2(-dx, dy)
    brush = ImageDraw.Draw(image)
    # The chisel leaves a split at its trailing edge.
    shape = np.array([[-1, -.4], [-.68, -.93], [.44, -1], [1, -.5],
                      [.84, .65], [-.56, 1], [-.93, .65], [-.68, .39]])
    for y, x in rng.integers(SIDE, size=(SIDE * SIDE // (2 * radius * radius), 2)):
        heading = angle[y, x]
        if layer in RIPPLES:
            heading = .3 * math.sin(heading)
        heading += rng.uniform(-.33, .33)
        a, b = math.cos(heading), math.sin(heading)
        length = radius * rng.uniform(1.0, 1.75 if layer in STONE else 3.15)
        half = radius * rng.uniform(.48, 1.08)
        points = shape @ [[length * a, length * b], [-half * b, half * a]]
        pigment = .68 * blur[y, x] + .32 * source[y, x]
        hot = np.clip(.5 + .025 * (tone[y, x] - source[y, x].mean()) + rng.uniform(-.42, .42), 0, 1)
        tint = SHADE + hot * (LIGHT - SHADE)
        colour = tuple(np.clip(pigment * tint * (.91 + .18 * hot), 0, 255).astype(int))
        for u in [x, x + SIDE] if x < length else [x, x - SIDE] if x + length >= SIDE else [x]:
            for v in [y, y + SIDE] if y < length else [y, y - SIDE] if y + length >= SIDE else [y]:
                brush.polygon([tuple(p) for p in (points + [u, v]).round().astype(int)], fill=colour)


def paint(source, layer):
    rng = np.random.default_rng(716 + layer)
    img = Image.fromarray(source)
    samples = source.astype(float)
    strokes(img, samples, rng, layer, WASH)
    wash = np.asarray(img, dtype=float)
    strokes(img, samples, rng, layer, BRUSH)
    # Leave the grain of a cut rock readable. Keep the gaps between leaves.
    tooth = .34 if layer in STONE + FOLIAGE else .15
    colour = .22 * wash + (.78 - tooth) * np.asarray(img) + tooth * samples
    return np.clip(colour + rng.normal(0, 1.6, (SIDE, SIDE, 1)), 0, 255).astype('uint8')


# Sidelight across deposits of pigment, periodic so the aggregate has no seams.
GRAIN_RADII = (2, 7)
POOL_RADII = (11, 16)
POOL_DARK = np.array([.52, .80, .97])
POOL_LIGHT = np.array([1.40, 1.18, .89])


def mineral(layer, n):
    colour = paint(layer, n).astype(float)
    grain = np.random.default_rng(903 + n).normal(size=layer.shape[:2])
    def field(radius):
        deposit = gaussian_filter(grain, radius, mode='wrap')
        return deposit / deposit.std()
    cut = field(GRAIN_RADII)
    pools = field(POOL_RADII)
    edge = np.roll(cut, (-2, -1), (0, 1)) - cut
    ratio = .5 + .5 * np.tanh(.74 * pools + .41 * cut)
    separation = .54 if n in STONE + RIPPLES else .84
    pigment = POOL_DARK + ratio[..., None] * (POOL_LIGHT - POOL_DARK)
    paint_light = (1 + .19 * np.tanh(edge) + .06 * cut)[..., None]
    return np.clip(colour * (1 + separation * (pigment * paint_light - 1)), 0, 255).astype('uint8')


def bake(raw, out):
    groups = json.loads((raw / 'strips.json').read_text())
    out.mkdir(exist_ok=True, parents=True)
    n = 0
    for group in ('ground', 'fire', 'surge', 'water'):
        for file in groups[group]:
            strip = np.array(Image.open(raw / file).convert('RGB'))
            for i, layer in enumerate(np.split(strip, len(strip) // SIDE)):
                if group == 'ground':
                    layer[:] = mineral(layer, n)
                    n += 1
                elif (group, i) in [('fire', 1), ('surge', 2)]:
                    layer[:] = paint(layer, n + i)
                elif group == 'water' and i == 0:
                    layer[:] = np.rint(255 * np.clip(wave_layer(), 0, 1)).astype('uint8')
            Image.fromarray(strip).save(out / file, quality=94, optimize=True, subsampling=0)


if __name__ == '__main__':
    bake(*map(Path, sys.argv[1:]))
