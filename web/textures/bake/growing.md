# Growing the models

The map uses the resulting pixels, coverage and sizes. The model code and its dependencies are offline only.
Each entry in `sprites.json` or `snags.json` with a `grown` field selects a module by its file stem.
Its `grow(model)` function returns meshes in metres, Y up, with the base on the ground.
A standing stem uses the origin for the centre of its foot. The camera, north-west light, framing, leaf brightness
and supersampling in `sprite.html` are shared with downloaded models. Leaf meshes are separate from wood.
The poplar sheds its leaves by hiding the leaf material for a second render in the same frame.
The page uses the resulting alpha for visible shape and shadows. Its stand controls scale, density and season.

## Inspect one model

Use Three.js 0.180 and Playwright in `web/textures/bake/node_modules`. Serve that folder as
`/render/` on loopback port 8835 with JavaScript MIME types for ES modules. For a full bake also serve the
source collection described in [the inventory](../SOURCES.md) as `/assets/`. With a system browser,
set `CHROMIUM` to the executable path. From this folder, with an empty output directory named `out`, run

```sh
node sprites.cjs sprites.json out spire_poplar basin_giant flag_pine
node sprites.cjs snags.json out split_spire fork_snag
node bake.cjs carpets.json out needles
```

Each selected sprite is a PNG. The row file in the output directory describes the most recent sprite command.
The needle recipe reads its side and seed from the carpet inventory and uses Python, Pillow and NumPy.

## Pack for use

For a complete atlas follow the strip commands in the inventory. Bake with all source models present and keep the
tables and pixels together. The height pass is required for stems standing in water. Never move a slot without
moving its matching table row, any bare twin and height record, and its set boundary.
For trunks and stumps, render all named inputs with `sprites.cjs snags.json`, then use `snags.py` to
measure the centre foot and prepare the charred bark. Keep the split filenames in `strips.json` in layer order.

Run `python3 sizes.py DIR` on the folder with the strips and their manifest. This builds 256, 128 and 64 pixel
levels with alpha-weighted colour and tree cutout coverage. The detail worker makes the smaller mip levels.
Register the source, rights, credit and modifications in `credits.json`. The page build checks them and generates
the **Landscape credits** page linked from **World**. Compare the [asset sheets](../../look/asset-sheet/README.md)
on snow, soil and ground, then inspect [standing plants in a real world](../../look/asset-audit-README.md).
