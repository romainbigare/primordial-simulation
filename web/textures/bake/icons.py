"""icons.py DIR: the animals' icons, DIR/animal-icons.png, one cell of `ICON` x `ICON` texels a side for each animal of
DIR/animals.json, in its order, in a row: the animal standing, seen from the side (its east heading), cut from the
sprites `animals.cjs` baked (DIR/animals*.png, layers of 512 x 512 stacked down a file) by the words of its cells' boxes (`table` of
DIR/animals.json, read as animals.wgsl's `cell_box` reads them), its colour made straight again (the boxes hold it premultiplied by its cover, in light),
trimmed to what it covers and centred with a margin. The page draws them on the map's
herd badges and on the Animals panel's cards (web/src/herd-badges.ts, web/src/animals-panel.ts).
"""
import json
import os
import re
import sys

import numpy as np
from PIL import Image

SIDE = 512
# Layers a file holds, stacked down it.
LAYERS_A_FILE = 4
# The multiple of texels a box's corner and size are (animals.cjs `ALIGN`).
ALIGN = 4
# The poses' headings baked (north, north-east, east, south-east, south): the one shown is the east's.
HEADINGS = 5
EAST = 2
# An icon's side, texels, and the share of it the animal's longer side takes.
ICON = 96
FILL = 0.86
# A texel counts as the animal's where its cover is at least this.
COVERED = 24
TABLE = os.path.join(os.path.dirname(__file__), '..', '..', 'shaders', 'lib', 'animals.wgsl')


def table(text, name):
    """The numbers of the table `name` of animals.wgsl."""
    found = re.search(rf'const {name}_TABLE: array<\w+, \d+> = array<\w+, \d+>\(([^)]*)\);', text)
    return [int(v) for v in found.group(1).split(',')]


def layer_of(folder, files, k):
    """Layer `k` of the animals' sprites, an image `SIDE` x `SIDE`."""
    sheet = Image.open(os.path.join(folder, files[k // LAYERS_A_FILE])).convert('RGBA')
    top = (k % LAYERS_A_FILE) * SIDE
    return sheet.crop((0, top, SIDE, top + SIDE))


def light_of(byte):
    """The light of sRGB bytes `byte` (IEC 61966-2-1)."""
    c = byte / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def byte_of(light):
    """The sRGB byte of light `light`, 0..1."""
    c = np.where(light <= 0.0031308, 12.92 * light, 1.055 * np.power(np.maximum(light, 0.0), 1 / 2.4) - 0.055)
    return np.clip(np.floor(c * 255 + 0.5), 0, 255).astype(np.uint8)


def box_of(words, cell):
    """The layer and the corner and size in it, texels, of cell `cell`: the words `cell_box` of animals.wgsl reads."""
    w0, w1 = words[2 * cell], words[2 * cell + 1]
    return w0 & 127, ((w0 >> 7) & 127) * ALIGN, ((w0 >> 14) & 127) * ALIGN, (((w0 >> 21) & 127) + 1) * ALIGN, ((w1 & 127) + 1) * ALIGN


def icon(folder, files, words, cell):
    """The icon of the cell `cell`."""
    layer, x, y, w, h = box_of(words, cell)
    raw = np.asarray(layer_of(folder, files, layer).crop((x, y, x + w, y + h))).astype(np.float64)
    cover = raw[:, :, 3:] / 255.0
    rgb = byte_of(light_of(raw[:, :, :3]) / np.maximum(cover, 1e-3))
    animal = Image.fromarray(np.concatenate([rgb, raw[:, :, 3:].astype(np.uint8)], axis=2), 'RGBA')
    box = animal.getchannel('A').point(lambda a: 255 if a >= COVERED else 0).getbbox()
    animal = animal.crop(box)
    scale = FILL * ICON / max(animal.size)
    animal = animal.resize((max(1, round(animal.width * scale)), max(1, round(animal.height * scale))), Image.LANCZOS)
    out = Image.new('RGBA', (ICON, ICON))
    out.paste(animal, ((ICON - animal.width) // 2, (ICON - animal.height) // 2))
    return out


def main(folder):
    animals = json.load(open(os.path.join(folder, 'animals.json')))
    files = json.load(open(os.path.join(folder, 'strips.json')))['animals']
    first = table(open(TABLE).read(), 'ANIMAL_CELL_FIRST')
    sheet = Image.new('RGBA', (ICON * len(first), ICON))
    for e, cell in enumerate(first):
        sheet.paste(icon(folder, files, animals['table'], cell + EAST), (e * ICON, 0))
    sheet.save(os.path.join(folder, 'animal-icons.png'), optimize=True)
    print(f'animal-icons.png: {len(first)} icons of {ICON} px')


if __name__ == '__main__':
    main(sys.argv[1])
