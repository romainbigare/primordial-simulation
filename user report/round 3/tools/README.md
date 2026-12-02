Study aids for round 3, not part of the app. They need Playwright and the setup of `docs/workflow.md`.
Start the warm browser: `PORT=8899 PLAYWRIGHT=/opt/node22/lib/node_modules/playwright node driver.mjs`
(run from the repository root; it serves the saved worlds from `out/look/worlds/r3/{A,B,C}.bin.gz`).
Send code to it with `PORT=8899 ./run.sh '<js>'`. `init.js`, `helpers.js`, `h2.js` to `h4.js` add helpers
(`H.cam`, `H.ladder`, `H.wheelRun`, `H.panRun`, `H.hold`, `H.dragPath`, `H.snap`, `H.quick`); paste them in one call after `H.open`.
`mont.py` and `mont2.py` make contact sheets from a `shots/` folder.
