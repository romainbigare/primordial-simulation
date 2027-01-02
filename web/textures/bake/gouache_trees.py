"""Bake the tree and snag cards after sprites.cjs and split.py, before sizes.py.

Run on the fresh renderer output. The model supplies the stem, branch tips, foliage
distribution and light. Sprays of leaves are drawn at the scale of each crown.
"""
import json
from math import cos, sin
from pathlib import Path
from random import Random
import re
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# Folded leaves, from backlit to direct sun.
LEAF = ['#16434a', '#155958', '#167968', '#238c67', '#549f4b', '#8fbc49', '#c7d858']

# Broadleaf shoot radius as a fraction of the shorter side of its crown.
SHOOT_RADIUS = 1 / 20
# Shoots per square radius of foliage. Keep some on isolated branch tips.
SHOOT_DENSITY = 1.32
EDGE_WEIGHT = 0.48
SIDE = 512
FOOT = 2  # Bottom margin of a sprite.html card.
# Linear luminance weights and the leaf boundary in the material shader.
LUMA = [0.299, 0.587, 0.114]
GREEN = (0.345, 0.39)
# Direction of the bark line used by season-mix.ts. Only its lightness varies.
BARK = [0.060, 0.051, 0.046]
PALMS = {'PALM', 'PALM_YOUNG', 'COCO'}
NEEDLES = {'CONIFER', 'SPRUCE_YOUNG', 'PINE', 'PINE_YOUNG', 'CYPRESS'}
LANCES = {'FERN', 'CORDYLINE', 'CYCAD', 'BAMBOO', 'QUIVER'}


def linear(rgb):
    return np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def encoded(rgb):
    rgb = np.clip(rgb, 0, 1)
    return np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)


def material(image):
    rgba = np.asarray(image, dtype=np.float32) / 255
    rgb = linear(rgba[:, :, :3])
    green = rgb[:, :, 1] / np.maximum(rgb.sum(axis=2), 1e-4)
    x = np.clip((green - GREEN[0]) / (GREEN[1] - GREEN[0]), 0, 1)
    return rgba[:, :, 3], rgb @ LUMA, x * x * (3 - 2 * x)


def block_in(image, snag):
    """Block in the trunk's facets and the shadowed lower leaves, leaving the foot intact."""
    alpha, light, green = material(image)
    # Average the light over a patch wider than a twig, weighted by the cover at its edges.
    def patch(field):
        small = Image.fromarray(field.astype('f')).resize((image.width // 5, image.height // 7), Image.Resampling.BOX)
        return np.asarray(small.resize(image.size, Image.Resampling.BILINEAR))
    tone = 0.36 * light + 0.64 * patch(light * alpha) / np.maximum(patch(alpha), 1e-5)
    value = np.clip(np.sqrt(tone / np.maximum(np.mean(tone[alpha > 0.5]), 1e-4)), 0.44, 1.76)
    level = np.round(value * 5) / 5
    wood = np.array([0.058, 0.048, 0.060] if snag else BARK) * level[:, :, None] ** 2
    if not snag:
        # Give the branch tips a continuous underpainting behind the individual sprays.
        leaves = np.array([0.008, 0.086, 0.071]) * level[:, :, None] ** 2
        wood += (leaves - wood) * green[:, :, None]
    out = np.round(encoded(wood) * 255).astype('uint8')
    out[alpha == 0] = 0
    card = Image.fromarray(out)
    card.putalpha(image.getchannel('A'))
    return card, alpha * green, value


def spray(draw, rng, x, y, radius, light, family):
    """Paint one shoot in folded strokes with broken highlights."""
    def ink(tone):
        return LEAF[min(len(LEAF) - 1, max(0, round(light + tone)))]
    squash = rng.uniform(0.63, 1.06)
    if family in NEEDLES:
        squash *= 0.65
    if family in LANCES:
        squash *= 0.29
    turn = rng.uniform(-0.54, 0.54) * (3 if family in LANCES else 1)
    u, v = cos(turn), sin(turn)
    def point(a, b):
        return x + radius * (u * a - v * b * squash), y + radius * (v * a + u * b * squash)
    # The two sides of a tuft of needles turn under a common stem.
    if family in NEEDLES:
        draw.polygon([point(-1, 0), point(0, -1.2), point(1, 0), point(0, 1.2)], ink(-0.8))
        for j in (-1, 1):
            for k in range(4):
                a = 0.25 * k
                draw.polygon([point(j * a, -0.82 + a), point(j * (a + 0.46), a + 0.23),
                              point(j * (a - 0.06), 0.68)], ink(1.75 - a * 2 - 0.55 * j))
        return
    if family in LANCES:
        for side in (-1, 1):
            draw.polygon([point(-1.28, 0), point(0.24, side), point(1.28, 0)], ink(-side))
        return
    # Small compound shoots follow an angled twig. Leave daylight between
    # the tips. A dark lower plane, a lit fold and broken flecks give each
    # blade the same three-value paint as the conifers.
    twig = rng.uniform(-2.9, 2.9)
    u, v = cos(twig), sin(twig)
    squash = rng.uniform(0.78, 1.08)
    draw.line([point(-0.72, 0.0), point(0.05, -0.1), point(0.85, 0.0)],
              ink(-1.8), width=max(1, round(radius * 0.064)))
    for j in range(7):
        side = 1 if j % 2 == 0 else -1
        stem = -0.66 + 0.21 * j
        angle = side * rng.uniform(0.56, 1.65) if j < 6 else rng.uniform(-0.4, 0.4)
        long = rng.uniform(0.48, 0.88)
        wide = long * rng.uniform(0.20, 0.36)
        a, b = cos(angle), sin(angle)
        def blade(t, q):
            return point(stem + t * long * a - q * wide * b, -0.06 + t * long * b + q * wide * a)
        tone = rng.uniform(-1.05, 0.94) + 0.58 * j / 6 - 0.6 * sin(twig + angle)
        root, tip = blade(0, 0), blade(1, -0.15)
        draw.polygon([root, blade(0.28, -0.80), blade(0.66, -0.9), tip,
                      blade(0.55, 0.88), blade(0.23, 0.77)], ink(tone - 0.93))
        lit = -1 if cos(twig + angle) > 0 else 1
        draw.polygon([root, blade(0.32, lit * 0.89), blade(0.61, lit * 0.8),
                      tip, blade(0.5, -0.07)], ink(tone + 0.85))
        if rng.random() < 0.36:
            draw.polygon([blade(0.51, lit * 0.73), blade(0.83, lit * 0.39),
                          tip, blade(0.65, lit * 0.2)], ink(tone + 2.12))


def tree(image, family, wet, rng):
    base, foliage, light = block_in(image, False)
    # Fleshy stems keep their own colour. No leaf spray should sprout from their sides.
    if family == 'SUCCULENT':
        return base
    w, h = image.size
    # The flared roots of wading cypresses reflect green light from the canopy.
    # Leave them exposed, even when they pass the leaf colour test.
    if family == 'CYPRESS':
        foliage[round(h * 0.68):] = 0
    if family in NEEDLES | LANCES:
        radius = max(4, min(w, h) / (26 if family in LANCES else 16))
        coverage = 1.6
    else:
        # Look one shoot out from each tip. Dense lit boughs carry more leaves.
        # A thin twig beside a gap stays visible through the painted crown.
        radius = max(4, min(w, h) * SHOOT_RADIUS)
        cover = Image.fromarray(np.uint8(foliage * 255)).filter(ImageFilter.BoxBlur(radius))
        support = np.asarray(cover) / 255
        foliage *= EDGE_WEIGHT + (1 - EDGE_WEIGHT) * support * light.clip(0.55, 1.2)
        coverage = SHOOT_DENSITY
    samples = max(1, round(foliage.sum() * coverage / radius ** 2))
    # Draw from the foliage mask. The darkest, innermost groups go down first.
    ranks = np.cumsum(foliage, dtype=np.float64)
    picks = [rng.random() * ranks[-1] for _ in range(samples)]
    active = [divmod(int(i), w) for i in np.searchsorted(ranks, picks)]
    active.sort(key=lambda pos: light[pos] + rng.uniform(-0.65, 0.65))
    paths = Image.new('RGBA', (2 * w, 2 * h))
    draw = ImageDraw.Draw(paths)
    for y, x in active:
        # Roll off the size at the edges so a shoot never ends at the edge of its card.
        limit = min(x, y, w - x, h - y) * 0.70
        r = min(radius * rng.uniform(0.51, 1.32), limit)
        if r > 1:
            spray(draw, rng, 2 * x, 2 * y, 2 * r, 3.7 * light[y, x] - 1.32, family)
    base.alpha_composite(paths.resize(image.size, Image.Resampling.LANCZOS))
    if wet:
        # The water surface intersects each stem at its baked height.
        base.putalpha(image.getchannel('A'))
    return base


def rows(table, name):
    return re.search(r'const ' + name + r'_TABLE: .*?\(([^)]*)\)', table).group(1).split(', ')


def painted_table(table, fill, leaf):
    # A crown's projected area sets its number of stems. Changing the paint
    # inside that silhouette only changes the opacity of an individual stem.
    table = table.replace(', '.join(rows(table, 'MODEL_LEAF')), ', '.join(leaf))
    count = len(rows(table, 'BARE'))
    name = f'array<f32, {count}>'
    values = ', '.join(fill[:count])
    anchor = 'fn model_fill(s: i32) -> f32 { return MODEL_FILL_TABLE[s]; }'
    return table.replace(anchor, anchor + f"""
// Ink coverage of each tree card. MODEL_FILL_TABLE holds the projected model area.
const TREE_INK: {name} = {name}({values});
fn ink_fill(s: i32) -> f32 {{
  if (s < TREES) {{ return TREE_INK[s]; }}
  return model_fill(s);
}}""")


def folded_palm(cards, index, size):
    # Each view keeps the root in the horizontal centre. The upright axis
    # is already projected by the orthographic camera.
    card = Image.open(cards / f'{index}.png').convert('RGBA')
    _, top, _, bottom = card.getbbox()
    return card.crop((0, top, card.width, bottom)).resize(size, Image.Resampling.LANCZOS)


def paint_trees(src, dst, files, cards):
    table = (src / 'sprites.wgsl').read_text()
    width, height, fill, leaf, bare = [rows(table, key) for key in ['MODEL_W', 'MODEL_H', 'MODEL_FILL', 'MODEL_LEAF', 'BARE']]
    sets = {int(i): name for name, i in re.findall(r'const (\w+)_FROM = (\d+);', table)}
    specs = json.loads(Path(__file__).with_name('sprites.json').read_text())['trees']['sprites']
    wet = [entry.get('height', False) for entry in specs for _ in entry.get('turns', [0]) for _ in entry.get('parts', [0])]
    number, family = 0, sets[0]
    palm = 0
    for name in files:
        image = Image.open(src / name).convert('RGBA')
        atlas = Image.new('RGBA', image.size)
        for first in range(0, image.height, SIDE):
            family = sets.get(number, family)
            half = SIDE * float(width[number]) / 2
            bottom = first + SIDE - FOOT
            box = (round(SIDE / 2 - half), round(bottom - SIDE * float(height[number])), round(SIDE / 2 + half), bottom)
            if family in PALMS:
                card = folded_palm(cards, palm, (box[2]-box[0], box[3]-box[1]))
                palm += 1
            else:
                card = tree(image.crop(box), family, wet[number], Random(number))
            alpha, light, green = material(card)
            fill[number] = f'{alpha.mean():.3f}'
            weight = alpha * green
            leaf[number] = f'{(light * weight).sum() / weight.sum():.4f}'
            twin = int(bare[number])
            if twin >= 0:
                leaf[twin] = leaf[number]
            atlas.paste(card, box)
            number += 1
        atlas.save(dst / name)
    assert number == len(wet) == len(bare)
    table = painted_table(table, fill, leaf)
    table = table.replace('sprites.cjs from sprites.json', 'sprites.cjs and gouache_trees.py from sprites.json')
    (dst / 'sprites.wgsl').write_text(table)


def main(src, dst, cards):
    dst.mkdir(exist_ok=True, parents=True)
    groups = json.loads((src / 'strips.json').read_text())
    paint_trees(src, dst, groups['trees'], cards)
    for name in groups['snags']:
        image = Image.open(src / name).convert('RGBA')
        block_in(image, True)[0].save(dst / name)


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
