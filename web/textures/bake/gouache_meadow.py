"""python3 gouache_meadow.py RAW_DIR OUT_DIR ROCK_DIR

Bake the map's model and carpet materials after sprites.cjs and split.py.
Run after gouache_trees.py so the fitted dimensions go in the same table.
Run sizes.py on the finished strips to build the smaller device sizes.
"""
import json
from pathlib import Path
from random import Random
import sys

import numpy as np
from PIL import Image

import cobbles
import flowers
from gouache_trees import block_in, tree
from ground_paint import SIDE, paint

# A card occupies one quarter of a model layer.
CARD = SIDE // 2
# Shapes in sprites.json with thin leaves clustered along the shoot.
NARROW = {'REED', 'RUSH', 'TUFT', 'CATTAIL', 'STEPPE', 'CACTUS'}


def card(image, family, number):
    """Light the bare stems like the matching trunk. Keep the scanned root and cutout."""
    if family in {'BARE', 'DEAD_BUSH', 'WOOD', 'DRIFTWOOD'}:
        out = block_in(image, False)[0]
    elif family in {'PAD', 'PAD_PATCH', 'PAD_FLOWER'}:
        # Waxy pads and lilies retain the broad highlights of their upper surface.
        out = Image.blend(image, block_in(image, False)[0], .30)
    else:
        shape = 'FERN' if family in NARROW else family
        painted = tree(image, shape, True, Random(number))
        # The grass shader reads brightness relative to the tuft's mean.
        out = Image.blend(image, painted, .32 if family in NARROW else .67)
    out.putalpha(image.getchannel('A'))
    return out


def models(raw, out, strips):
    spec = json.loads(Path(__file__).with_name('sprites.json').read_text())['models']
    families = []
    for row in spec['sprites']:
        group = row.get('set') or families[-1]
        families.extend([group] * len(row.get('parts', [0])) * len(row.get('turns', [0])))
    index = 0
    for file in strips:
        strip = Image.open(raw / file).convert('RGBA')
        for y in range(0, strip.height, CARD):
            for x in range(0, SIDE, CARD):
                sprite = strip.crop((x, y, x + CARD, y + CARD))
                if sprite.getbbox() and index + cobbles.TREES not in cobbles.CARDS:
                    group = families[index] if index < len(families) else 'BARE'
                    strip.paste(card(sprite, group, index), (x, y))
                index += 1
        strip.save(out / file)
        print(file, flush=True)


def carpets(raw, out, strips):
    # Reuse the matching sand, moss, plant and stone brushes from ground_paint.
    recipes = json.loads(Path(__file__).with_name('carpets.json').read_text())
    names = iter(recipes)
    brush = {'sand': 4, 'scrub': 7, 'cracked': 12}
    bouquet = flowers.render()
    for i, file in enumerate(strips):
        strip = np.array(Image.open(raw / file).convert('RGB'))
        flower_row = None
        for row, layer in enumerate(np.split(strip, len(strip) // SIDE)):
            name = next(names)
            if name == 'flowers':
                flower_row = row
            else:
                layer[:] = paint(layer, brush.get(name, 3))
        result = Image.fromarray(strip)
        if flower_row is None:
            result.save(out / file, quality=94, optimize=True, subsampling=0)
        else:
            # Mip colours use coverage as their weight, even for a single petal.
            result = result.convert('RGBA')
            result.paste(bouquet, (0, flower_row * SIDE))
            strips[i] = Path(file).with_suffix('.png').name
            result.save(out / strips[i], optimize=True)
        print(strips[i], flush=True)


def bake(raw, out, rocks):
    out.mkdir(exist_ok=True, parents=True)
    manifest = json.loads((raw / 'strips.json').read_text())
    models(raw, out, manifest['models'])
    carpets(raw, out, manifest['carpets'])
    (out / 'strips.json').write_text(json.dumps(manifest, indent=1) + '\n')
    cobbles.pack(out, rocks, out / 'sprites.wgsl')


if __name__ == '__main__':
    bake(*map(Path, sys.argv[1:]))
