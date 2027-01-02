import math
import random
from math import sin, cos, pi, tau
import bpy
from mathutils import Vector

PALETTE = "452d47 a15d43 154650 12675c 198d67 79b945 d4d953".split()
Z = Vector((0, 0, 1))

GOLD = 2.3999632297


def polar(a):
    return Vector((cos(a), sin(a), 0))


def material(index, code):
    mat = bpy.data.materials.new(f"Gouache botanical {index} {code}")
    tint = tuple((int(code[i : i + 2], 16) / 255.0) ** 2.2 for i in (0, 2, 4)) + (1.0,)
    mat.diffuse_color = tint
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    surf = nodes.get("Principled BSDF")
    surf.inputs["Base Color"].default_value = tint
    surf.inputs["Roughness"].default_value = 0.89
    surf.inputs["Specular IOR Level"].default_value = 0.21
    # Vary pigment per stem. Local ridges catch the light along the foliage.
    if 1 < index < 7:
        coords = nodes.new("ShaderNodeTexCoord")
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 9
        noise.inputs["Detail"].default_value = 2.0
        links.new(coords.outputs["Object"], noise.inputs["Vector"])
        col = nodes.new("ShaderNodeMixRGB")
        col.inputs[1].default_value = tuple(c * 0.63 for c in tint[:3]) + (1.0,)
        col.inputs[2].default_value = tuple(c * 1.40 for c in tint[:3]) + (1.0,)
        links.new(noise.outputs["Fac"], col.inputs[0])
        links.new(col.outputs["Color"], surf.inputs["Base Color"])
    return mat


class Plant:
    def __init__(self, seed, inks):
        self.name = f"Palm {seed}"
        self.v = []
        self.f = []
        self.m = []
        self.s = []
        self.r = random.Random(1996 + seed * 71)
        self.var = seed % 3
        self.inks = inks
        self.R = self.r.uniform
        self.pick = self.r.choice

    def point(self, p):
        self.v.append(tuple(p))
        return len(self.v) - 1

    def face(self, ids, c, smooth=False):
        self.f.append(ids)
        self.m.append(max(0, min(c, 6)))
        self.s.append(smooth)

    def tri(self, a, b, c, color):
        self.face([self.point(p) for p in (a, b, c)], color)

    def emit(self):
        mesh = bpy.data.meshes.new(self.name)
        h = max(v[2] for v in self.v)
        mesh.from_pydata(
            [(x / h, y / h, max(0, z / h)) for x, y, z in self.v], [], self.f
        )
        for m in self.inks:
            mesh.materials.append(m)
        mesh.polygons.foreach_set("material_index", self.m)
        mesh.polygons.foreach_set("use_smooth", self.s)
        mesh.update()
        ob = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(ob)
        return ob

    def stem(self, a, b, bottom, top, c=0, sides=5):
        # Truncated polygonal tube with a closed end.
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized()
        v = axis.cross(u)
        bot = []
        tip = []
        for i in range(sides):
            d = cos(tau * i / sides) * u + sin(tau * i / sides) * v
            bot.append(self.point(a + d * bottom))
            tip.append(self.point(b + d * top))
        for j in range(sides):
            self.face(
                [bot[j - 1], bot[j], tip[j], tip[j - 1]],
                c if j else (1 if c == 0 else c),
            )
        self.face(tip, c)

    def blade(self, a, b, side, mid, width, c, split=0):
        # Two creased faces meet at the midrib.
        self.tri(a, mid + side * width, b, c)
        self.tri(a, b, mid - side * width, min(c + split, 6))

    def bole(self, height, radius, lean, sections=14):
        # The stem follows a slight bend and flares at the root.
        angle = self.R(0, tau)
        vec = polar(angle)
        sweep = polar(angle + 1.57)

        def at(t):
            return (
                Z * (t * height)
                + vec * (lean * t)
                + sweep * (lean * 0.35 * sin(pi * t))
            )

        def girth(t):
            return radius * ((1.0 - 0.48 * t) + 0.55 * math.exp(-20 * t))

        for i in range(sections):
            t = i / sections
            k = (i + 1) / sections
            self.stem(at(t), at(k), girth(t), girth(k), 1 if i % 3 != 0 else 0, 7)
            if i > 0:
                self.stem(
                    at(t - 0.013), at(t + 0.018), girth(t) * 1.12, girth(t) * 1.05, 0, 7
                )
        for j in range(6):
            self.stem(
                at(0.12),
                polar(angle + j * GOLD) * radius * self.R(1.9, 3.6) + Z * 0.001,
                radius * 0.69,
                0.002,
                0,
            )
        return at

    def puff(self, p, rad, h, col, k=8, flute=0.14, slant=0):
        # A clump has a shadow skirt, a broad shoulder and a sunlit cap.
        top = self.point(p + Z * h + Vector((slant, 0, 0)))
        bot = self.point(p - Z * h * 0.91)
        lower = []
        upper = []
        phase = self.R(0, tau)
        for j in range(k):
            d = polar(phase + j * tau / k)
            w = rad * (1 + self.R(-flute, flute))
            lower.append(self.point(p + d * w - Z * h * self.R(0.06, 0.41)))
            upper.append(
                self.point(
                    p
                    + d * w * 0.78
                    + Z * h * self.R(0.25, 0.78)
                    + Vector((slant * 0.63, 0, 0))
                )
            )
        for j in range(k):
            a, b = j - 1, j
            self.face([bot, lower[b], lower[a]], max(2, col - 1), True)
            self.face([lower[a], lower[b], upper[b], upper[a]], col, True)
            tint = min(6, col + (0 if self.r.random() < 0.24 else 1))
            self.face([upper[a], upper[b], top], tint, True)

    def frond(self, base, a, length, lift, drop, tone):
        # The midrib arcs over its own length. Paired pinnae droop from its sides.
        d = polar(a)
        v = polar(a + pi / 2)
        bend = self.R(-0.11, 0.11)

        def at(u):
            return base + length * (
                d * u + v * bend * u * u + Z * (lift * u - drop * u * u)
            )

        def width(u):
            return 0.164 * length * (max(0.0, sin(u * pi)) ** 0.65 + 0.09)

        n = 9
        thick = length * 0.013
        for k in range(n):
            t = k / n
            t1 = (k + 1) / n
            p = at(t)
            q = at(t1)
            # The crease in the leaf forms a ridge down to its very tip.
            w = 0.87
            for s in [-1, 1]:
                cc = tone if s == 1 else max(2, tone - 1)
                flap = (v * s - Z * 0.30) * w
                f = p + flap * width(t)
                g = q + flap * width(t1)
                self.face([self.point(pt) for pt in [p, q, g, f]], cc)
            self.stem(p, q, thick * (1 - 0.82 * t), thick * (1 - 0.82 * t1), 5, 3)
        n = 12
        for side in (1, -1):
            s = v * side
            barb = self.R(0.86, 1.24)
            for j in range(n):
                t = 0.116 + 0.84 * (j + self.R(-0.18, 0.16)) / n
                w = width(t) * self.R(0.79, 1.15)
                if j > 2 and self.r.random() < 0.074:
                    continue
                p = at(t)
                pitch = lift - 2.0 * drop * t
                end = (
                    p + (s * barb + (d + Z * pitch) * (0.38 + 0.52 * t) - Z * 0.86) * w
                )
                mid = p.lerp(end, 0.48) + Z * w * self.R(0.16, 0.36)
                # The longer pinnae catch a fine sliver of sunshine on the fold.
                tint = max(
                    2, min(6, tone + self.pick([-1, 0, 0, 1]) + (1 if side > 0 else 0))
                )
                wide = 0.72 * length / n
                self.blade(
                    p,
                    end,
                    (d + Z * pitch).normalized(),
                    mid,
                    wide,
                    tint,
                    1 if (j % 2 == 0) else 0,
                )

    def palm(self):
        h = [0.84, 0.78, 0.69][self.var]
        at = self.bole(h, 0.027, self.R(0.09, 0.23))
        crown = at(1.0)
        # A short skirt of old frond bases beneath the live crown.
        n = 17
        for j in range(n):
            t = j / n
            a = j * GOLD + self.R(-0.16, 0.16)
            length = (0.613 - 0.24 * t * t) * self.R(0.84, 1.07)
            lift = 0.27 + t * 0.94
            drop = 0.98 - 0.34 * t
            base = crown - Z * (1 - t) * 0.087
            tone = 3 + int(t * 1.8) + self.pick([0, 0, 1])
            self.frond(base, a, length, lift, drop, tone)
            self.stem(
                base - Z * 0.045,
                base + polar(a) * 0.047 - Z * 0.015,
                0.015,
                0.009,
                1,
                4,
            )
        for i in range(6):
            self.puff(at(0.881) + polar(i * GOLD) * 0.048, 0.022, 0.028, 3, 6)
