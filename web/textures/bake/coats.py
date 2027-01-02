"""Summer gouache pigments for the map's packed bodies.

python3 coats.py RAW OUT
RAW holds the fresh bakes (animals.cjs, icons.py, people.py), OUT receives
animals/*.png and animal-icons.png. Keep RAW and OUT separate. Needs NumPy,
Pillow and SciPy. The table, pose count and alpha of every cell stay intact.
"""
import json
from pathlib import Path
import struct
import sys

import numpy as np
from PIL import Image, PngImagePlugin
from scipy.ndimage import uniform_filter

from people_shapes import CLOTH
from icons import CHUNK, ICON, EAST, ICON_FROM, byte_of, light_of, icon, people_icon

# Value steps of each pigment from the deepest shadow through the sunlit crest.
PIGMENTS = {
    'chestnut': '271d30 69313b b75238 de803d f7c083 fff3d9',
    'russet': '292034 793640 c05e38 db874a f7cc8c fff6d8',
    'honey': '282033 804037 d57238 f8ac50 ffdf94 fff7d7',
    'umber': '251c2c 513141 934728 c97c48 f2bc76 fff2c8',
    'slate': '191a2b 393249 63566a 9c8d90 e1c9ab fff7db',
    'pewter': '1c2130 353f51 686d80 9798a1 e1cfb9 f8efd7',
    'wool': '301e34 6a494c b88d70 e2bd85 ffedb5 fff9e3',
    'shell': '282132 4e434c 937449 b39853 eed781 fff9cc',
    'clay': '341f33 854349 c36e64 eea178 ffda99 fff9db',
    'reed': '282035 603841 97603a dc934a f2cd76 fff3d7',
    'skin': '2e1b32 563045 a8593f d68256 f8bb79 fde1af',
}
# Source values are sRGB bytes under the bake light. One fixed range per coat
# keeps an animal the same colour through all its headings, poses and speeds.
COATS = {
    'tortoise': ('shell', 203), 'monitor': ('shell', 197), 'lizard': ('shell', 213),
    'squirrel': ('chestnut', 169), 'mouse': ('umber', 175), 'rabbit': ('wool', 234),
    'wolf': ('pewter', 188), 'hyena': ('reed', 203), 'gazelle': ('chestnut', 182),
    'roe_deer': ('chestnut', 150), 'fallow_deer': ('honey', 166),
    'white_tail': ('russet', 157), 'red_deer': ('chestnut', 220),
    'sheep': ('wool', 158), 'ibex': ('russet', 218), 'boar': ('umber', 185),
    'cow': ('slate', 161), 'wildebeest': ('slate', 179), 'bison': ('umber', 198),
    'horse': ('chestnut', 154), 'grizzly': ('umber', 221), 'tiger': ('honey', 158),
    'goat': ('russet', 186), 'pig': ('clay', 167), 'donkey': ('slate', 180),
    'chicken': ('wool', 173), 'ostrich': ('pewter', 198), 'giraffe': ('honey', 170),
    'elephant': ('pewter', 182), 'red_fox': ('chestnut', 153),
}
# Indigo, jade and saffron thread, in display bytes per byte of the model's light.
THREAD = {'woman': (.81, .93, 1.69), 'man': (.72, 1.56, 1.4), 'child': (1.93, 1.48, .51)}
# Light stored by the GPU for each byte, after undoing the transfer curve.
LIGHT = light_of(np.arange(256, dtype='f'))
# Value of each pigment stop, as a share of the coat's range.
STOPS = np.array([0, .18, .38, .60, .82, 1], dtype='f')


def pigments(name):
    """A 256-step paint box. Cluster values into planes with a soft transition."""
    if name in ('human-wall', 'human-roof', 'human-pile', 'human-path'):
        key, end = 'reed', 223
    elif name.startswith('human-'):
        key, end = 'skin', 206
    else:
        key, end = COATS[name]
    swatches = np.array([list(bytes.fromhex(h)) for h in PIGMENTS[key].split()], dtype='f')
    value = np.minimum(1, np.arange(256, dtype='f') / end)
    i = np.minimum(len(STOPS) - 2, np.searchsorted(STOPS, value, side='right') - 1)
    t = (value - STOPS[i]) / (STOPS[i+1] - STOPS[i])
    plane = np.clip(1.75*t - .375, 0, 1)
    t = .4*t + .6*plane*plane*(3-2*plane)
    return swatches[i] + (swatches[i+1] - swatches[i]) * t[:, None]


def coat(name, palette, rgba, length):
    """Light an isolated model cell in its own coordinates before making its mips."""
    a = rgba[..., 3].astype('f') / 255
    rgb = byte_of(LIGHT[rgba[..., :3]] / np.maximum(a[..., None], 1/255)).astype('f')
    value = rgb @ np.array([.26, .65, .09], dtype='f')
    # Wide flat brushes follow the long axis of the hide. Fine hair resolves
    # into patches while strongly contrasting face marks and stripes stay sharp.
    span = max(1, round(length / 115))
    brush = (2 * span + 1, 4 * span + 1)
    weight = uniform_filter(a, brush, mode='constant')
    wash = uniform_filter(value*a, brush, mode='constant') / np.maximum(weight, .001)
    value += (wash-value) * np.clip(1.08 - np.abs(wash-value)/39, 0, .92)
    dyed = palette[np.clip(np.rint(value), 0, 255).astype('u1')]
    # Pale patches, horns and hooves keep a separate neutral pigment.
    r, g, b = np.moveaxis(rgb, -1, 0)
    if name.startswith('human-'):
        # Model vertices shade each colour equally in all channels. The
        # source cloth lies on one ray, within a byte of rounding error.
        kind = name.split('-')[1]
        if kind in CLOTH:
            ray = np.array(CLOTH[kind], dtype='f')
            projection = (rgb @ ray) / (ray @ ray)
            delta = np.max(np.abs(rgb - projection[..., None]*ray), axis=-1)
            cloth = np.clip(2.0 - delta, 0, 1)
            dyed += (value[..., None]*np.array(THREAD[kind], 'f') - dyed) * cloth[..., None]
    else:
        cream = np.clip((value-72)/62, 0, 1) * np.clip(1.36-(r-b)/32, 0, 1)
        fleck = np.minimum(255, value[..., None] * np.array([1.86, 1.73, 1.49], 'f'))
        dyed += (fleck-dyed) * cream[..., None]
    # Narrow antlers, horns and hooves form dark cutouts above and below
    # the trunk. The broader flanks keep their own pigment.
    if name in ('red_deer', 'ibex', 'goat', 'gazelle', 'roe_deer', 'fallow_deer', 'white_tail'):
        width = uniform_filter(a, 14*span+1, mode='constant')
        bone = np.clip((.62-width)*3, 0, 1) * np.clip((151-value)/48, 0, 1)
        horn = np.array([30, 19, 39], 'f') + value[..., None] * np.array([.74, .72, .62], 'f')
        dyed += (horn-dyed) * bone[..., None]
    if name == 'tiger':
        stripe = np.clip((42-r+b)/22, 0, 1) * np.clip((93-g)/32, 0, 1)
        dyed += (np.array([42, 28, 39], 'f')-dyed) * stripe[..., None]
    # The top rim sees sunlight, the underside is in blue skylight. A second,
    # wider silhouette rounds the lit planes over shoulders and flanks.
    height = uniform_filter(a, 6*span+1, mode='constant')
    key = np.clip(4*span*np.gradient(height, axis=0), -1, 1)
    rim = np.clip(2*span*np.gradient(weight, axis=0), -1, 1)
    dyed += (key + rim)[..., None] * np.array([10, 9, 5], 'f')
    return LIGHT[np.clip(np.rint(dyed), 0, 255).astype('u1')]


def cells(path):
    """The intact table chunk and boxes with signed frame offsets."""
    with path.open('rb') as f:
        f.seek(8)
        while True:
            n, kind = struct.unpack('>I4s', f.read(8))
            if kind == CHUNK:
                table = f.read(n)
                count = struct.unpack_from('<H', table, 2)[0]
                return table, [struct.unpack_from('<4H2h', table, 4+12*i) for i in range(count)]
            if kind == b'IEND':
                raise ValueError(f'{path} has no cell table')
            f.seek(n+4, 1)


def shrink(colour, alpha, k, dx, dy, target):
    """Area-average premultiplied light onto the smaller box's own frame grid."""
    h, w = target.shape
    x, y = max(0, -dx), max(0, -dy)
    copy_w, copy_h = min(w*k - x, colour.shape[1] - max(dx, 0)), min(h*k - y, colour.shape[0] - max(dy, 0))
    top = np.s_[max(dy, 0):max(dy, 0)+copy_h, max(dx, 0):max(dx, 0)+copy_w]
    pix = np.zeros((h*k, w*k, 4), dtype='f')
    part = pix[y:y+copy_h, x:x+copy_w]
    part[..., 3] = alpha[top]
    part[..., :3] = colour[top] * part[..., 3:]
    small = pix.reshape(h, k, w, k, 4).sum(axis=(1, 3))
    # Lanczos coverage of small limbs can extend a pixel past a box mean.
    # Give those fringe pixels their neighbours' pigment, never black.
    empty = (small[..., 3] == 0) & (target > 0)
    if np.any(empty):
        near = uniform_filter(small, (3, 3, 1), mode='constant')
        small[empty] = near[empty]
    return small[..., :3] / np.maximum(small[..., 3:], 1)


def bake(raw, out, name, pack, sizes):
    """Shade the largest frame of each heading once. Use the resulting light
    at all resolutions, preserving exact silhouettes and the packed layouts."""
    palette = pigments(name)
    for size in sorted(sizes, reverse=True):
        file = f'{name}-{pack}-{size}.png'
        table, boxes = cells(raw/file)
        pixels = np.array(Image.open(raw/file).convert('RGBA'))
        if size == max(sizes):
            sources = []
        for i, (x, y, w, h, left, north) in enumerate(boxes):
            region = pixels[y:y+h, x:x+w]
            a = region[..., 3]
            k = max(sizes) // size
            if k == 1:
                light = coat(name, palette, region, size)
                sources.append((light, a.copy(), left, north))
            else:
                full, solid, x0, y0 = sources[i]
                light = shrink(full, solid, k, left*k - x0, north*k - y0, a)
            region[..., :3] = byte_of(light * (a[..., None].astype('f') / 255))
        info = PngImagePlugin.PngInfo()
        info.add(CHUNK, table)
        Image.fromarray(pixels).save(out/file, pnginfo=info, compress_level=6)


def badges(raw, out, data):
    """Use the same cells on the map and in the panel, including the people.
    The mouse and lizard live only on the icon sheet and use straight alpha."""
    sheet = Image.open(raw/'animal-icons.png').convert('RGBA')
    for i, entry in enumerate(data['entries'][:data['icon_count']]):
        name = entry['name']
        if i == data['animal_count']:
            badge = people_icon(out)
        elif entry['cells']:
            size = max(z for z in entry['sizes'] if z <= ICON_FROM)
            badge = icon(out/'animals'/f'{name}-base-{size}.png', EAST)
        else:
            rgba = np.array(sheet.crop((i*ICON, 0, (i+1)*ICON, ICON)))
            rgba[..., :3] = byte_of(LIGHT[rgba[..., :3]] * (rgba[..., 3:].astype('f')/255))
            rgba[..., :3] = byte_of(coat(name, pigments(name), rgba, ICON))
            badge = Image.fromarray(rgba)
        sheet.paste(badge, (i*ICON, 0))
    sheet.save(out/'animal-icons.png', optimize=True)


def main(raw, out):
    if raw.resolve() == out.resolve():
        raise ValueError('Bake into a separate folder')
    data = json.loads((raw/'animals.json').read_text())
    (out/'animals').mkdir(exist_ok=True, parents=True)
    for entry in data['entries']:
        for pack in entry['packs']:
            bake(raw/'animals', out/'animals', entry['name'], pack, entry['sizes'])
        print(entry['name'], flush=True)
    badges(raw, out, data)


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
