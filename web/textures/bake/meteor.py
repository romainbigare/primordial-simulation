"""meteor.py LAVA_EMISSION OUT_JPG: the Meteor shower's strip (textures/meteor.jpg, SOURCES.md), one 512 x 512 layer:
ambientCG's Lava001, its emission map (1K-JPG), shrunk to 512 x 512 as it is: the light of molten rock between the
plates of its crust, which the page lays on a fresh crater's floor as it cools (web/src/meteor-draw.ts).

Run with `python3 -I` (Pillow); the download is data only.
"""
import sys

from PIL import Image

SIDE = 512


def main():
    glow, out = sys.argv[1:3]
    Image.open(glow).convert("RGB").resize((SIDE, SIDE), Image.LANCZOS).save(out, quality=88)


if __name__ == "__main__":
    main()
