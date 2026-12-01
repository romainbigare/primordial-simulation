"""surge.py FOAM001_DIR FOAM003_DIR WOOD_CHIP_JPG OUT_PNG: the tsunami's strip (textures/surge.png, SOURCES.md), three
512 x 512 layers, each repeating, that go with water.png's (shaders/wave.wgsl).

Layer 0, a third sea foam: ambientCG Foam003's 1K opacity map (made even: its texels ranked, so a share s of them lies
over 1 - s) in red, and its normal map's slope east and south (0.5 flat) in green and blue.
Layer 1, the relief of the foam of water.png's layer 1: Foam001's normal map's slope east and south in red and green
(its opacity is water.png's red), and in blue Foam003's colour's lightness over its mean, halved.
Layer 2, what a muddy flood carries: Poly Haven wood_chip_path's 1K diffuse map (flecks of bark and wood in earth),
its large-scale light divided out (a Gaussian of 40 texels, wrapping round) and scaled to a mean light of 0.25
(linear), as colours (sRGB).

Run with `python3 -I` (numpy and Pillow); the downloads are data only.
"""
import sys

import numpy as np
from PIL import Image

SIDE = 512
# The light of layer 2 is divided by itself blurred this many texels (a Gaussian, wrapping round).
FLATTEN = 40.0
# The mean light of layer 2 (linear): the shader reads the layer as this many times a unit (shaders/wave.wgsl `liquid`).
DEBRIS_MEAN = 0.25


def shrunk(path, mode):
    """The image at `path` as `mode`, shrunk to the layer's side, 0..1."""
    return np.asarray(Image.open(path).convert(mode).resize((SIDE, SIDE), Image.LANCZOS)).astype(float) / 255


def even(a):
    """`a`'s texels ranked: 0..1, evenly."""
    r = np.empty(a.size)
    r[np.argsort(a.ravel(), kind='stable')] = (np.arange(a.size) + 0.5) / a.size
    return r.reshape(a.shape)


def slope(path):
    """The normal map (OpenGL, y up) at `path` as the slope east and south, 0.5 flat: the map's red and (flipped) green."""
    n = shrunk(path, 'RGB')
    return n[:, :, 0], 1.0 - n[:, :, 1]


def blurred(a, sigma):
    """The 2-D array `a` blurred by a Gaussian of `sigma` texels, wrapping round."""
    f = np.fft.fftfreq(SIDE)
    fx, fy = np.meshgrid(f, f)
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * (np.pi * sigma) ** 2 * (fx ** 2 + fy ** 2))))


def main():
    d1, d3, chips, out = sys.argv[1:5]
    foam3 = np.zeros((SIDE, SIDE, 3))
    foam3[:, :, 0] = even(shrunk(f'{d3}/Foam003_1K-JPG_Opacity.jpg', 'L'))
    foam3[:, :, 1], foam3[:, :, 2] = slope(f'{d3}/Foam003_1K-JPG_NormalGL.jpg')
    relief = np.zeros((SIDE, SIDE, 3))
    relief[:, :, 0], relief[:, :, 1] = slope(f'{d1}/Foam001_1K-JPG_NormalGL.jpg')
    tone = shrunk(f'{d3}/Foam003_1K-JPG_Color.jpg', 'L')
    relief[:, :, 2] = np.clip(0.5 * tone / tone.mean(), 0, 1)
    lin = shrunk(chips, 'RGB') ** 2.2
    light = lin.mean(axis=2)
    flat = blurred(light, FLATTEN)
    lin = lin * (DEBRIS_MEAN / np.maximum(flat, 1e-4))[:, :, None]
    debris = np.clip(lin, 0, 1) ** (1 / 2.2)
    layers = np.concatenate([foam3, relief, debris], axis=0)
    Image.fromarray(np.floor(255 * np.clip(layers, 0, 1) + 0.5).astype(np.uint8), 'RGB').save(out, optimize=True)


main()
