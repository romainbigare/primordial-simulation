"""Bake 14 Summer Gouache palm variants. Run python3 gouache_palms.py cards."""

import subprocess
import sys
from pathlib import Path
from math import sin, cos, tan, pi, radians, ceil


def render(folder):
    import bpy
    from mathutils import Vector

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 4
    scene.cycles.max_bounces = 1
    scene.cycles.use_denoising = False
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.world = bpy.data.worlds.new("Skylight")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (*pigment("dedfff"), 1)
    bg.inputs[1].default_value = 1.04
    sun = bpy.data.lights.new("Sun", "SUN")
    sun.energy, sun.angle, sun.color = 4.15, radians(10), pigment("fff3d7")
    light = bpy.data.objects.new("Northwest", sun)
    scene.collection.objects.link(light)
    light.rotation_euler = (
        Vector((cos(radians(122)), sin(radians(122)), tan(radians(51))))
        .to_track_quat("Z", "Y")
        .to_euler()
    )
    area = bpy.data.lights.new("Canopy gap", "AREA")
    area.energy, area.shape, area.size, area.color = 28, "DISK", 2.65, pigment("fff0d9")
    ob = bpy.data.objects.new("Opening", area)
    scene.collection.objects.link(ob)
    ob.location = (0.2, -0.6, 4.2)
    ob.rotation_euler = Vector((0.2, -1.6, 4.2)).to_track_quat("Z", "Y").to_euler()
    lens = bpy.data.cameras.new("Orthographic")
    lens.type = "ORTHO"
    camera = bpy.data.objects.new("Map", lens)
    scene.collection.objects.link(camera)
    angle = radians(34)
    camera.rotation_euler = (pi / 2 - angle, 0, 0)
    scene.camera = camera
    inks = [material(i, code) for i, code in enumerate(PALETTE)]
    # Orient the crowns so low pinnae clear the foot in projection.
    azimuths = (198, 30, 129, 54, 27, 204, 48, 219, 57, 327, 3, 51, 63, 306)
    for i, azimuth in enumerate(azimuths):
        plant = Plant(i, inks)
        plant.palm()
        tree = plant.emit()
        tree.rotation_euler.z = radians(azimuth)
        tree.scale = (2.5,) * 3
        bpy.context.view_layer.update()
        verts = [tree.matrix_world @ v.co for v in tree.data.vertices]
        up = Vector((0, sin(angle), cos(angle)))
        back = Vector((0, -cos(angle), sin(angle)))
        low, high = min(v.dot(up) for v in verts), max(v.dot(up) for v in verts)
        camera.location = 20 * back + up * ((low + high) * 0.5)
        pixel = (high - low) / 544
        scene.render.resolution_y = 548
        scene.render.resolution_x = 2 * ceil(max(abs(v.x) for v in verts) / pixel) + 4
        lens.ortho_scale = (
            max(scene.render.resolution_x, scene.render.resolution_y) * pixel
        )
        scene.render.filepath = str(folder / f"{i}.png")
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(tree, do_unlink=True)


def pigment(hex_code):
    c = [v / 255 for v in bytes.fromhex(hex_code)]
    return tuple(x / 12.92 if x < 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


if __name__ == "__main__":
    if "--" in sys.argv:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from palm_mesh import Plant, PALETTE, material

        render(Path(sys.argv[-1]))
    else:
        folder = Path(sys.argv[1]).resolve()
        folder.mkdir(exist_ok=True, parents=True)
        subprocess.run(
            [
                "blender",
                "-b",
                "-t",
                "2",
                "--python-exit-code",
                "1",
                "-P",
                str(Path(__file__).resolve()),
                "--",
                str(folder),
            ],
            check=True,
        )
