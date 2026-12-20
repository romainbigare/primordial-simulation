# Baked asset sheets

Inspect the existing texture strips and the tables the page actually reads, without opening the page or rebaking models:

```sh
python3 web/look/asset-sheet/sheet.py out/look/asset-sheets
python3 web/look/asset-sheet/sheet.py out/look/asset-sheets-after --compare out/look/asset-sheets/report.json
python3 web/look/asset-sheet/sheet.py out/look/asset-focused --model MODEL_NAME --all-turns
```

Pass `--textures`, `--sprites`, `--snags`, `--table`, and `--snag-table` for a different matched bake. The texture directory must contain `strips.json`, all named files and their `@256` variants. The tool checks strip dimensions, generated layer counts and table/manifest counts, and reports missing or empty alpha-tested sprites. A mismatch in source ordering that preserves all counts cannot be proven from the images alone; compare the input and strip SHA-256 hashes in the report with the bake inputs.

Each labeled card shows the real baked cell on snow, dark soil and normal-ground color swatches, desktop in the top row and phone in the bottom. The color and grayscale sheets are separate. The swatches are inspection backgrounds, not simulated terrain. Desktop uses the 512-side strips and phone the actual `@256` strips; Pillow then resizes each cell for the sheet. This is not a live render or an exact GPU mip/filter simulation. The tree strips have one sprite a layer; the models strips have four quarters per layer and then the trees' bare twins, found from `BARE_TABLE`; snags use their own layer and quarter tables.

`report.json` records each slot and source, generated width, height and fill metadata, desktop and phone alpha coverage, pixel bounding box, foot and horizontal offset. Height and width metadata describe the projected sprite within its cell, not a physical height in metres. Snags also carry their generated foot-height metadata. The silhouette comparison uses the first turn of each model and part, ignores the other rotations, fits binary alpha silhouettes to 64-pixel boxes with aspect preserved, and lists the most similar pairs by intersection-over-union. These numbers are inspection cues, not a judgment of visual quality or proof of distinct geometry.

`atlas` estimates the nominal uncompressed RGBA8 storage of all detail-array layers and mip levels at each side. It includes every group loaded by `web/src/detail.ts`. It is an allocation estimate, not physical GPU memory or a direct measurement of residency, staging, driver overhead, or peak memory. With `--compare`, the report gives the estimated byte difference and added/removed tree model names. Results and generated sheets belong under ignored `out/look` or a shared output folder, not in the repository.

Run the focused packing and rotation checks with:

```sh
python3 -m unittest discover -s web/look/asset-sheet -p 'test_*.py'
```
