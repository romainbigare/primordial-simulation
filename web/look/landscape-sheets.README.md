# Landscape comparison sheets

From `web/`, after `npm run wasm` and `npm run build`, run:

    node look/landscape-sheets.mjs ../out/look/landscape-sheets 400

The optional arguments are the output directory and map side in CSS pixels. The script uses the picture tool's saved worlds, page hooks and settled captures. It needs Playwright and the graphics setup described in [README.md](README.md). `LOOK_DIST` can select a built page, and `PLAYWRIGHT` can select Playwright.

`landscapes-colour.png` and `landscapes-greyscale.png` show four named views each of the alpine lake, tropical cove, Highlands and dunes. Each row is one landscape; labels give the scene and metres per pixel. `zoom-colour.png` and `zoom-greyscale.png` show the same alpine lake centre at four scales, from 40 to 0.3 m/px. Greyscale uses the browser's grayscale filter on the captured pixels. Individual colour captures and `landscape-sheets.json` record scene coordinates, scale, waiting information and page errors. The scene definitions and world dates live in `scenes.json`.

The 40 m/px lake view is the far view. The four-scale sequence keeps the lake's centre fixed, so its closest views can show only water. The named island views are framed for a 400 px map; at 256 px they show a smaller area and crop the nominal island view.

A rerun in the same directory resumes successful captures when the built page, scene definitions, capture settings, saved-world hash and PNG hash match the manifest. Each successful capture is checkpointed; page errors stop the run and are kept in the manifest. Use a new directory when inputs change.

For views without herd badges, use `--unlabelled` and a separate output directory:

    node look/landscape-sheets.mjs ../out/look/landscape-unlabelled 400 --unlabelled

This uses the page's herd badge control. The scale bar is drawn into the map canvas and remains visible; sheet captions also remain. The option is included in the resume input hash.
