#!/usr/bin/env python3
"""A seamless 3 m northern forest floor, 512 px; deterministic, no source photographs."""
import math
import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SPEC = json.loads(Path(__file__).with_name("carpets.json").read_text())["needles"]
SIDE = SPEC["px"]
SEED = SPEC["seed"]
rng = random.Random(SEED)
noise_rng = np.random.default_rng(SEED)


def periodic_noise(cells):
    """Smooth periodic random field sampled on a torus."""
    grid = noise_rng.random((cells, cells))
    yy, xx = np.mgrid[0:SIDE, 0:SIDE] * (cells / SIDE)
    x, y = np.floor(xx).astype(int), np.floor(yy).astype(int)
    u, v = xx - x, yy - y
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    a = grid[y % cells, x % cells] * (1 - u) + grid[y % cells, (x + 1) % cells] * u
    b = grid[(y + 1) % cells, x % cells] * (1 - u) + grid[(y + 1) % cells, (x + 1) % cells] * u
    return a * (1 - v) + b * v


def wrap_line(draw, points, fill, width):
    for dx in (-SIDE, 0, SIDE):
        for dy in (-SIDE, 0, SIDE):
            draw.line([(x + dx, y + dy) for x, y in points], fill=fill, width=width, joint='curve')


def tile(path):
    broad, medium, fine = periodic_noise(5), periodic_noise(19), periodic_noise(91)
    yy, xx = np.mgrid[0:SIDE, 0:SIDE]
    hummock = np.zeros((SIDE, SIDE), dtype=float)
    for _ in range(27):
        x, y = rng.randrange(SIDE), rng.randrange(SIDE)
        dx = (xx - x + SIDE / 2) % SIDE - SIDE / 2
        dy = (yy - y + SIDE / 2) % SIDE - SIDE / 2
        sx, sy = rng.uniform(8, 25), rng.uniform(7, 19)
        hummock += rng.uniform(0.35, 1.0) * np.exp(-0.5 * ((dx / sx) ** 2 + (dy / sy) ** 2))
    moss = np.clip((hummock * (0.65 + 0.7 * medium) - 0.25) * 1.3, 0, 0.8)
    # Northwest-lit hummock relief, periodic derivatives, plus small colour flecks.
    slope = (np.roll(hummock, 1, axis=1) - np.roll(hummock, -1, axis=1) + np.roll(hummock, 1, axis=0) - np.roll(hummock, -1, axis=0))
    tone = 0.77 + 0.31 * broad + 0.23 * medium + 0.15 * (fine - 0.5)
    base = np.stack([91 * tone, 49 * tone, 29 * tone], axis=-1)
    green = np.stack([53 + 28 * medium, 72 + 41 * medium, 35 + 17 * medium], axis=-1)
    image = base * (1 - moss[..., None]) + green * moss[..., None]
    image *= (1 + np.clip(2.0 * slope, -0.22, 0.22))[..., None]
    image = Image.fromarray(np.uint8(np.clip(image, 0, 255)), 'RGB')
    draw = ImageDraw.Draw(image)
    # Fine, crossing needles: lengths are about 3–9 cm on the 3 m tile.
    palette = [(138, 75, 35), (163, 91, 43), (119, 63, 34), (181, 108, 54), (99, 59, 39), (154, 102, 61)]
    for _ in range(12500):
        x, y = rng.randrange(SIDE), rng.randrange(SIDE)
        if rng.random() < min(0.82, float(moss[y, x]) * 1.2):
            continue
        a = rng.random() * 2 * math.pi
        length = rng.uniform(5, 17)
        end = (x + math.cos(a) * length, y + math.sin(a) * length)
        col = rng.choice(palette)
        wrap_line(draw, [(x + 0.7, y + 1), (end[0] + 0.7, end[1] + 1)], tuple(int(c * 0.56) for c in col), 1)
        wrap_line(draw, [(x, y), end], col, 1)
    # A few kinked twigs lie above the fine needles, with small branch stubs.
    for _ in range(24):
        x, y = rng.randrange(SIDE), rng.randrange(SIDE)
        a, length = rng.random() * 2 * math.pi, rng.uniform(15, 56)
        points = [(x, y), (x + math.cos(a) * length * 0.5, y + math.sin(a) * length * 0.5), (x + math.cos(a + 0.16) * length, y + math.sin(a + 0.16) * length)]
        width = rng.choice([1, 2, 2, 3])
        wrap_line(draw, [(px + 2, py + 2) for px, py in points], (35, 27, 20), width + 2)
        wrap_line(draw, points, rng.choice([(95, 67, 43), (113, 78, 48), (80, 63, 46)]), width)
        wrap_line(draw, [(points[1][0], points[1][1]), (points[1][0] + math.cos(a + 0.9) * length * 0.22, points[1][1] + math.sin(a + 0.9) * length * 0.22)], (100, 73, 48), 1)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    image.save(path)


if __name__ == '__main__':
    tile(sys.argv[1])
