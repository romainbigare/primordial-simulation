"""Render the map's understory cards. Usage: python3 flowers.py flowers.png."""
from math import cos, sin, tau, pi, hypot
from random import Random
import sys

from PIL import Image, ImageDraw

# Rows from the top: fresh grass, ferns, flowering herbs and dry grass.
SIDE = 512
ACROSS = 4
CELL = SIDE // ACROSS
FOOT = .82
# Work in a larger field so a curved leaf fits without a straight cut at the tile edge.
AA = 4
GUTTER = 8
CENTRE = 96
# The golden angle keeps successive blades out of one another's shadow.
TURN = 2.3999632297
# Independent streams keep the shape of each sprite stable.
SEED = 1996
SEED_STEP = 71


def pigments(line):
    return [tuple(bytes.fromhex(code)) for code in line.split()]


# Cool recesses through sunlit edges. The specular strokes follow the folded side.
JADE = pigments("081e29 0b3838 104e49 12675c 198d67 74b63f c5d64c f9ea84")
MOSS = pigments("0c1c23 123437 1c4c36 396431 72923d a2b745 d5cd53 f7df83")
OATS = pigments("2b2128 49332c 74482d 9d612e bf8838 dbac51 edce77 fde6b5")
SEDGE = pigments("15262a 2a3832 554b2c 7b692e a08f3a bcaf48 ead169 fce697")
CREAM = pigments("a14621 d68028 f6b854 ffe4a6 fff2d3 fffcef")
VERMILION = pigments("701e24 9e201f d33522 f4532e ff7644 ffab68")
POPPY = pigments("8c251c bd431a e7651b fa8527 ffaf35 ffdf71")


def shade(inks, value):
    t = max(0, min(len(inks) - 1.001, value))
    k = int(t)
    return tuple(round(a + (b - a) * (t - k)) for a, b in zip(inks[k], inks[k + 1]))


class Clump:
    def __init__(self, seed):
        rng = Random(seed)
        self.uniform = rng.uniform
        self.pick = rng.choice
        self.image = Image.new("RGBA", (2 * CENTRE * AA,) * 2)
        self.pen = ImageDraw.Draw(self.image)

    def crown(self, ink):
        """The folded bases of several leaves meet over the root."""
        points = [(-6, -2), (-3, -9), (2, -12), (6, -4), (3, 2), (-3, 2)]
        self.pen.polygon([self.point(x, y) for x, y in points], ink[1])

    @staticmethod
    def point(x, y):
        return round((x + CENTRE) * AA), round((y + CENTRE) * AA)

    def leaf(self, root, tip, arch, breadth, ink, tint, wide=False):
        """Two blades of paint meet on the ridge of an arched, tapering leaf."""
        x, y = root
        dx, dy = tip[0] - x, tip[1] - y
        bend = self.uniform(-.08, .08) * abs(dy)
        # Trace each half from root to tip. The upper left face takes the light.
        last = None
        segments = 8 if wide else 5
        for j in range(segments + 1):
            t = j / segments
            bow = 4 * t * (1 - t)
            u, v = x + dx*t + bend*bow, y + dy*t - arch*bow
            tx, ty = dx + 4*bend*(1-2*t), dy - 4*arch*(1-2*t)
            length = max(.1, hypot(tx, ty))
            nx, ny = ty/length, -tx/length
            w = breadth * (bow**.73 if wide else (1-t*t)**.83)
            w *= self.uniform(.84, 1.12)
            centre = self.point(u, v)
            sides = [self.point(u + s*w*nx, v + s*w*ny + .21*w) for s in (-1, 1)]
            if last:
                start, edges = last
                side_light = .75*(nx + ny)
                mid = tint + 2.6*t - 1.9 + self.uniform(-.52, .42)
                for k, side in enumerate((-1, 1)):
                    value = mid - side*side_light
                    self.pen.polygon([start, edges[k], sides[k], centre], shade(ink, value))
                if mid > 2.2 and self.uniform(0, 1) < .71:
                    self.pen.line([start, centre], shade(ink, mid + 2.1), width=max(1, round(.20*w*AA)))
            last = centre, sides

    def fringe(self, ink, count):
        """Ground leaves splay forward at the base of the taller stems."""
        rand = self.uniform
        for i in range(count):
            d = cos(TURN*i)
            x, y = d*rand(0, 3), rand(-5, 1)
            tx, ty = x + d*rand(16, 36), rand(-21, 9)
            self.leaf((x, y), (tx, ty), rand(2, 10), rand(1.3, 3.6), ink, rand(1.8, 4.6), True)

    def grass(self, variant, dry):
        palettes = (OATS, SEDGE) if dry else (JADE, MOSS)
        rand = self.uniform
        # Outer blades spread low around the crown. Upright blades and seed spikes
        # stand above the centre. Foreground leaves cover the start of the stems.
        for i in range((42, 31, 51, 34)[variant]):
            a = TURN*i
            d = cos(a)
            rise = rand(26, 72) * (1 - .54*abs(d))
            spread = rand(26, 52) * (1, .78, .93, 1.18)[variant]
            x = d * rand(1, 11)
            y = sin(a)*rand(2, 7)
            tip = (x + d * spread + rand(-5, 6), y - rise + sin(a)*10)
            width = rand(1.0, 3.0) * (1, .91, 1.65, .87)[variant]
            tint = rand(1.7, 5.6) - .74*d - .026*i
            ink = palettes[int(rand(0, 1) < (.63 if variant == 3 else .23))]
            self.leaf((x, y), tip, rand(5, 18), width, ink, tint)
        self.fringe(palettes[0], 12)
        if variant in (1, 3):
            for j in range(5):
                x, y = rand(-29, 30), rand(-75, -46)
                self.leaf((0, 0), (x, y), 5, .85, palettes[1], 5.7)
                self.leaf((x, y), (x*1.19, y-9), 1, 1.6, SEDGE, 5.9, True)

    def fern(self, variant):
        rand = self.uniform
        for i in range(12):
            angle = TURN*i + .42*variant + rand(-.33, .33)
            height = rand(29, 73) * (1 - .60*abs(cos(angle)))
            length = rand(29, 57)*cos(angle)
            arch = rand(5, 17) + 6*abs(cos(angle))
            offset = rand(-7, 6)

            def at(t):
                return offset + length*t, -(height - 17*sin(angle))*t - 4*arch*t*(1-t)

            tint = rand(2.9, 5.1) - .66*cos(angle) - .13*i
            ink = MOSS if variant == 3 and i%2 else JADE
            if variant == 1 or i % 3 == 0:
                self.leaf(at(0), at(1), arch, rand(4.2, 7.1), ink, tint, True)
            else:
                # Pairs of narrow folded pinnae, pointing out and along each frond.
                for j in range(8):
                    t = .23 + .086*j
                    x, y = at(t)
                    u, v = at(t + .1)
                    dx, dy = u - x, v - y
                    width = rand(6, 12)*sin(t*pi) / max(.5, hypot(dx, dy))
                    for s in (-1, 1):
                        tip = (u + s*dy*width, v - s*dx*width + 2)
                        self.leaf((x, y), tip, 2, rand(1.7, 3.5), ink, tint + t + rand(-1.1, .2), True)
                self.leaf(at(0), at(1), arch, 1.2, ink, tint + .57)

        self.fringe(JADE, 22)

    def bloom(self, x, y, r, ink):
        turn = self.uniform(0, tau)
        squash = self.uniform(.63, .9)
        for j in range(9):
            a = turn + tau*j/9

            def point(u, v):
                return self.point(x + r*(u*cos(a)-v*sin(a)), y + r*squash*(u*sin(a)+v*cos(a)))

            t = self.uniform(.86, 1.18)
            crease = point(.63, 0)
            for s in (-1, 1):
                tone = 3.48 - .63*(sin(a)+cos(a)) - .56*s
                self.pen.polygon([point(0, 0), point(.63, .38*s), point(t, .22*s), point(t, 0), crease],
                                 shade(ink, tone))
            self.pen.polygon([point(0, 0), point(.38, -.19), crease, point(.38, .19)], ink[1])
        for shift, size, color in [(0, .32, '#9e371e'), (-.05, .24, '#ffb124'), (-.12, .12, '#ffee89')]:
            u, v = x + r*shift, y + r*shift
            self.pen.ellipse([self.point(u-size*r, v-.74*size*r), self.point(u+size*r, v+.74*size*r)], color)

    def flowers(self, variant):
        blossoms = []
        colours = [(CREAM,), (VERMILION,), (POPPY, CREAM), (CREAM, VERMILION)][variant]
        for i in range((7, 5, 8, 6)[variant]):
            a = TURN*i + variant + self.uniform(-.21, .21)
            x = self.uniform(19, 44)*cos(a)
            y = -43 + self.uniform(12, 29)*sin(a)
            radius = self.uniform(6.1, 11.8)
            tone = colours[i % len(colours)]
            blossoms.append((x, y, radius, tone))
            if i % 3 == 0:
                bud = (x + self.uniform(-14, 14), y - self.uniform(11, 16))
                self.leaf((0, 0), bud, 5, 1.55, JADE, 3.9)
                self.pen.line([self.point(0, 0), self.point(*bud)], JADE[3], AA)
                blossoms.append((*bud, .53*radius, tone))
            self.leaf((0, 0), (x, y), 6, 1.64, JADE, 3.3)
            for j in range(5):
                b = a + TURN*j
                t = .04 + j*.147
                u, v = t*x, t*y
                self.leaf((u, v), (u + 24*cos(b), v + 11*sin(b)-9), 7, self.uniform(3, 6),
                          self.pick((JADE, JADE, MOSS)), self.uniform(2, 4.9), True)
        self.fringe(JADE, 9)
        for blossom in sorted(blossoms, key=lambda b:b[1]):
            self.bloom(*blossom)

    def card(self):
        # Place each stem at the same ground anchor, leaving the cells separated
        # by an empty gutter even after reducing to small device texture sizes.
        centre = AA * CENTRE
        left, top, right, bottom = self.image.getbbox()
        dx = CELL//2
        dy = round(CELL*FOOT)
        scale = min((dx-GUTTER)/max(centre-left, right-centre), (dy-GUTTER)/(centre-top),
                    (CELL-dy-GUTTER)/max(1, bottom-centre))
        patch = self.image.crop((left, top, right, bottom))
        extent = tuple(round(n*scale) for n in patch.size)
        card = Image.new('RGBA', (CELL, CELL))
        card.paste(patch.resize(extent, Image.Resampling.LANCZOS),
                   (dx+round(scale*(left-centre)), dy+round(scale*(top-centre))))
        return card


def render():
    """Build the four rows of independent clumps in top-to-bottom order."""
    tile = Image.new('RGBA', (SIDE, SIDE))
    for i in range(ACROSS**2):
        row, col = divmod(i, ACROSS)
        clump = Clump(SEED + SEED_STEP*i)
        clump.crown(OATS if row == 3 else JADE)
        if row == 1:
            clump.fern(col)
        elif row == 2:
            clump.flowers(col)
        else:
            clump.grass(col, row == 3)
        tile.paste(clump.card(), (col*CELL, row*CELL))
    return tile


if __name__ == "__main__":
    render().save(sys.argv[1])
