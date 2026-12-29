"""icons.py DIR: the animals' icons, DIR/animal-icons.png, one cell of `ICON` x `ICON` texels a side for each animal of
DIR/animals.json, in its order, in a row (an entry with no sprites has its pack in DIR/icons/): the animal standing, seen from the side (its east heading), cut from the pack
`animals.cjs` baked (DIR/animals/<name>-base-<size>.png, the cells' boxes shelved in one image, the pack's table in its chunk `anBx`: `table`) at
`ICON_FROM` texels of the body's length (the nearest size it has), its colour made straight again (the boxes hold it premultiplied by its cover, in light),
trimmed to what it covers and centred with a margin. The page draws them on the map's
herd badges and on the Animals panel's cards (web/src/herd-set.ts, web/src/animals-panel.ts).
"""
import json
import os
import struct
import sys

import numpy as np
from PIL import Image

# The animal's body length in texels the icon is cut at, or the nearest size it has below.
ICON_FROM = 96
# The poses' headings baked (north, north-east, east, south-east, south): the one shown is the east's.
EAST = 2
# An icon's side, texels, and the share of it the animal's longer side takes.
ICON = 96
ICON_FILL = 0.86
# A texel counts as the animal's where its cover is at least this.
COVERED = 24
# The private chunk of a pack file that holds its table (animal-pack.cjs `CHUNK`): the frame's side and the number of cells, then for each cell its place in the image,
# its size and its box's corner, 16 bits each.
CHUNK = b'anBx'


def table(path):
    """The cells' boxes of a pack file: for each, its place in the image and its size, texels."""
    data = open(path, 'rb').read()
    at = 8
    while at < len(data):
        n, kind = struct.unpack('>I4s', data[at:at + 8])
        if kind == CHUNK:
            count = struct.unpack('<H', data[at + 8 + 2:at + 8 + 4])[0]
            return [struct.unpack('<4H', data[at + 8 + 4 + 12 * i:at + 8 + 4 + 12 * i + 8]) for i in range(count)]
        at += 12 + n
    raise ValueError(f'{path}: no table')


def light_of(byte):
    """The light of sRGB bytes `byte` (IEC 61966-2-1)."""
    c = byte / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def byte_of(light):
    """The sRGB byte of light `light`, 0..1."""
    c = np.where(light <= 0.0031308, 12.92 * light, 1.055 * np.power(np.maximum(light, 0.0), 1 / 2.4) - 0.055)
    return np.clip(np.floor(c * 255 + 0.5), 0, 255).astype(np.uint8)


def icon(path, cell):
    """The icon of cell `cell` of the pack file `path`."""
    x, y, w, h = table(path)[cell]
    raw = np.asarray(Image.open(path).convert('RGBA').crop((x, y, x + w, y + h))).astype(np.float64)
    cover = raw[:, :, 3:] / 255.0
    rgb = byte_of(light_of(raw[:, :, :3]) / np.maximum(cover, 1e-3))
    animal = Image.fromarray(np.concatenate([rgb, raw[:, :, 3:].astype(np.uint8)], axis=2), 'RGBA')
    box = animal.getchannel('A').point(lambda a: 255 if a >= COVERED else 0).getbbox()
    animal = animal.crop(box)
    scale = ICON_FILL * ICON / max(animal.size)
    animal = animal.resize((max(1, round(animal.width * scale)), max(1, round(animal.height * scale))), Image.LANCZOS)
    out = Image.new('RGBA', (ICON, ICON))
    out.paste(animal, ((ICON - animal.width) // 2, (ICON - animal.height) // 2))
    return out


def people_icon(folder):
    """Two heads and shoulders, wide enough to read on a small badge."""
    out = Image.new('RGBA', (ICON, ICON))
    for kind, x, y in [('man', 0, 6), ('woman', 41, 15)]:
        # The last heading faces the camera.
        front = icon(os.path.join(folder, 'animals', f'human-{kind}-base-96.png'), 4)
        bust = front.crop((32, 5, 64, 48)).resize((55, 74), Image.LANCZOS)
        out.alpha_composite(bust, (x, y))
    return out


def main(folder):
    data = json.load(open(os.path.join(folder, 'animals.json')))
    entries = data['entries'][:data['icon_count']]
    sheet = Image.new('RGBA', (ICON * len(entries), ICON))
    for e, entry in enumerate(entries):
        if e == data['animal_count']:
            sheet.paste(people_icon(folder), (e * ICON, 0))
            continue
        size = max(z for z in entry['sizes'] if z <= ICON_FROM)
        sheet.paste(icon(os.path.join(folder, 'animals' if entry['cells'] else 'icons', f"{entry['name']}-base-{size}.png"), EAST), (e * ICON, 0))
    sheet.save(os.path.join(folder, 'animal-icons.png'), optimize=True)
    print(f'animal-icons.png: {len(entries)} icons of {ICON} px')


if __name__ == '__main__':
    main(sys.argv[1])
