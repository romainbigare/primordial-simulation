"""python3 cobbles.py cards    (Blender 4.3 and Pillow)

Bake the Summer gouache outcrops and gravel in orthographic projection.
The map casts shadows. No floor plane or shadow is baked into the masks.
"""
from math import sin, cos, tan, pi, radians
from pathlib import Path
from random import Random
import subprocess
import sys
from tempfile import TemporaryDirectory

ROCKS = range(108, 117)
SHORES = range(143, 154)
COBBLES = range(184, 197)
CARDS = [*ROCKS, *SHORES, *COBBLES]
COLS = 6
CELL = 384
GAP = 1.45
SIDE = 256
GUTTER = 2
TREES = 104
PER_STRIP = 16
ELEVATION = radians(43)


def pigment(hex_code):
    """The palette is specified in display sRGB. Shading is in linear light."""
    c = [v / 255 for v in bytes.fromhex(hex_code)]
    return tuple(x / 12.92 if x < 0.04045 else ((x + 0.055) / 1.055)**2.4 for x in c)


def blend(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def material(moss):
    import bpy
    m = bpy.data.materials.new('Shore' if moss else 'Stone')
    m.use_nodes = True
    nodes = m.node_tree.nodes
    link = m.node_tree.links.new
    bsdf = nodes['Principled BSDF']
    bsdf.inputs['Roughness'].default_value = .91
    bsdf.inputs['Specular IOR Level'].default_value = .18
    colour = nodes.new('ShaderNodeAttribute')
    colour.attribute_name = 'pigment'
    coord = nodes.new('ShaderNodeTexCoord').outputs['Object']

    def noise(scale, rate, detail):
        v = nodes.new('ShaderNodeVectorMath')
        v.operation = 'MULTIPLY'
        link(coord, v.inputs[0])
        v.inputs[1].default_value = scale
        n = nodes.new('ShaderNodeTexNoise')
        link(v.outputs[0], n.inputs['Vector'])
        n.inputs['Scale'].default_value = rate
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = .62
        return n.outputs['Fac']

    def ramp(source, start, end, low, high):
        node = nodes.new('ShaderNodeValToRGB')
        link(source, node.inputs[0])
        a, b = node.color_ramp.elements
        a.position, b.position = start, end
        a.color, b.color = (*low, 1), (*high, 1)
        return node.outputs[0]

    def mix(a, b, amount, mode='MULTIPLY'):
        node = nodes.new('ShaderNodeMixRGB')
        node.blend_type = mode
        if isinstance(amount, float):
            node.inputs[0].default_value = amount
        else:
            link(amount, node.inputs[0])
        link(a, node.inputs[1])
        link(b, node.inputs[2])
        return node.outputs[0]

    # Lay broken cross strokes over the large mineral facets.
    streak = noise((.59, 2.3, 1.), 9.8, 1.1)
    dots = noise((1.6, 1., .72), 4.5, 1.2)
    light = ramp(streak, .41, .59, (.78,.69,.82), (1.32,1.22,1.04))
    dark = ramp(dots, .31, .56, (.72,.78,.93), (1.19,1.14,1.06))
    base = colour.outputs[0]
    if moss:
        # A fragmented colonisation front, dark rosettes with golden tips.
        edge = noise((1., 1., 1.2), 3.8, 4.5)
        fringe = ramp(edge, .535, .57, (0.,)*3, (.88,)*3)
        growth = ramp(dots, .37, .64, pigment('154643'), pigment('98ad43'))
        base = mix(base, growth, fringe, 'MIX')
    link(mix(mix(base, light, .61), dark, .47), bsdf.inputs['Base Color'])
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = .22
    bump.inputs['Distance'].default_value = .0145
    link(streak, bump.inputs['Height'])
    link(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def stone(index, material):
    import bpy
    import bmesh
    from mathutils import Matrix
    rng = Random(913 + index)
    cobble = index in COBBLES
    bm = bmesh.new()
    detail = 3 if cobble or index % 2 else 2
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=.5)
    turn = Matrix.Rotation(rng.uniform(-pi, pi), 3, 'Z')
    lean = rng.uniform(-.45, .45)
    taper = rng.uniform(-.72, .72)
    depth = rng.uniform(.67, 1.04)
    height = rng.uniform(.59, 1.1)
    slope = rng.uniform(-.3, .3)
    top = rng.uniform(.27, .41)
    for v in bm.verts:
        v.co = turn @ v.co
        v.co *= rng.uniform(.958, 1.028) if cobble else rng.uniform(.91, 1.06)
        v.co.z = min(v.co.z, top + slope*v.co.x)
        v.co.y *= depth
        v.co.x *= 1. + taper*v.co.y
        v.co.x += lean*v.co.z
        v.co.z *= height * rng.uniform(.86, 1.)
        # Flatten buried portions gradually to preserve the uneven foot.
        if v.co.z < 0:
            v.co.z *= .46
    mesh = bpy.data.meshes.new(str(index))
    bm.to_mesh(mesh)
    bm.free()
    surface = mesh.color_attributes.new(name='pigment', domain='POINT', type='FLOAT_COLOR')
    warm = blend(pigment('a07169'), pigment('fff7ec'), .045 + .23*(index%4)/3)
    cool = pigment('503e53')
    for v in mesh.vertices:
        fraction = max(0., min(1., 2.4*(v.co.z+.13)))
        light = (.64 + .34*(index%3)) * rng.uniform(.76, 1.15)
        rgb = blend(cool, warm, fraction)
        surface.data[v.index].color = (*[x*light for x in rgb], 1)
    mesh.materials.append(material)
    for f in mesh.polygons:
        f.use_smooth = cobble or detail == 3
    return bpy.data.objects.new(str(index), mesh)


def render(path):
    import bpy
    from mathutils import Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 4
    scene.cycles.max_bounces = 0
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = scene.render.resolution_y = COLS * CELL
    scene.render.filepath = str(path)
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Skylight')
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (*pigment('dedfff'), 1)
    bg.inputs[1].default_value = 1.04
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy, sun.angle, sun.color = 4.15, radians(10), pigment('fff3d7')
    light = bpy.data.objects.new('Northwest', sun)
    scene.collection.objects.link(light)
    light.rotation_euler = Vector((cos(radians(122)), sin(radians(122)), tan(radians(51)))).to_track_quat('Z', 'Y').to_euler()
    lens = bpy.data.cameras.new('Orthographic')
    lens.type, lens.ortho_scale = 'ORTHO', COLS*GAP
    camera = bpy.data.objects.new('Map', lens)
    scene.collection.objects.link(camera)
    camera.location = (0, -20*cos(ELEVATION), 20*sin(ELEVATION))
    camera.rotation_euler = (pi/2-ELEVATION, 0, 0)
    scene.camera = camera
    materials = [material(False), material(True)]
    for i, index in enumerate(CARDS):
        ob = stone(index, materials[index in SHORES])
        ob.visible_shadow = False
        x = (i % COLS - (COLS-1)/2)*GAP
        h = ((COLS-1)/2 - i//COLS)*GAP
        ob.location = (x, h*sin(ELEVATION), h*cos(ELEVATION))
        scene.collection.objects.link(ob)
    bpy.ops.render.render(write_still=True)


def bake(folder):
    from PIL import Image
    folder.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory() as tmp:
        atlas = Path(tmp) / 'rocks.png'
        subprocess.run(['blender', '-b', '-t', '2', '--python-exit-code', '1', '-P',
                        str(Path(__file__).resolve()), '--', str(atlas)], check=True)
        with Image.open(atlas) as image:
            for i, index in enumerate(CARDS):
                x, y = (i % COLS) * CELL, (i // COLS) * CELL
                slot = image.crop((x, y, x+CELL, y+CELL))
                bounds = slot.getbbox()
                assert min(bounds[:2]) > 0 and max(bounds[2:]) < CELL
                card = slot.crop(bounds)
                card.thumbnail((SIDE, SIDE), Image.Resampling.LANCZOS)
                card.crop(card.getbbox()).save(folder / f'{index}.png')


def pack(folder, cards, table):
    """Replace full cards and publish the actual projection used by model_texel."""
    import json
    import re
    from PIL import Image
    names = json.loads((folder / 'strips.json').read_text())['models']
    strips = {}
    source = table.read_text()
    fields = {}
    for axis in ('W', 'H'):
        row = re.search(r'MODEL_' + axis + r'_TABLE: .*?\((.*?)\);', source)[1]
        fields[axis] = (row, row.split(', '))
    assert f'const TREES = {TREES};' in source
    for name, indices in [('ROCK', ROCKS), ('SHORE_ROCK', SHORES), ('COBBLE', COBBLES)]:
        assert f'const {name}_FROM = {indices.start}; const {name}_N = {len(indices)};' in source
    for index in CARDS:
        slot = index - TREES
        file = folder / names[slot // PER_STRIP]
        if file not in strips:
            strips[file] = Image.open(file).convert('RGBA')
        card = Image.open(cards / f'{index}.png').convert('RGBA')
        # Reserve two texels on each side for bilinear filtering.
        card.thumbnail((SIDE-2*GUTTER, SIDE-2*GUTTER), Image.Resampling.LANCZOS)
        w, h = card.size
        x, y = (slot % 2) * SIDE, (slot % PER_STRIP // 2) * SIDE
        strips[file].paste((0, 0, 0, 0), (x, y, x+SIDE, y+SIDE))
        strips[file].paste(card, (x + (SIDE-w)//2, y + SIDE - GUTTER - h))
        for axis, side in zip(('W', 'H'), card.size):
            fields[axis][1][index] = f'{side / SIDE:.4f}'
    for file, strip in strips.items():
        strip.save(file, optimize=True)
    for row, nums in fields.values():
        source = source.replace(row, ', '.join(nums))
    table.write_text(source)


if __name__ == '__main__':
    if '--' in sys.argv:
        render(sys.argv[-1])
    else:
        bake(Path(sys.argv[1]))
