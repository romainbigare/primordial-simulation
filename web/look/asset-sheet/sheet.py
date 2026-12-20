#!/usr/bin/env python3
"""Inspect the baked sprite strips and their generated tables without a running page."""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[3]
TEXTURES = ROOT / 'web/textures'
SPRITES = ROOT / 'web/textures/bake/sprites.json'
SNAGS = ROOT / 'web/textures/bake/snags.json'
TABLE = ROOT / 'web/shaders/lib/sprites.wgsl'
SNAG_TABLE = ROOT / 'web/shaders/lib/snag_sprites.wgsl'
GROUPS = ('ground', 'carpets', 'fire', 'water', 'snags', 'models', 'heights', 'trees')
SIDE = 512
SAMPLE = 100
COLUMNS = 4
PER_PAGE = 12
BGS = {'snow': (232, 237, 235), 'dark soil': (62, 54, 47), 'ground': (132, 133, 100)}


def read_json(path):
    return json.loads(Path(path).read_text())


def numbers(source, name):
    match = re.search(rf'const\s+{re.escape(name)}\s*:\s*array<[^>]+>\s*=\s*array<[^>]+>\(([^)]*)\)', source)
    if not match:
        raise ValueError(f'missing {name} in generated shader table')
    return [float(v.strip()) for v in match.group(1).split(',') if v.strip()]


def constant(source, name):
    match = re.search(rf'\bconst\s+{re.escape(name)}\s*=\s*(\d+)', source)
    if not match:
        raise ValueError(f'missing {name} in generated shader table')
    return int(match.group(1))


def expand(group):
    result = []
    current_set = None
    for item in group['sprites']:
        current_set = item.get('set', current_set)
        for part in item.get('parts', [None]):
            for turn in item.get('turns', [0]):
                result.append({'model': item['model'], 'set': current_set, 'part': part, 'turn': turn,
                               'bare': bool(item.get('bare')), 'source': item.get('grown', item.get('file'))})
    return result


def sized_name(name, side):
    path = Path(name)
    return name if side == SIDE else str(path.with_name(f'{path.stem}@{side}{path.suffix}'))


class Strips:
    def __init__(self, root, manifest, side):
        self.root, self.side, self.groups, self.cache = Path(root), side, {}, {}
        for group, names in manifest.items():
            layers = []
            for name in names:
                file = self.root / sized_name(name, side)
                with Image.open(file) as image:
                    width, height = image.size
                if width != side or height % side:
                    raise ValueError(f'{file}: invalid dimensions {width}x{height}, expected width {side} and whole layers')
                layers.extend((file, n) for n in range(height // side))
            self.groups[group] = layers

    def cell(self, group, layer, slot=-1):
        entries = self.groups[group]
        if not 0 <= layer < len(entries):
            raise ValueError(f'{group} layer {layer} outside {len(entries)} layers')
        path, within = entries[layer]
        if path not in self.cache:
            # A strip holds at most four layers; retaining the current decoded image keeps inspection bounded.
            self.cache = {path: Image.open(path).convert('RGBA')}
        image = self.cache[path]
        cell = self.side if slot < 0 else self.side // 2
        if slot not in (-1, 0, 1, 2, 3):
            raise ValueError(f'invalid quarter {slot}')
        x = 0 if slot < 0 else (slot % 2) * cell
        y = within * self.side + (0 if slot < 0 else (slot // 2) * cell)
        return image.crop((x, y, x + cell, y + cell))


def atlas(strips):
    layers = {group: len(strips.groups.get(group, [])) for group in GROUPS}
    count = sum(layers.values())
    # Exact nominal uncompressed RGBA8 storage of all mip levels; driver allocation is not exposed offline.
    per_layer = sum(4 * max(strips.side >> level, 1) ** 2 for level in range(int(math.log2(strips.side)) + 1))
    return {'side': strips.side, 'layers_by_group': layers, 'layers': count,
            'rgba8_all_mips_estimated_bytes': per_layer * count,
            'physical_gpu_memory_bytes': None}


def measure(image):
    a = np.asarray(image.getchannel('A'), dtype=np.uint8)
    ys, xs = np.nonzero(a >= 128)
    if not len(xs):
        return {'visible': False, 'bbox_px': None, 'coverage_cell': 0, 'coverage_bbox': 0, 'alpha_mean': float(a.mean() / 255)}
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
    return {'visible': True, 'bbox_px': [x0, y0, x1, y1], 'coverage_cell': float((a >= 128).mean()),
            'coverage_bbox': float((a[y0:y1, x0:x1] >= 128).mean()), 'alpha_mean': float(a.mean() / 255),
            'foot_from_bottom_px': int(image.height - y1), 'center_offset_px': float((x0 + x1) / 2 - image.width / 2)}


def rows(spec, table, snag_spec, snag_table):
    if spec['trees']['per'] != 1 or spec['models']['per'] != 4:
        raise ValueError('sprite manifest must pack trees one per layer and models four per layer')
    trees, models = expand(spec['trees']), expand(spec['models'])
    if len(trees) != constant(table, 'TREES'):
        raise ValueError('tree manifest count differs from generated table; use matching manifest and shader')
    w, h, fill, leaf, bare = (numbers(table, n) for n in ('MODEL_W_TABLE', 'MODEL_H_TABLE', 'MODEL_FILL_TABLE', 'MODEL_LEAF_TABLE', 'BARE_TABLE'))
    if len(bare) != len(trees):
        raise ValueError('bare table does not have one entry per tree')
    targets = [int(v) for v in bare if v >= 0]
    if sorted(targets) != list(range(len(trees) + len(models), len(w))):
        raise ValueError('bare table does not map each appended bare slot exactly once')
    result = []
    for index, item in enumerate(trees + models):
        layer, slot = (index, -1) if index < len(trees) else divmod(index - len(trees), 4)
        group = 'trees' if index < len(trees) else 'models'
        result.append({**item, 'kind': 'leafy' if group == 'trees' else 'model', 'index': index, 'group': group,
                       'layer': layer, 'slot': slot, 'metadata': {'width': w[index], 'height': h[index], 'fill': fill[index], 'leaf': leaf[index]}})
    for index, twin in enumerate(bare):
        target = int(twin)
        if target < 0:
            continue
        if target >= len(w) or target < len(trees) + len(models):
            raise ValueError(f'invalid bare table index {target}')
        layer, slot = divmod(target - len(trees), 4)
        result.append({**trees[index], 'kind': 'bare', 'index': target, 'tree_index': index, 'group': 'models',
                       'layer': layer, 'slot': slot, 'metadata': {'width': w[target], 'height': h[target], 'fill': fill[target], 'leaf': leaf[target]}})
    if len(w) != len(trees) + len(models) + sum(int(v) >= 0 for v in bare) or len({len(w), len(h), len(fill), len(leaf)}) != 1:
        raise ValueError('generated sprite table lengths do not match manifest')
    snags = expand(snag_spec['trees']) + expand(snag_spec['models'])
    lists = [numbers(snag_table, n) for n in ('SNAG_W', 'SNAG_H', 'SNAG_F', 'SNAG_LAYER', 'SNAG_QUARTER')]
    if any(len(v) != len(snags) for v in lists):
        raise ValueError('snag manifest and generated table counts differ')
    snag_places = [(int(layer), int(quarter)) for layer, quarter in zip(lists[3], lists[4])]
    if len(set(snag_places)) != len(snag_places) or any(slot < 0 and sum(other == layer for other, _ in snag_places) > 1 for layer, slot in snag_places):
        raise ValueError('snag table assigns overlapping sprites to one layer')
    for index, item in enumerate(snags):
        sw, sh, foot, layer, quarter = (v[index] for v in lists)
        result.append({**item, 'kind': 'snag', 'index': index, 'group': 'snags', 'layer': int(layer), 'slot': int(quarter),
                       'metadata': {'width': sw, 'height_above_foot': sh, 'foot_from_bottom': foot}})
    return result


def silhouette(image):
    a = image.getchannel('A').point(lambda x: 255 if x >= 128 else 0)
    box = a.getbbox()
    if not box:
        return None
    # Preserve aspect ratio; normalize position and overall scale, not rotation.
    crop = ImageOps.contain(a.crop(box), (64, 64), Image.Resampling.NEAREST)
    out = Image.new('L', (64, 64))
    out.paste(crop, ((64 - crop.width) // 2, 64 - crop.height))
    return np.asarray(out) > 0


def variety(records, images):
    representatives = {}
    for row, image in zip(records, images):
        if row['kind'] != 'leafy':
            continue
        key = (row['model'], json.dumps(row['part'], sort_keys=True))
        representatives.setdefault(key, (row, silhouette(image)))
    usable = [(row, shape) for row, shape in representatives.values() if shape is not None]
    closest = []
    for i, (row, shape) in enumerate(usable):
        best = None
        for other, other_shape in usable[i + 1:]:
            if row['model'] == other['model']:
                continue
            union = np.count_nonzero(shape | other_shape)
            score = np.count_nonzero(shape & other_shape) / union if union else 0
            if best is None or score > best[0]:
                best = (score, other)
        if best:
            closest.append({'a': row['model'], 'b': best[1]['model'], 'silhouette_iou': best[0]})
    closest.sort(key=lambda pair: -pair['silhouette_iou'])
    return {'representatives': len(usable), 'method': 'first turn per model and part; binary alpha >= 128; aspect-preserving normalized 64px boxes; no rotation matching',
            'closest_pairs': closest[:20]}


def draw_page(entries, name, grey, output):
    cell_w, cell_h = 3 * SAMPLE + 12, 2 * SAMPLE + 34
    row_count = math.ceil(len(entries) / COLUMNS)
    sheet = Image.new('RGB', (COLUMNS * cell_w, row_count * cell_h + 18), (245, 245, 241))
    draw = ImageDraw.Draw(sheet)
    draw.text((3, 3), 'Top: desktop strip; bottom: phone strip. Left to right: snow, dark soil, ground.', fill=(20, 20, 20), font=ImageFont.load_default())
    for pos, (row, desktop, phone) in enumerate(entries):
        x, y = (pos % COLUMNS) * cell_w, 18 + (pos // COLUMNS) * cell_h
        label = f"{row['index']} {row['model']} {row['kind']} {row['turn']}"
        draw.text((x + 3, y + 3), label[:48], fill=(20, 20, 20), font=ImageFont.load_default())
        for sy, source in enumerate((desktop, phone)):
            sprite = source.resize((SAMPLE, SAMPLE), Image.Resampling.LANCZOS)
            for sx, color in enumerate(BGS.values()):
                bg = Image.new('RGBA', (SAMPLE, SAMPLE), (*color, 255))
                bg.alpha_composite(sprite)
                if grey:
                    bg = ImageOps.grayscale(bg.convert('RGB')).convert('RGBA')
                sheet.paste(bg.convert('RGB'), (x + sx * SAMPLE + 3, y + 20 + sy * SAMPLE))
    sheet.save(output / f'{name}{"-grey" if grey else "-colour"}.png')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out', type=Path)
    parser.add_argument('--textures', type=Path, default=TEXTURES)
    parser.add_argument('--sprites', type=Path, default=SPRITES)
    parser.add_argument('--snags', type=Path, default=SNAGS)
    parser.add_argument('--table', type=Path, default=TABLE)
    parser.add_argument('--snag-table', type=Path, default=SNAG_TABLE)
    parser.add_argument('--compare', type=Path, help='prior report.json to compare estimated atlas allocation')
    parser.add_argument('--model', action='append', default=[], help='only these model names, repeatable')
    parser.add_argument('--all-turns', action='store_true', help='include every rotation in sheets')
    args = parser.parse_args()
    manifest = read_json(args.textures / 'strips.json')
    desktop, phone = Strips(args.textures, manifest, 512), Strips(args.textures, manifest, 256)
    table, snag_table = args.table.read_text(), args.snag_table.read_text()
    all_rows = rows(read_json(args.sprites), table, read_json(args.snags), snag_table)
    for strips in (desktop, phone):
        expected = {'trees': constant(table, 'TREES'), 'models': constant(table, 'MODEL_LAYERS'),
                    'snags': constant(snag_table, 'SNAG_LAYERS')}
        for group, count in expected.items():
            if len(strips.groups.get(group, [])) != count:
                raise ValueError(f'{group}: manifest has {len(strips.groups.get(group, []))} layers, shader table expects {count}')
    unknown = set(args.model) - {row['model'] for row in all_rows}
    if unknown:
        raise ValueError(f'unknown models: {sorted(unknown)}')
    metadata, selected, silhouettes, silhouette_rows, issues = [], [], [], [], []
    seen = set()
    for row in all_rows:
        full = desktop.cell(row['group'], row['layer'], row['slot'])
        small = phone.cell(row['group'], row['layer'], row['slot'])
        record = {**row, 'desktop': measure(full), 'phone': measure(small)}
        for size in ('desktop', 'phone'):
            if not record[size]['visible']:
                issues.append({'kind': 'empty_thresholded_sprite', 'sprite': row['index'], 'type': row['kind'], 'size': size})
        metadata.append(record)
        if row['kind'] == 'leafy':
            silhouettes.append(full); silhouette_rows.append(row)
        if args.model and row['model'] not in args.model:
            continue
        key = (row['kind'], row['model'], json.dumps(row['part'], sort_keys=True))
        if not args.all_turns and key in seen:
            continue
        seen.add(key)
        selected.append((row, full, small))
    args.out.mkdir(parents=True, exist_ok=True)
    for old in args.out.glob('*.png'):
        if re.fullmatch(r'(leafy|bare|model|snag)-\d+-(colour|grey)\.png', old.name):
            old.unlink()
    for kind in ('leafy', 'bare', 'model', 'snag'):
        subset = [item for item in selected if item[0]['kind'] == kind]
        for start in range(0, len(subset), PER_PAGE):
            for grey in (False, True):
                draw_page(subset[start:start + PER_PAGE], f'{kind}-{start // PER_PAGE + 1:02}', grey, args.out)
    memory = {'desktop': atlas(desktop), 'phone': atlas(phone)}
    changes, comparison = None, None
    if args.compare:
        before = read_json(args.compare)
        old = before['atlas']
        changes = {key: memory[key]['rgba8_all_mips_estimated_bytes'] - old[key]['rgba8_all_mips_estimated_bytes'] for key in memory}
        previous = {r['model'] for r in before['sprites'] if r['kind'] == 'leafy'}
        current = {r['model'] for r in metadata if r['kind'] == 'leafy'}
        comparison = {'added_leafy_models': sorted(current - previous), 'removed_leafy_models': sorted(previous - current),
                      'previous_counts': before['counts'], 'current_counts': {kind: sum(r['kind'] == kind for r in metadata) for kind in ('leafy', 'bare', 'model', 'snag')}}
    hashes = {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for path in
              (args.textures / 'strips.json', args.sprites, args.snags, args.table, args.snag_table)}
    paths = {path for strips in (desktop, phone) for layers in strips.groups.values() for path, _ in layers}
    strip_hashes = {str(path): hashlib.sha256(path.read_bytes()).hexdigest() for path in sorted(paths)}
    report = {'source': {'textures': str(args.textures), 'manifest': str(args.sprites), 'table': str(args.table), 'sha256': hashes, 'strips_sha256': strip_hashes},
              'note': 'Offline strip inspection: backgrounds are illustrative swatches; Pillow sampling and mip behavior differ from the live GPU. Atlas bytes estimate RGBA8 plus all mip levels, not physical GPU residency.',
              'atlas': memory, 'estimated_change_bytes': changes, 'comparison': comparison, 'counts': {kind: sum(r['kind'] == kind for r in metadata) for kind in ('leafy', 'bare', 'model', 'snag')},
              'silhouette_variety': variety(silhouette_rows, silhouettes), 'issues': issues, 'sprites': metadata}
    (args.out / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
    print(f"{args.out}: {len(metadata)} slots, {len(selected)} shown, {memory['desktop']['layers']} detail layers, {len(issues)} visibility issues")


if __name__ == '__main__':
    main()
