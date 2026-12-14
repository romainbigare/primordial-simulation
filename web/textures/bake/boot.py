#!/usr/bin/env python3
"""Packs the renders of the giant's boot (boot.html and boot_render.js, rendered by boot_pose.cjs) into one atlas, `boot.webp`, and its table, `boot.json`.

Each render is `<dir>/pose_<yaw>.png`: the boot seen by the map's camera (north, down 35 degrees, ground 1:1, a height drawn up the
screen by its cosine), the toe pointing along the compass heading `yaw`, in a picture of RENDER_W x RENDER_H px of MPP m with the
sole's middle (on the ground) at ANCHOR. The leg goes on past the picture's top. Each is cut to its pixels and the cuts are laid
in one row. `boot.json` gives, for each pose, its heading, its box in the atlas and where the sole's middle lies in it.
Usage: boot.py RENDER_DIR   (writes ../boot.webp and ../boot.json)
"""
import json, sys, glob, os, re
from PIL import Image

MPP, ANCHOR, SOLE_M = 0.05, (350, 1000), 30.0
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
poses = []
for f in sorted(glob.glob(os.path.join(sys.argv[1], 'pose_*.png')), key=lambda f: int(re.findall(r'\d+', os.path.basename(f))[0])):
    im = Image.open(f).convert('RGBA')
    box = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    poses.append((int(re.findall(r'\d+', os.path.basename(f))[0]), im.crop(box), box))
width, height = sum(p[1].width for p in poses), max(p[1].height for p in poses)
atlas, x, table = Image.new('RGBA', (width, height), (0, 0, 0, 0)), 0, []
for yaw, im, box in poses:
    atlas.paste(im, (x, 0))
    # box: where the pose lies in the atlas; anchor: where the sole's middle lies in the pose; top: whether the leg runs off the render's top.
    table.append({'yaw': yaw, 'box': [x, 0, im.width, im.height], 'anchor': [ANCHOR[0] - box[0], ANCHOR[1] - box[1]], 'top': box[1] == 0})
    x += im.width
atlas.save(os.path.join(out, 'boot.webp'), quality=92, method=6)
json.dump({'mpp': MPP, 'solemetres': SOLE_M, 'size': [width, height], 'poses': table}, open(os.path.join(out, 'boot.json'), 'w'))
print(width, height, [(p['yaw'], p['box']) for p in table])
