#!/usr/bin/env python3
"""Packs the renders of the clods of torn turf (clods.html, clods_render.js, clods.cjs: `clod_<variant>_<tumble>.png`, `clods.json`) and the dust puffs made here into one atlas, `clods.webp`,
and its table, `clods.json`.

The clods: each render is a cell of CELL px (supersampled twice, shrunk here) holding one lump, its middle at the cell's middle, a unit of its size (the lump's radius) `RPX` px, seen by the
map's camera and lit baked by the map's sun. A column is a variant, a row a tumble (the lump turned about the east-west axis in steps of 45 degrees, 0 grass up), and `foot` gives, for each
cell, how deep the lump's lowest point lies under its middle, in units. The dust: `PUFFS` billows of `PUFF` px, made here from noise: the density in the alpha (the page erodes it with the age of
the puff), the colour baked lit from the north-west (bright above and toward the sun, dark under), the soil's own.
Usage: clods.py RENDER_DIR   (writes ../clods.webp and ../clods.json)
"""
import json, sys, os
import numpy as np
from PIL import Image

CELL, RPX, VARIANTS, TUMBLES = 128, 44, 10, [0, 45, 90, 135, 180, 225, 270, 315]
PUFF, PUFFS = 192, 6
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
src = sys.argv[1]


def shrink(path):
    """The render in straight alpha, shrunk by two in premultiplied colour."""
    a = np.asarray(Image.open(path).convert('RGBA'), np.float64) / 255.0
    pre = a[..., :3] * a[..., 3:]
    h, w = a.shape[0] // 2, a.shape[1] // 2
    pre = pre.reshape(h, 2, w, 2, 3).mean((1, 3)); al = a[..., 3].reshape(h, 2, w, 2).mean((1, 3))
    rgb = np.where(al[..., None] > 1e-4, pre / np.maximum(al[..., None], 1e-4), 0)
    return rgb, al


def bleed(rgb, al, steps=6):
    """The colour of the cover spread outward over the clear texels, so a texel read between two never shows a dark rim."""
    rgb = rgb.copy(); have = al > 0.02
    for _ in range(steps):
        acc = np.zeros_like(rgb); n = np.zeros(have.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            h = np.roll(np.roll(have, dy, 0), dx, 1); c = np.roll(np.roll(rgb, dy, 0), dx, 1)
            acc += c * h[..., None]; n += h
        new = ~have & (n > 0)
        rgb[new] = acc[new] / n[new][:, None]; have = have | new
    return rgb


# -- noise for the dust --
def fbm(rng, size, cells, octaves, gain=0.55):
    out = np.zeros((size, size)); amp, tot = 1.0, 0.0
    for o in range(octaves):
        n = cells * 2 ** o
        g = rng.random((n + 3, n + 3))
        im = Image.fromarray(g.astype(np.float32)).resize((int((n + 3) * size / n), int((n + 3) * size / n)), Image.BICUBIC)
        a = np.asarray(im, np.float64)
        off = int(size / n)
        out += amp * a[off:off + size, off:off + size]; tot += amp; amp *= gain
    return out / tot


def blur(a, sigma):
    f = np.fft.fftfreq(a.shape[0])
    k = np.exp(-2 * (np.pi * sigma) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


LIGHT = np.array([-0.55, -0.62])   # toward the sun on the screen (x east, y down): up and to the left


def puff(seed):
    """One billow of dust: a soft heap of lobes broken by turbulence, thick at its core and thinning to wisps at its rim."""
    rng = np.random.default_rng(seed); s = PUFF
    y, x = np.mgrid[0:s, 0:s].astype(np.float64); cx = (x - s / 2) / (s / 2); cy = (y - s / 2) / (s / 2)
    blobs = np.zeros((s, s))
    for i in range(26):
        ang, rad = rng.uniform(0, 6.283), 0.55 * np.sqrt(rng.uniform(0, 1))
        bx, by = rad * np.cos(ang), rad * np.sin(ang) * 0.95
        br = rng.uniform(0.18, 0.4) * (1.2 - 0.6 * rad)
        blobs += np.exp(-((cx - bx) ** 2 + (cy - by) ** 2) / (br * br)) * rng.uniform(0.5, 1.0)
    turb = 0.5 * fbm(rng, s, 4, 5, 0.62) + 0.5 * (1 - np.abs(2 * fbm(rng, s, 7, 4) - 1))
    d = blobs ** 1.1 * (0.15 + 1.3 * turb)
    d = np.clip(d / np.percentile(d[d > 0.05], 97), 0, 1)
    d *= np.clip((0.97 - np.hypot(cx, cy)) / 0.3, 0, 1)
    h = blur(d, 2.5) + 0.7 * blur(d, 8.0)
    gy, gx = np.gradient(h)
    lit = np.clip(0.5 + 9.0 * (-gx * LIGHT[0] - gy * LIGHT[1]), 0, 1)       # sunward lobes bright, the far side of each in shade
    top = np.clip(0.5 - 0.5 * cy, 0, 1)                                       # the top of the heap lit, its foot in shade
    shade = np.clip(0.12 + 0.55 * lit + 0.4 * top * (0.4 + 0.6 * d), 0, 1)
    dark, light = np.array([0.14, 0.108, 0.082]), np.array([0.46, 0.365, 0.275])
    rgb = dark[None, None, :] + (light - dark)[None, None, :] * shade[..., None]
    return np.clip(rgb, 0, 1), d


def main():
    table = json.load(open(os.path.join(src, 'clods.json')))
    height = CELL * len(TUMBLES) + PUFF
    atlas = np.zeros((height, CELL * VARIANTS, 4), np.float64)
    foot = [[0.0] * len(TUMBLES) for _ in range(VARIANTS)]
    for v in range(VARIANTS):
        for k, t in enumerate(TUMBLES):
            rgb, al = shrink(os.path.join(src, f'clod_{v}_{t}.png'))
            atlas[k * CELL:(k + 1) * CELL, v * CELL:(v + 1) * CELL, :3] = bleed(rgb, al)
            atlas[k * CELL:(k + 1) * CELL, v * CELL:(v + 1) * CELL, 3] = al
            foot[v][k] = round(table[f'{v}_{t}'], 3)
    y0 = CELL * len(TUMBLES)
    for i in range(PUFFS):
        rgb, d = puff(100 + i)
        atlas[y0:y0 + PUFF, i * PUFF:(i + 1) * PUFF, :3] = rgb; atlas[y0:y0 + PUFF, i * PUFF:(i + 1) * PUFF, 3] = d
    Image.fromarray((np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(os.path.join(out, 'clods.webp'), quality=88, method=6)
    json.dump({'size': [CELL * VARIANTS, height], 'cell': CELL, 'rpx': RPX, 'variants': VARIANTS, 'tumbles': len(TUMBLES), 'foot': foot,
               'puffs': PUFFS, 'dust': {'y': y0, 'size': PUFF}}, open(os.path.join(out, 'clods.json'), 'w'), separators=(',', ':'))
    print(os.path.getsize(os.path.join(out, 'clods.webp')), 'bytes')


main()
