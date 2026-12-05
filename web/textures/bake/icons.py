"""icons.py DIR: the animals' icons, DIR/animal-icons.png, one cell of `ICON` x `ICON` texels a side for each animal of
DIR/animals.json, in its order, in a row: the animal standing, seen from the side (its east heading), cut from the
sprites `animals.cjs` baked (DIR/animals*.png, layers of 512 x 512 stacked down a file) by the table it wrote
(web/shaders/lib/animals.wgsl), trimmed to what it covers and centred with a margin. The page draws them on the map's
herd badges and on the Animals panel's cards (web/src/herd-badges.ts, web/src/animals-panel.ts).
"""
import json
import os
import re
import sys

from PIL import Image

SIDE = 512
# Layers a file holds, stacked down it.
LAYERS_A_FILE = 4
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
    found = re.search(rf'const {name}_TABLE: array<i32, \d+> = array<i32, \d+>\(([^)]*)\);', text)
    return [int(v) for v in found.group(1).split(',')]


def layer_of(folder, files, k):
    """Layer `k` of the animals' sprites, an image `SIDE` x `SIDE`."""
    sheet = Image.open(os.path.join(folder, files[k // LAYERS_A_FILE])).convert('RGBA')
    top = (k % LAYERS_A_FILE) * SIDE
    return sheet.crop((0, top, SIDE, top + SIDE))


def icon(folder, files, layer0, cell0, grid):
    """The icon of the animal whose cells start at cell `cell0` of layer `layer0`, `grid` cells to a layer's side."""
    cell = cell0 + EAST
    per = grid * grid
    layer = layer_of(folder, files, layer0 + cell // per)
    side = SIDE // grid
    at = cell % per
    x, y = (at % grid) * side, (at // grid) * side
    animal = layer.crop((x, y, x + side, y + side))
    box = animal.getchannel('A').point(lambda a: 255 if a >= COVERED else 0).getbbox()
    animal = animal.crop(box)
    scale = FILL * ICON / max(animal.size)
    animal = animal.resize((max(1, round(animal.width * scale)), max(1, round(animal.height * scale))), Image.LANCZOS)
    out = Image.new('RGBA', (ICON, ICON))
    out.paste(animal, ((ICON - animal.width) // 2, (ICON - animal.height) // 2))
    return out


def main(folder):
    names = [e['name'] for e in json.load(open(os.path.join(folder, 'animals.json')))['entries']]
    files = json.load(open(os.path.join(folder, 'strips.json')))['animals']
    text = open(TABLE).read()
    layer0, cell0, grid = table(text, 'ANIMAL_LAYER0'), table(text, 'ANIMAL_CELL0'), table(text, 'ANIMAL_GRID')
    sheet = Image.new('RGBA', (ICON * len(names), ICON))
    for e in range(len(names)):
        sheet.paste(icon(folder, files, layer0[e], cell0[e], grid[e]), (e * ICON, 0))
    sheet.save(os.path.join(folder, 'animal-icons.png'), optimize=True)
    print(f'animal-icons.png: {len(names)} icons of {ICON} px')


if __name__ == '__main__':
    main(sys.argv[1])
