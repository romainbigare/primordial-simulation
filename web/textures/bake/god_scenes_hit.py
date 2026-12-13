"""The god pictures of Stomp and Flick (god.py): a giant boot's print seen close, and a giant fingertip's scrape with a
deer thrown over it."""
import numpy as np
from PIL import Image

import god_fx as F
import god_render as R
from god_world import blur, fbm, smooth, to_linear, to_srgb

# Dried blood seen in daylight: near black at its core, a dark brown-red at its thin edge (linear colour).
BLOOD_CORE = np.array([0.004, 0.0004, 0.0003], np.float32)
BLOOD_EDGE = np.array([0.022, 0.002, 0.0015], np.float32)
# A body pressed into the ground: its sprite is squashed to this share of its height, and darkened by the soil.
PRESSED = 0.7
PRESSED_TINT = (0.2, 0.09, 0.08)
# A thrown deer: tumbled this many degrees from upright (head trailing), drawn this many times its true size.
THROWN_TURN = 125
THROWN_SCALE = 1.3
# The scale a body is drawn at over its true size, so that it reads beside a print twenty metres long or a scrape.
BODY = 2.0
MUD = np.array([0.05, 0.035, 0.025], np.float32)
# Soil clods: how many looks they have, and their colour (linear) when moist.
CLOD_LOOKS = 8
CLOD_COLOUR = np.array([0.12, 0.082, 0.058], np.float32)
# A clod's picture is this many pixels a side.
CLOD_PIXELS = 48


def bl(g, a, metres):
    """`a` blurred over `metres` of ground."""
    return blur(a, max(metres / g.cell, 0.5))


def close_meadow(kit, g, relief=0.4):
    """The meadow seen close: slow swells a few metres high at most, its colour varied by a slow noise, the grass
    texture's fine light over it."""
    g.height[:] = kit.noise(g, 24, 3) * relief + kit.noise(g, 5, 3) * relief * 0.25
    kit.paint(g, 'meadow', mix_turn=0.9)
    kit.detail(g, 'grass', 0.8)
    g.albedo[:] *= (1 + 0.25 * kit.noise(g, 12, 3))[..., None]


def local(g, cx, cy, deg):
    """Coordinates (u along the heading `deg` (0 = north, clockwise), v across it) of the ground's texels about (cx, cy)."""
    a = np.radians(deg)
    dx, dy = g.X - cx, g.Y - cy
    return dx * np.sin(a) + dy * np.cos(a), dx * np.cos(a) - dy * np.sin(a)


def line_field(g, pts):
    """The distance of each texel to the polyline `pts`, and the length along it of the nearest point (metres)."""
    pts = np.array(pts, np.float32)
    d = np.full(g.height.shape, 1e9, np.float32)
    along = np.zeros_like(d)
    cum = 0.0
    for a, b in zip(pts[:-1], pts[1:]):
        ab = b - a
        L = float(np.hypot(*ab))
        s = np.clip(((g.X - a[0]) * ab[0] + (g.Y - a[1]) * ab[1]) / L ** 2, 0, 1)
        dist = np.hypot(g.X - (a[0] + s * ab[0]), g.Y - (a[1] + s * ab[1]))
        closer = dist < d
        along = np.where(closer, cum + s * L, along)
        d = np.minimum(d, dist)
        cum += L
    return d, along, cum


# ------------------------------------------------------------------ soil

def clod_sprite(k):
    """Soil clod `k`: a rounded lump, its light from the upper left as the picture's, with a pale dry crust on its top
    (rgba, linear)."""
    rng = np.random.default_rng(100 + k)
    n = CLOD_PIXELS
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    ang = np.arctan2(yy - n * 0.55, xx - n / 2)
    wob = 1 + 0.14 * np.sin(ang * 3 + rng.uniform(0, 6)) + 0.08 * np.sin(ang * 5 + rng.uniform(0, 6))
    d = np.hypot(xx - n / 2, (yy - n * 0.55) * 1.1) / (n * 0.4 * wob)
    cover = smooth(1.0, 0.9, d)
    dome = np.sqrt(np.clip(1 - np.minimum(d, 1) ** 2, 0, 1))
    hf = dome * 14 + fbm((n, n), 6, rng, 3, 0.6) * 2.0
    gy, gx = np.gradient(hf)
    lit = np.clip(0.55 + (-gx * 0.9 - gy * 0.9) * 0.55, 0.12, 1.3)
    grain = 0.75 + 0.5 * fbm((n, n), 3, rng, 2, 0.6)
    col = CLOD_COLOUR * (0.35 + 1.25 * lit[..., None]) * grain[..., None]
    if k % 4 == 3:   # a piece of turf: grass on its top
        green = np.array([0.06, 0.10, 0.028], np.float32) * (0.4 + 1.3 * lit[..., None]) * grain[..., None]
        top = (smooth(0.3, 0.55, dome) * smooth(0.45, 0.2, d))[..., None]
        col = col * (1 - top) + green * top
    return np.concatenate([col, cover[..., None]], 2).astype(np.float32)


_clods = {}


def clod(x, y, size, z=None, rng=None):
    """A soil clod as a sprite item, standing at (x, y) (in the air at height `z` where given); a lump, so its shadow is small."""
    k = int(rng.integers(0, CLOD_LOOKS))
    if k not in _clods:
        _clods[k] = clod_sprite(k)
    it = {'x': float(x), 'y': float(y), 'img': _clods[k], 'size': float(size), 'flip': bool(rng.random() < 0.5),
          'lump': True}
    if z is not None:
        it['z'] = float(z)
    return it


def lay_soil(kit, g, mask, wet=0.6, turn=0.0):
    """Fresh soil where `mask` (0..1) says: the dirt texture, darkened by `wet` as moist earth, mixed with the game's
    earth, over the meadow."""
    kit.paint(g, 'earth', mask, turn=turn, mix_turn=0.8, tint=(wet, wet, wet))
    kit.paint(g, 'soil', mask * 0.55, turn=turn + 0.4, mix_turn=0.8, tint=(wet * 0.62, wet * 0.58, wet * 0.55))


def clodded(kit, g, mask, metres, relief):
    """Rough ground where `mask` says: lumps `metres` across, `relief` metres high."""
    g.height[:] += relief * mask * (kit.noise(g, metres * 4, 2) * 0.5 + kit.noise(g, metres, 3))


# ------------------------------------------------------------------ the boot's print

def sole_mask(u, v, length, width, inset=0.0):
    """A boot's sole outline (1 inside): round heel, narrow arch, wide ball, round toe. u from heel (-L/2) to toe."""
    t = u / length + 0.5
    half = width / 2 * (0.80 + 0.20 * smooth(0.12, 0.72, t) - 0.07 * np.exp(-((t - 0.40) / 0.09) ** 2)) - inset
    e = np.clip((t - 0.80) / 0.20, 0, 1)
    h = np.clip((0.14 - t) / 0.14, 0, 1)
    ends = np.sqrt(np.clip(1 - np.maximum(e, h) ** 2, 0, 1))
    return smooth(0.0, 0.35, half * ends - np.abs(v)) * ((t > 0) & (t < 1))


def lugs(u, v, length, pitch, bar):
    """A hiking sole's lugs (1 on a lug): chevrons across heel and forefoot, `bar` of each `pitch` metres wide, none
    in the arch; the chevrons' points face the toe."""
    t = u / length + 0.5
    ph = ((u - np.abs(v) * 0.85) / pitch) % 1.0
    chevron = smooth(bar / 2 + 0.1, bar / 2 - 0.1, np.abs(ph - 0.5))
    zones = smooth(0.06, 0.1, t) * smooth(0.37, 0.33, t) + smooth(0.45, 0.49, t) * smooth(0.96, 0.92, t)
    return chevron * zones


def rim_of(g, m):
    """The soil heaved up about a print (0..1): a band outside the sole's edge, about 1.5 m wide."""
    return np.clip(bl(g, m, 1.0) * (1 - m) * 2.0, 0, 1)


def boot_print(kit, g, cx, cy, deg, rng, length=24.0, width=9.0, depth=0.7):
    """A boot's print pressed into the ground: the sole sunk (deeper under the heel and the ball), the lugs deeper still,
    the soil heaved up in a ragged rim, the turf torn at its edge and the ground about it pressed dark. Returns the
    sole's cover and the lugs' (0..1)."""
    u, v = local(g, cx, cy, deg)
    edge = 0.25 * kit.noise(g, 3.0, 3)
    m = sole_mask(u, v, length, width)
    t = u / length + 0.5
    weight = 0.55 + 0.45 * np.exp(-((t - 0.18) / 0.16) ** 2) + 0.4 * np.exp(-((t - 0.72) / 0.18) ** 2)
    weight = weight * (1 - 0.6 * np.exp(-((t - 0.42) / 0.07) ** 2))
    lug = lugs(u, v, length, 1.3, 0.5) * bl(g, m, 0.5)
    ragged = np.clip(bl(g, m, 0.5) + edge, 0, 1)
    g.height[:] -= depth * weight * bl(g, ragged, 0.5) + 0.35 * lug * weight
    # the heaved rim and the soil sheared out beyond it
    ring = rim_of(g, m)
    lump = 0.6 + 0.8 * kit.noise(g, 2.2, 3)
    g.height[:] += 0.8 * ring * np.clip(lump, 0, 1.6)
    # colour: pressed grass about the print, the torn turf, the dark moist soil in it
    near = np.clip(bl(g, m, 5.0) * 1.6, 0, 1)
    g.albedo[:] *= (1 - 0.35 * near)[..., None] * np.array([1.0, 0.92, 0.8], np.float32)
    torn = np.clip(bl(g, ragged, 0.9) * 1.3 + ring * 1.6 * np.clip(0.4 + kit.noise(g, 1.5, 3), 0, 1), 0, 1)
    lay_soil(kit, g, torn, 0.75, 0.6)
    floor = np.clip(bl(g, ragged, 0.5) * 1.5, 0, 1)
    lay_soil(kit, g, floor, 0.95, 1.1)
    g.albedo[:] *= (1 - 0.25 * lug * ragged)[..., None]
    clodded(kit, g, np.clip(floor + ring, 0, 1), 0.5, 0.10)
    return m, lug


def flat_animal(kit, g, name, heading, x, y, rng, grooves, drag=None):
    """A body pressed into the ground at (x, y): the sprite squashed and darkened, sunk, the soil about it crumbled;
    returns the item and the blood's cover: a small pool, blood squeezed out of it sideways into the lug grooves
    (`grooves`, 0..1), and a short smear down `drag` (dx, dy) where given."""
    pic, h = kit.animals.sprite(name, 'dead', heading)
    n = max(2, int(pic.shape[0] * PRESSED))
    img = np.stack([np.asarray(Image.fromarray(np.ascontiguousarray(pic[..., c]), 'F').resize((pic.shape[1], n), Image.LANCZOS))
                    for c in range(4)], 2)
    img[..., :3] = img[..., :3] * np.array(PRESSED_TINT, np.float32) + MUD * 0.3
    item = {'x': float(x), 'y': float(y), 'img': img, 'size': float(h * PRESSED * BODY), 'no_shadow': True, 'sink': 0.15}
    r = np.hypot(g.X - x, (g.Y - y) * 1.3)
    wide = np.hypot(g.X - x, (g.Y - y) * 1.3)
    pool = smooth(1.0, 0.4, r / (1.3 * BODY) + 0.5 * kit.noise(g, 1.4, 3))
    reach = smooth(1.0, 0.3, wide / (3.4 * BODY) + 0.45 * kit.noise(g, 2.5, 3))
    pool = np.maximum(pool, reach * bl(g, grooves, 0.12) * 1.3)
    if drag is not None:
        d, along, cum = line_field(g, [(x, y), (x + drag[0], y + drag[1])])
        pool = np.maximum(pool, smooth(0.34, 0.1, d + 0.12 * kit.noise(g, 1.0, 2)) * smooth(0.0, 0.6, 1 - along / cum))
    bed = smooth(1.0, 0.4, r / (1.9 * BODY))
    g.height[:] += (bl(g, g.height, 1.4) - g.height) * bed
    return item, np.clip(bl(g, pool, 0.12), 0, 1)


def lay_blood(g, cover):
    """Dark blood over the ground's colour: near black where thick, a dark red at its thin edge."""
    thick = smooth(0.15, 0.55, cover)[..., None]
    colour = BLOOD_EDGE * (1 - thick) + BLOOD_CORE * thick
    a = np.clip(cover * 3.2, 0, 0.97)[..., None]
    g.albedo[:] = g.albedo * (1 - a) + colour * a


def meadow_clutter(kit, g, keep_clear, tufts=9000, stones=70):
    """Grass tufts and stones standing on the meadow, none where the field `keep_clear` (0..1) is."""
    ok = smooth(0.7, 0.2, keep_clear)
    grass = kit.scatter(g, tufts, ok * smooth(-0.2, 0.3, kit.noise(g, 9, 3)), 'tuft', (0.25, 0.45),
                        tint=((1.5, 1.7, 1.2), (2.0, 2.1, 1.5)))
    stone = kit.scatter(g, stones, ok, 'cobble', (0.15, 0.4), tint=((0.5, 0.48, 0.44), (0.8, 0.76, 0.7)))
    return grass + stone


def trees(kit, spots):
    """The page's round trees standing at `spots` (x, y, height in metres)."""
    ids = kit.sprites.ids('round')
    return [{'x': x, 'y': y, 'id': int(ids[(i * 5 + 2) % len(ids)]), 'size': h, 'flip': i % 2 == 1}
            for i, (x, y, h) in enumerate(spots)]


def thrown_clods(kit, g, mask, n, rng, size=(0.2, 0.7)):
    """Clods lying about where field `mask` (0..1) allows: items on the ground."""
    out = []
    area = g.nx * g.ny * g.cell ** 2
    count = rng.poisson(n * area / 1e4)
    px = g.x0 + rng.random(count) * g.nx * g.cell
    py = g.y0 + rng.random(count) * g.ny * g.cell
    keep = rng.random(count) < g.at(mask, px, py)
    for x, y in zip(px[keep], py[keep]):
        out.append(clod(x, y, rng.uniform(*size) * (0.4 + rng.random()), rng=rng))
    return out


def dust(kit, v, buf, x, y, n, rad, z0, spread, a):
    """Soil dust: `n` puffs of radius about `rad` metres about (x, y), `z0` metres up."""
    puffs = []
    for _ in range(n):
        ang = kit.rng.uniform(0, 2 * np.pi)
        d = spread * kit.rng.random() ** 0.7
        puffs.append({'x': x + np.cos(ang) * d, 'y': y + np.sin(ang) * d, 'z': z0 + kit.rng.random() * rad * 0.5,
                      'r': rad * (0.5 + kit.rng.random() * 0.8), 'a': a * (0.6 + 0.8 * kit.rng.random()),
                      'col': (0.30, 0.24, 0.18)})
    F.smoke(v, buf, puffs, kit.rng)


# ------------------------------------------------------------------ the scenes

def stomp(kit):
    """A boot's print seen close: the tread sunk in the meadow, its rim of torn turf and heaved soil, a flattened deer
    and a wolf in dark blood on its floor."""
    rng = kit.rng
    v = kit.view(pitch=50, fov=34, dist=40, ty=6)
    g = R.Ground(v.ground_box(margin=0.1), 3328)
    close_meadow(kit, g)
    cx, cy, deg = 2.0, 7.0, 18
    m, lug = boot_print(kit, g, cx, cy, deg, rng)
    items, cover = [], np.zeros_like(g.height)
    a = np.radians(deg)
    for name, head, u, w, drag in (('red_deer', 3, 5.0, -0.6, (1.2, -1.4)), ('wolf', 1, -6.5, 1.4, (-0.6, -1.2))):
        x, y = cx + u * np.sin(a) + w * np.cos(a), cy + u * np.cos(a) - w * np.sin(a)
        it, c = flat_animal(kit, g, name, head, x, y, rng, lug, drag)
        items.append(it)
        cover = np.maximum(cover, c)
    lay_blood(g, cover)
    items += thrown_clods(kit, g, np.clip(rim_of(g, m) * 2 + bl(g, m, 5) * 0.5, 0, 1), 900, rng, (0.35, 1.0))
    items += meadow_clutter(kit, g, np.clip(bl(g, m, 3.0) * 3, 0, 1))
    items += trees(kit, [(16.0, 13.0, 11.0), (21.5, 15.5, 9.0)])
    buf = kit.shoot(v, g, items, haze_far=0.15)
    return R.finish(buf, {'saturation': 1.05})


def flick(kit):
    """A scrape torn across the meadow: a gouge with soil banks and heaped spoil at its end, a deer thrown over it, clods
    flying."""
    rng = kit.rng
    v = kit.view(pitch=50, fov=34, dist=22, ty=2)
    g = R.Ground(v.ground_box(margin=0.1), 3328)
    close_meadow(kit, g)
    path = [(-10.5, -4.8), (-5, -2.8), (0, -0.8), (5, 1.6), (10.5, 4.4)]
    d, along, cum = line_field(g, path)
    d = d + 0.5 * kit.noise(g, 2.5, 3)
    half = 1.5
    onset = smooth(0.0, 0.25, along / cum)
    pull = onset * smooth(1.02, 0.8, along / cum)
    trough = smooth(half, half * 0.4, d)
    bank = np.exp(-((d - half * 1.25) / (half * 0.5)) ** 2) * (0.6 + 0.7 * kit.noise(g, 2.0, 3)) * onset
    spoil = np.exp(-((along - cum * 1.02) / 1.8) ** 2) * smooth(half * 1.8, 0.3, d)
    g.height[:] += -0.55 * trough * pull + 0.55 * bank + 0.7 * spoil
    torn = np.clip(trough * 1.1 + bank * 1.0 + spoil, 0, 1) * onset
    near = np.clip(bl(g, torn, 3.0) * 1.5, 0, 1)
    g.albedo[:] *= (1 - 0.3 * near)[..., None] * np.array([1.0, 0.92, 0.84], np.float32)
    lay_soil(kit, g, np.clip(torn * 1.1, 0, 1), 1.0, 0.4)
    lay_soil(kit, g, np.clip(trough * 1.3, 0, 1) * pull, 1.0, 1.0)
    clodded(kit, g, np.clip(torn + spoil, 0, 1), 0.4, 0.1)
    items = []
    # clods flung off the scrape along its heading: higher the farther they flew
    ends = np.array(path, np.float32)
    seg = np.r_[0, np.cumsum(np.hypot(*np.diff(ends, axis=0).T))]
    ang = np.arctan2(path[-1][0] - path[0][0], path[-1][1] - path[0][1])
    for _ in range(60):
        s = rng.uniform(0.35, 1.0) * cum
        px, py = np.interp(s, seg, ends[:, 0]), np.interp(s, seg, ends[:, 1])
        fly = rng.uniform(0.5, 8.0)
        x = px + np.sin(ang) * fly + rng.normal(0, 0.9)
        y = py + np.cos(ang) * fly + rng.normal(0, 0.9)
        z = 0.4 + 2.2 * np.sin(np.pi * min(fly / 9.0, 1.0)) * rng.uniform(0.5, 1.3)
        items.append(clod(x, y, rng.uniform(0.15, 0.6), z=z, rng=rng))
    items += thrown_clods(kit, g, np.clip(bl(g, torn, 3.0) * 2.5, 0, 1), 40, rng, (0.2, 0.7))
    img, size = kit.animals.sprite('red_deer', 'run', 2, 2)
    turned = tilted(img, THROWN_TURN)
    items.append({'x': -5.0, 'y': 3.6, 'img': turned, 'size': size * THROWN_SCALE * turned.shape[0] / img.shape[0], 'z': 2.2})
    items += meadow_clutter(kit, g, np.clip(bl(g, torn, 2.0) * 3, 0, 1), 11000, 40)
    items += trees(kit, [(-10.0, 8.2, 9.0)])
    buf = kit.shoot(v, g, items, haze_far=0.15)
    dust(kit, v, buf, 0.0, -2.0, 9, 2.2, 0.4, 7.0, 0.14)
    return R.finish(buf, {'saturation': 1.05})


def tilted(img, deg):
    """A sprite (rgba) turned `deg` degrees about its middle (counter-clockwise), its box grown to hold it."""
    rgb = Image.fromarray((to_srgb(img[..., :3]) * 255).astype(np.uint8))
    al = Image.fromarray((img[..., 3] * 255).astype(np.uint8))
    rgb, al = rgb.rotate(deg, Image.BICUBIC, expand=True), al.rotate(deg, Image.BICUBIC, expand=True)
    return np.concatenate([to_linear(np.asarray(rgb, np.float32) / 255), np.asarray(al, np.float32)[..., None] / 255], 2)


SCENES = {'stomp': stomp, 'flick': flick}
