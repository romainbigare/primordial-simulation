# User report: a visual inventory of what is not right yet

Commit tested: `0b8735e`. No app code was changed. Pictures are in `photos/` (JPEG copies of the screenshots).
Places are `x,y` in squares (1 square = 2 km, x east, y south). "m/px" means metres per pixel.

## Worlds

| Name | How it is made |
|---|---|
| A "seed1" (the page's own world) | `ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 52 --years 43 --snapshots-at 9.75,42.75`, open the snapshot at 42.75 |
| B "young" | the same run, snapshot at 9.75 |
| C "seed7" | `ew run --seed 7 --size 32 --band 0,40 --roster --fauna-year 52 --years 26 --snapshots-at 25.75` |

## How to replicate

1. Build: `cd web && npm run build && npm run wasm`.
2. One picture of a place: `npm run look -- shot OUT.png --at X,Y --mpp M` (world A at 42.75).
   For worlds B and C add `--world FILE` (the snapshot).
3. As a user: open `index.html?world=<snapshot URL>`. Zoom with the mouse wheel on the place. The camera numbers below are the same places.
4. God tools: top bar, bolt icon (Powers), tab Nature (Plants, Raise land, Lower land, Lake brush) or tab Destruction (Fire). Hold or drag on the map.
5. The scripts I used (a warm browser you can send JavaScript to, a zoom-ladder helper and a contact-sheet maker) are in `tools/`. They need Playwright and the setup in `docs/workflow.md`. They are a study aid, not part of the app.

The test machine draws with software (llvmpipe). It is slow and shows "gpu: the card has not finished a frame" toasts. I did not count those as app bugs.

## What works well

- Colour is smooth from 100 m/px to 6 m/px in all 7 places.
- Zoom in then out gives the same picture again.
- Undo works well (it restored a lake and the ground after a huge mountain).
- Phone menu has labels and a clear "Hold to plant" button.
- Water at 0.2 m/px (ripples, gravel bars) looks very good.

Overview of world A: ![](photos/00_overview.jpg)

---

## Visual problems

### V1. High: forest disappears at 3 to 1.5 m/px, then returns dense
- Where: world A, river mouth `29,14.4`. When: year 42, month 10.
- Steps: take 6, 3, 1.5, 1.0, 0.75 m/px at that point.
- See: 6 m shows forest. 3 and 1.5 m show plain sand. 1.2 m starts to show trees. 1.0 m is dense autumn forest. Between 1.5 and 0.75 m the picture gets 35 points darker (red 186 to 142).
- Pictures: ![](photos/sheet_mouth.jpg) ![](photos/sheet_gmouth.jpg)

### V2. High: blurry green carpet at 3 to 1.4 m/px, then crowns pop in with new colour
- Where: world A, `20.8,17.6` (forest south-east of the big lake). Same at `25.6,14.3`.
- Steps: take 2.4, 1.5, 1.2, 1.0, 0.75 m/px.
- See: smooth blurry green cloud with a blocky outline at 2.4 to 1.5 m. Crowns appear at 1.4 to 1.0 m. Orange trees appear suddenly at 0.75 m (blue channel 48 to 35).
- Pictures: ![](photos/sheet_gforest.jpg) ![](photos/sheet_forest.jpg) ![](photos/sheet_river_east.jpg)

### V3. High: flat blobs with crisp edges and no texture (the owner's old complaint)
- Where: world A dry plain river `13.6,23.7` at 0.75 to 0.02 m/px (dark-green ovals, about 3 m long). World A `7.55,23.1` after 1 game year at 0.05 m/px (flat yellow pills). World C river B `25.1,20.7` at 0.02 m/px (flat brown patch, jagged edge). World B stream `14.4,22.8` at 0.1 m/px (flat green blobs).
- Pictures: ![](photos/river_south_000.05.jpg) ![](photos/sheet_stain.jpg) ![](photos/s7riverB_000.02.jpg) ![](photos/sheet_yStream.jpg)

### V4. High: dark-brown stain with hard straight edges around the new lake and the new hill
- Steps: world A. Powers, Nature, Lake brush. Tap at `8.28,23.34`. Press play for about 1 game year. Look at 12 and 3 m/px.
- See: a dark area about 3 km wide with a straight left edge and a straight top edge. A dark blob also grows on a raised hill.
- Pictures: ![](photos/fi_12_wider25.jpg) ![](photos/lo_00_before.jpg) ![](photos/sheet_stain.jpg)

### V5. Medium: green ground cover is gone at 0.3 m/px
- Where: world B `13.0,17.3`. Steps: compare 1.5, 1.0 and 0.3 m/px.
- See: many green clumps at 1.5 and 1.0 m. At 0.3 m the same ground is bare with a few trees.
- Picture: ![](photos/sheet_yGreen.jpg)

### V6. Medium: dead trunks look like huge flat brown planks
- Steps: world A. Plant Trees (brush 600 m) near `6.5,22.4`. Zoom to 0.1 then 0.04 m/px.
- See: many brown slabs about 4 m long between young trees.
- Pictures: ![](photos/planted_0000.1.jpg) ![](photos/sheet_planted.jpg)

### V7. Medium: rivers look drawn at 3 to 1.5 m/px, odd shapes at 0.2 m/px
- Where and see:
  - World A `25.645,14.248` at 3 to 1.5 m: flat dark-navy line.
  - World A `6.9,22.4` at 12 to 0.75 m: thin even cyan line.
  - World B stream at 0.1 to 0.02 m: flat bright cyan, no ripples.
  - World C river A `13.34,18.14` at 0.2 m: a straight teal bar with square ends crosses the river, a diagonal strip with pixel stairs runs along the bank, some bushes are thin vertical sticks.
- Pictures: ![](photos/sheet_riverfine.jpg) ![](photos/sheet_dryplain.jpg) ![](photos/sheet_yStream.jpg) ![](photos/s7riverA_0000.2.jpg)

### V8. Medium: riverbank at 0.02 m/px
- Where: world A `25.645,14.248`.
- See: tree bases like flat brown tents, a flat brown blob with a crisp edge, hard white foam chips, faint straight seams in the water.
- Picture: ![](photos/riverfine_000.02.jpg)

### V9. Medium: burnt ground and bare slopes at close zoom
- Burnt ground: world A `20.5,9.6` at 0.1 m/px: salt-and-pepper, and a beige tile with a square corner.
- Bare slopes: world A `18.7,12.8` at 0.75 to 0.2 m/px: smooth and blurry until pebbles appear at 0.1 m.
- Pictures: ![](photos/orange_0000.1.jpg) ![](photos/sheet_snow.jpg)

### V10. Low: odd shapes near the sea
- Where: world A `29,14.4` at 6 m/px. See: a line of pale-green ovals in the sea along the shore, small fan shapes on the beach.
- Picture: ![](photos/mouth_000006.jpg)

### V11. Low: lake water
- Calm lake at 0.02 m/px shows blurry white foam blobs (world A `15.5,15.2`). The dug lake is a brighter turquoise than the natural lake.
- Pictures: ![](photos/lakeshore_000.02.jpg) ![](photos/sheet_lakeedge.jpg)

### V12. Low: effects of Raise and Lower land
- Raise: cyan dashed streaks on the new hill at 0.1 to 0.03 m/px. Lower: a small pit with a white patch and a thin dark outline.
- A natural perfect ring exists on bare ground at about `10.4,24.5` (before any edit).
- Pictures: ![](photos/hill_000.03.jpg) ![](photos/sheet_lower.jpg) ![](photos/rs_04_after_undo.jpg)

---

## Tool and usability problems

### T1. Medium: the Powers panel
- First tab is Human, and it only says "come soon". Two hint texts say the same thing ("Tap a tool in the list" and "Pick a tool in the list."). On a wide screen the top-bar icons have no words.
- Picture: ![](photos/ui_01_powers.jpg)

### T2. Low: confusing names
- "Lakes (soon)" is in Create but the working "Lake brush" is in Edit. "Drought" is listed twice (Water and Climate).
- Picture: ![](photos/ui_sheet_menus.jpg)

### T3. Medium: the brush is hard to understand
- Size dots have no numbers (tooltip only). At close zoom the brush circle is bigger than the screen, so you only see a tiny dot.
- Steps: pick Plants, brush 150 m, zoom to 0.3 m/px at `6.9,22.7`, hover.
- Pictures: ![](photos/ui_z_09_0.063.jpg) ![](photos/cz_02_hover_0.3.jpg)

### T4. Medium: planting gives little feedback
- Kind picker is six pictures with no names. Short grass on dry bare ground (drag about 90 m at 0.3 m/px, brush 150 m) gave only a few sparse clumps, with no message of what was planted or why not.
- Pictures: ![](photos/cz_00_kindlist.jpg) ![](photos/cz_05_after_0.8.jpg)

### T5. Medium: planted trees vanish fast
- Steps: world A. Plant Trees on the dry plain (`6.9,22.4`, brush 600 m). Press play.
- See: within about 2 game months most of the stand is gone, even outside the fire ring. This may be real drought physics, but a user reads it as "planting does not work".
- Pictures: ![](photos/sheet_plant1.jpg) ![](photos/sheet_fire2.jpg)

### T6. Medium: Fire gives weak feedback
- Steps: pick Fire. Hold 5 s on planted trees.
- See: hint says "The ring fills", but I saw no fill at 2 s. After release only small char patches, no visible flames.
- Picture: ![](photos/sheet_fire1.jpg)

### T7. Medium: Raise land has no limit
- A 1 s hold makes a small cone. A hold of several minutes (my slow screenshot kept the button down) made a cone 4 km wide with a hard round edge and "lampshade" streaks. It buried the lake with no warning.
- Pictures: ![](photos/rs_03_after_settle.jpg) ![](photos/rs_05_hold1s_default600m.jpg)

## Not tested
Pinch zoom on a real phone, other plant kinds on wet ground, the Layers and Look panels.

## More contact sheets
All ladders: `photos/sheet_*.jpg` (lakeshore, river_east, river_south, snow, forest, dryplain, orange, mouth, riverfine, s7riverA, s7riverB, yStream, yGreen, yDry).
