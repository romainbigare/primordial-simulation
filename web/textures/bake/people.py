"""Bake CC0 procedural people and parts into the existing animal pack format.

Run from the repository root: python3 web/textures/bake/people.py
The animal bake must have written animals.json and animals.wgsl first.
"""
import atexit
import base64
import io
import json
import math
import subprocess
import struct
import zlib
from pathlib import Path
import numpy as np
from PIL import Image
from people_shapes import render
from icons import icon, ICON, EAST

ROOT = Path(__file__).resolve().parents[2]
TEXTURES = ROOT / 'textures'
ANIMALS = TEXTURES / 'animals.json'
SHADER = ROOT / 'shaders/lib/animals.wgsl'
SIZES = (48, 96, 192)
HEADINGS = (180, 135, 90, 45, 0)
FOOT = .72
POSES = ('stand', 'head_down', 'walk', 'run', 'lie', 'dead')


def entities():
    for variant, height in (('woman', 1.62), ('man', 1.75), ('child', 1.12)):
        for action in ('walk', 'carry', 'sit', 'talk', 'lift', 'strike', 'ride', 'lie'):
            name = 'human-' + variant + ('' if action == 'walk' else '-' + action)
            yield name, 'human-' + variant, action, height, 2*height, height, action in ('walk', 'carry', 'talk', 'lift', 'strike')
    yield 'human-wall', 'human-wall', 'stand', 3, 5, 1.55, False
    yield 'human-roof', 'human-roof', 'stand', 3, 5, 2.3, False
    yield 'human-pile', 'human-pile', 'stand', .8, 1.6, .4, False
    yield 'human-path', 'human-path', 'stand', 3, 5, .02, False


def chunk(name, data):
    return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))


def premultiply(image):
    pixels = np.asarray(image, dtype=np.float32).copy() / 255
    rgb = pixels[:,:,:3]; alpha = pixels[:,:,3:4]
    linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4) * alpha
    rgb[:] = np.where(linear <= .0031308, linear * 12.92, 1.055 * np.maximum(linear, 0) ** (1/2.4) - .055)
    return Image.fromarray(np.uint8(np.clip(pixels * 255 + .5, 0, 255)), 'RGBA')


def box(image):
    bounds = image.getchannel('A').getbbox()
    if not bounds: raise ValueError('empty sprite')
    x0,y0,x1,y1 = bounds
    return (max(0, (x0-2)//4*4), max(0, (y0-2)//4*4), min(image.width, (x1+5)//4*4), min(image.height, (y1+5)//4*4))


_packer = None

def pack_layout(frame, cells):
    global _packer
    if _packer is None:
        _packer=subprocess.Popen(['node',str(Path(__file__).with_name('people-pack.cjs'))],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
        atexit.register(_packer.terminate)
    data={'frame':frame,'cells':[{'size':c['size'],'lo':c['lo']} for c in cells]}
    _packer.stdin.write(json.dumps(data)+'\n'); _packer.stdin.flush()
    return json.loads(_packer.stdout.readline())


def write_pack(name, size, frame, images, already_premultiplied=False):
    cells = []
    for image in images:
        x0,y0,x1,y1 = box(image)
        cells.append({'lo': (x0,y0), 'size': (x1-x0,y1-y0), 'image': image.crop((x0,y0,x1,y1)) if already_premultiplied else premultiply(image.crop((x0,y0,x1,y1)))})
    layout=pack_layout(frame,cells)
    sheet=Image.new('RGBA',(1024,layout['height']))
    for c,at in zip(cells,layout['places']): sheet.paste(c['image'],tuple(at))
    table=base64.b64decode(layout['table'])
    buf=io.BytesIO(); sheet.save(buf,format='PNG',optimize=True)
    data=buf.getvalue(); data=data[:33]+chunk(b'anBx',table)+data[33:]
    (TEXTURES/'animals'/f'{name}-base-{size}.png').write_bytes(data)
    return [sum(c['size'][0]*c['size'][1] for c in cells),sum(sum(c['size']) for c in cells),len(cells)]


def bake_entry(spec, first):
    name,kind,action,length,side,height,animated=spec
    top=int(math.ceil(192*side/length/16)*16)
    phases=[0]+([i/8 for i in range(8)] if animated else [])
    images=[render(kind,action,phase,heading,side,top,FOOT,stationary=(i==0)) for i,phase in enumerate(phases) for heading in HEADINGS]
    costs=[]
    for size in SIZES:
        frame=top*size//192
        resized=[im if size==192 else im.resize((frame,frame),Image.Resampling.LANCZOS) for im in images]
        costs.append(write_pack(name,size,frame,resized))
    frames=[1,0,8 if animated else 0,0,0,0]
    poses={}; n=0
    for p,f in zip(POSES,frames): poses[p]={'first':n,'frames':f}; n+=f
    entry={'name':name,'length_m':length,'graze':False,'first':first,'cells':len(images),'sizes':list(SIZES),'poses':poses,'packs':{'base':[[0,len(images)]]},'cost':{'base':costs},'muzzle':0,'muzzleUp':0,'flank':0,'lift':0}
    entry.update({'side_m':side,'foot':FOOT,'high':height,'lie':height,'dead':height})
    return entry


def append_icon(boundary):
    path=TEXTURES/'animal-icons.png'
    original=Image.open(path).convert('RGBA')
    if original.width < boundary*ICON or original.height != ICON: raise ValueError('animal icon sheet does not match animal count')
    sheet=Image.new('RGBA',((boundary+1)*ICON,ICON))
    sheet.paste(original.crop((0,0,boundary*ICON,ICON)),(0,0))
    sheet.paste(icon(TEXTURES/'animals/human-woman-base-96.png',EAST),(boundary*ICON,0))
    sheet.save(path,optimize=True)


def main():
    data=json.loads(ANIMALS.read_text()); boundary=data.get('animal_count',len(data['entries']))
    base=data['entries'][:boundary]; first=sum(e['cells'] for e in base); added=[]
    for spec in entities():
        entry=bake_entry(spec,first); first+=entry['cells']; added.append(entry)
        print(entry['name'],entry['cells'],flush=True)
    entries=base+added
    append_icon(boundary)
    ANIMALS.write_text(json.dumps({'animal_count':boundary,'icon_count':boundary+1,'entries':entries},separators=(',',':'))+'\n')
    subprocess.run(['node', str(Path(__file__).with_name('animal-tables.cjs')), str(ANIMALS), str(SHADER)], check=True)

if __name__=='__main__': main()
