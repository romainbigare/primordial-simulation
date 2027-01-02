"""python3 bake/tool_paint.py RAW_DIR OUT_DIR

Paint the boot.py, clods.py and god.py renders after packing. Keep the two
atlases' original placement and coverage, including the row of dust sprites.
"""
from pathlib import Path
import json
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter

from ground_paint import LIGHT, SHADE, SIDE, strokes

# Each row runs from a reflected shadow to a sun-facing edge.
DENIM = ['192644', '244262', '30597b', '407b93', '639ca9', 'a2c2bd']
LEATHER = ['332338', '603332', '904432', 'b76437', 'd59351', 'ffd181']
SOLE = ['251f32', '302940', '41394a', '695469', '877476', 'ddb786']
SOIL = ['392440', '663e43', '855441', 'ae724f', 'db9e62', 'ffdc88']
TURF = ['123839', '1c564c', '398051', '77ac42', 'b6cd52', 'f9e597']
WATER = ['18354d', '155572', '12838d', '39a7a4', '74cebf', 'f4fbd6']
SNOW = ['32446b', '5379a2', '89afcc', 'c2d6d7', 'f7eedc', 'fffbe3']
SAND = ['462f4b', '885358', 'bc7551', 'e19f58', 'f1c876', 'fff0af']


def pigment(palette, value):
    ramp = np.array([list(bytes.fromhex(c)) for c in palette], dtype=np.float32)
    i = np.clip(value * (len(ramp) - 1), 0, len(ramp) - 1)
    # Flat planes with a little pigment running through the centre of each.
    i = .72 * np.round(i) + .28 * i
    k = i.astype(int)
    return ramp[k] + (i - k)[..., None] * (ramp[np.minimum(k + 1, len(ramp) - 1)] - ramp[k])


def diffuse(image, boot):
    rgba = np.asarray(image)
    rgb = rgba[..., :3].astype(np.float32)
    red, green, blue = rgb.transpose(2, 0, 1)
    value = rgb.mean(axis=2)
    # The lip facing the same north-west sun as the ground catches a line of light.
    brush = 5 if boot else 1.35
    distance = gaussian_filter(distance_transform_edt(rgba[..., 3] > 128), brush)
    y, x = np.gradient(distance)
    edge = np.exp(-distance / (brush * 3)) * (.20 * x + .28 * y)
    light = .55 * gaussian_filter(value, brush) + .45 * value
    if boot:
        # Leather darkens sharply at the seams. Leave the laces and sole distinct.
        hide = pigment(LEATHER, .62 * np.log1p(light / 10) / 1.7 + edge)
        sole = pigment(SOLE, light / 109 + edge)
        cloth = pigment(DENIM, np.sqrt(light / 120) + edge)
        paint = np.where((red > blue + 1)[..., None], hide, sole)
        paint = np.where((blue > red + 11)[..., None], cloth, paint)
    else:
        earth = pigment(SOIL, light / 128 + edge)
        sod = pigment(TURF, light / 100 + edge)
        paint = np.where((green > red - 1)[..., None], sod, earth)
    # Straight alpha. Preserve the bakes' subpixel margins for smooth sampling.
    painted = Image.fromarray(np.clip(paint, 0, 255).astype('uint8'))
    painted.putalpha(image.getchannel('A'))
    return painted


def atlas(raw, out, name):
    table = json.loads((raw / f'{name}.json').read_text())
    source = Image.open(raw / f'{name}.webp').convert('RGBA')
    if list(source.size) != table['size']:
        raise ValueError(f'{name}.json and atlas disagree')
    if name == 'boot':
        boxes = [pose['box'] for pose in table['poses']]
    else:
        boxes = [(0, 0, source.width, table['dust']['y'])]
    for x, y, w, h in boxes:
        card = source.crop((x, y, x + w, y + h))
        source.paste(diffuse(card, name == 'boot'), (x, y))
    source.save(out / f'{name}.webp', lossless=True, exact=True, method=5)


def preview(image, name, seed):
    # Material boundaries follow the source scene, with isolated flecks mixed
    # into a broad stroke. Keep the bright cores of fires, meteors and lightning.
    rgb = np.asarray(image).astype(np.float32)
    r, g, b = gaussian_filter(rgb, (.95, .95, 0)).transpose(2, 0, 1)
    value = rgb.mean(axis=2)
    relief = gaussian_filter(value, 1.5)
    y, x = np.gradient(relief)
    key = np.clip((y + x) / 68, -.32, .32)
    light = (.85 * relief + .15 * value) / 218 + .10 + key
    foliage = (g > .85 * r) & (g > 1.12 * b)
    if name in ('climate-drought', 'heatwave', 'meteor', 'kind-dry-shrubs'):
        foliage = g > r
    if name in ('mountains', 'glacial'):
        foliage = g > r + 8
    ground = pigment(SAND if name in ('climate-drought', 'heatwave') else SOIL, light)
    scene = np.where(foliage[..., None], pigment(TURF, light), ground)
    # Flood water is silty and smooth. The marsh has deep green shadows,
    # while the steep north faces in the terrain tools receive skylight.
    sea = name in ('flood', 'tsunami', 'lake-brush', 'rivers')
    slope = name in ('mountains', 'smooth', 'lower', 'raise')
    cool = pigment(WATER if sea else SNOW, light * (.58 if slope else 1.0))
    if name == 'mountains':
        cool = np.where((b > 146)[..., None], pigment(SNOW, light), cool)
    if name == 'kind-swamp-trees':
        cool = pigment(TURF, light * .5)
    blue = b > .98 * r
    if name == 'storm':
        # The low cloud and funnel are nearly neutral, even over warm fields.
        blue = b > .93 * r
        cool = pigment(SNOW, np.clip((light - .18) * .9, 0, 1))
    if name == 'flood':
        smooth = gaussian_filter(np.abs(value - relief), 1.7)
        blue = (smooth < 2.2) & (r > g)
    scene = np.where(blue[..., None], cool, scene)
    # Fill the margins with reflected terrain so the ground painter's wrapping
    # brush cannot bring the opposite edge of the picture into view.
    left, top = (SIDE - image.width) // 2, (SIDE - image.height) // 2
    pad = np.pad(scene, ((top, top), (left, left), (0, 0)), mode='reflect')
    canvas = Image.fromarray(pad.astype('uint8'))
    strokes(canvas, pad, np.random.default_rng(seed), 3, 5)
    brush = np.asarray(canvas.crop((left, top, left + image.width, top + image.height)))
    tint = SHADE + np.clip(.5 + key, 0, 1)[..., None] * (LIGHT - SHADE)
    colour = (.54 * scene + .27 * brush + .19 * rgb) * tint
    hot = np.clip((rgb.max(axis=2) - 174) / 60, 0, 1)
    return Image.fromarray(np.clip(colour + hot[..., None] * (rgb - colour), 0, 255).astype('uint8'))


def bake(raw, out):
    (out / 'god').mkdir(exist_ok=True, parents=True)
    for name in ('boot', 'clods'):
        atlas(raw, out, name)
    scenes = json.loads(Path(__file__).with_name('god.json').read_text())['pictures']
    for path in sorted((raw / 'god').glob('*.jpg')):
        name = path.name.split('@')[0]
        painted = preview(Image.open(path), name, scenes[name].get('seed', 1))
        painted.save(out / 'god' / path.name, quality=93, subsampling=0, optimize=True)


if __name__ == '__main__':
    bake(*map(Path, sys.argv[1:]))
