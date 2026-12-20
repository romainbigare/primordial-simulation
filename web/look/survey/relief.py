"""Draw paired native-sample relief maps with shared elevation scale."""
import json
import sys
from pathlib import Path

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import colors
from matplotlib.lines import Line2D
import numpy as np

out = Path(sys.argv[1])
manifest = json.loads((out / 'manifest.json').read_text())
captures = {(x['seed'], x['size'], x['version']): x for x in manifest['captures']}
data = {}
for key, item in captures.items():
    data[key] = json.loads((out / item['file']).read_text())['relief']
# One height scale and contour interval across every case and both versions.
minimum = min(min(d['height_m']) for d in data.values())
maximum = max(max(d['height_m']) for d in data.values())
norm = colors.Normalize(vmin=minimum, vmax=maximum)
levels = np.arange(np.ceil(minimum / 250) * 250, maximum + 250, 250)


def draw(ax, d, title):
    w, h = d['across'], d['down']
    z = np.asarray(d['height_m']).reshape(h, w)
    area = np.asarray(d['row_area_m2'])
    # Native sample areas set the representative horizontal distance for hillshade.
    spacing = float(np.sqrt(np.mean(area)))
    dy, dx = np.gradient(z, spacing, spacing)
    light = np.array([-0.5, -0.5, 0.70710678])
    shade = np.clip((-dx * light[0] - dy * light[1] + light[2]) / np.sqrt(dx*dx + dy*dy + 1), 0, 1)
    rgba = plt.get_cmap('terrain')(norm(z))
    rgba[:, :, :3] *= (0.45 + 0.55 * shade[:, :, None])
    ax.imshow(rgba, origin='upper', interpolation='nearest')
    if len(levels):
        ax.contour(z, levels=levels, colors='black', linewidths=.23, alpha=.5, origin='upper')
    # Select the three largest finite basins by native sample area, not lake volume.
    pond = np.asarray(d['pond']).reshape(h, w)
    ranked = sorted(d['ponds'], key=lambda p: float((area[:, None] * (pond == p['id'])).sum()), reverse=True)[:3]
    target = d['to']; none = d['none']
    for p in ranked:
        k = p['pass']; path = []; seen = set()
        while k != none and 0 <= k < len(target) and k not in seen:
            seen.add(k); path.append((k % w, k // w)); k = target[k]
        if path:
            xy = np.asarray(path)
            ax.plot(xy[:, 0], xy[:, 1], color='#00e5ff', linewidth=.9)
            ax.plot(xy[0, 0], xy[0, 1], marker='*', color='#ff00bb', markersize=6, markeredgecolor='black', markeredgewidth=.35)
    ax.set_title(title, fontsize=10)
    ax.set_xticks([]); ax.set_yticks([])
    return spacing


for c in manifest['cases']:
    seed, size = c['seed'], c['size']
    fig, axes = plt.subplots(1, 2, figsize=(10, 6.5))
    fig.subplots_adjust(left=.04, right=.96, top=.9, bottom=.24, wspace=.12)
    spacings = []
    for ax, version in zip(axes, ['before', 'after']):
        spacings.append(draw(ax, data[(seed, size, version)], version))
    fig.suptitle(f'Highlands · seed {seed} · size {size} · band 20–65°', fontsize=12)
    color_ax = fig.add_axes([.24, .145, .52, .025])
    colorbar = fig.colorbar(plt.cm.ScalarMappable(norm=norm, cmap='terrain'), cax=color_ax, orientation='horizontal')
    colorbar.set_label('Native elevation (m); shaded by slope · contours every 250 m')
    fig.legend(handles=[Line2D([], [], color='#ff00bb', marker='*', linestyle='', markeredgecolor='black', label='Basin pass'), Line2D([], [], color='#00c5dc', label='Downstream sample path')], loc='lower center', bbox_to_anchor=(.5, .015), ncol=2, fontsize=8)
    fig.text(.5, .195, f'Approx. sample spacing: before {spacings[0]:.0f} m, after {spacings[1]:.0f} m; three largest basins by area', ha='center', fontsize=8)
    fig.savefig(out / f'relief-{seed}-{size}.png', dpi=140)
    plt.close(fig)

# An index, not a replacement for inspecting each full-resolution pair.
fig, axes = plt.subplots(4, 3, figsize=(15, 18), constrained_layout=True)
for ax, case in zip(axes.flat, manifest['cases']):
    ax.imshow(plt.imread(out / f"relief-{case['seed']}-{case['size']}.png"))
    ax.axis('off')
fig.savefig(out / 'relief-index.png', dpi=110)
plt.close(fig)
manifest['elevation_scale_m'] = [minimum, maximum]
manifest['contour_interval_m'] = 250
(out / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
