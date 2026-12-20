# Native relief comparisons

Build the same `landscape` survey with the `relief` mode in both source trees. From the repository root, run:

    node web/look/survey/relief.mjs BEFORE_BINARY AFTER_BINARY NEW_OUTPUT_DIR

The output directory must not exist. The runner invokes each binary once per case with one Rayon thread, then writes the raw native samples and provenance, one before/after PNG per case, and `relief-index.png`. It uses Python with NumPy and Matplotlib, not the page or a GPU. It selects only training seeds: 1, 3, 13, 19, 21, 9 and 24 at size 32 and 1, 3, 13, 19 and 21 at size 8, all Highlands at 20–65°. It does not run held-out seeds. This is an inspection selection, not a statistical sample.

Every panel uses the same elevation colour scale and 250 m contour spacing. The colours are darkened with slope-based hillshade, so read elevation from contours and the shared legend, not colour alone. Hillshade uses the square root of mean sample area as an approximate spacing; row areas vary with latitude. Magenta stars mark the actual pass samples of the three largest finite basins by native sample area. Cyan lines follow the native downstream links to a sink or the edge; these are terrain drainage paths, not observed flowing rivers. Basins are potential storage, not evidence of filled lakes. The data are native generated terrain, not a mature simulation or page rendering. All PNGs and raw JSON must be interpreted with the saved binary hashes and case parameters in `manifest.json`.

To reuse a prior run's before samples, pass its directory as the fourth argument. The runner checks the before binary hash, exact case arguments and every reused JSON hash; it only generates the after samples. It refuses a mismatch rather than silently regenerating a baseline.
