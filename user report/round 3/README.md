# User report, round 3: playing the game like a normal gamer

I played the live page as a user. Tested commit: `449fe9a` (main). No app code was changed.
Rounds 1 and 2 are one folder up. This round looks at the same app again, and adds the god tools used in a messy way
(waves after waves, meteors, fire, floods, lakes, hills, planting).

**How I tested.** A real browser (Chromium, software drawing). A 1000 x 700 desktop window and a 390 x 844 phone window.
The real buttons and the real mouse: wheel zoom, drag to pan, hold to use a power. About 280 screenshots (zoom
ladders from 100 m/px down to 0.02 m/px, 6 gradual steps of about 15 %, real wheel zoom, pan drags, many pictures
during and after each god tool). Pictures are in `photos/`. My scripts are in `tools/`.

"m/px" means metres a pixel. Places are `x,y` in squares (1 square = 2 km, x east, y south).
Screen points like `(700,350)` are pixels in the 1000 x 700 window with the page controls visible.
The red toast "gpu: the card has not finished a frame" comes from the software drawing on my machine. I hid it and
did not count it as a bug. In a few early pictures it is still on the screen.

## Worlds

| Name | How to make it | Date |
|---|---|---|
| A (the page's own world) | `target/fast/ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 52 --years 43 --snapshots-at 9.75,42.75 --out DIR` | file `snap_00042_09.bin.gz`, year 42, month 10 |
| C (other climate) | `target/fast/ew run --seed 7 --size 32 --band 0,40 --roster --fauna-year 52 --years 26 --snapshots-at 25.75 --out DIR` | file `snap_00025_09.bin.gz`, year 25, month 10 |

## How to repeat any picture

1. Build: `cd web && npm run wasm && npm run build`.
2. Quick way, one picture of a place: `npm run look -- shot OUT.png --at X,Y --mpp M` (world A). For C add `--world FILE`.
3. User way: open `index.html?world=<URL of the snapshot>`. Put the point in the middle and zoom with the mouse wheel.
   One wheel notch zooms about x0.64. The scale bar at bottom left tells the zoom.
4. God tools (what a user does): top bar, **Powers**, then a tab (Nature or Destruction), then a tile. Hold or drag on the map.
5. My way (a warm browser, many pictures): `tools/driver.mjs` + `tools/run.sh` + `tools/*.js`. Example:
   `./run.sh 'await H.open("A"); await H.ladder("lakeS",18.96,19.8,[50,12,3,1,0.3,0.1,0.02])'`.
   `H.cam(x,y,mpp)` puts the camera. `H.hold(name,x,y,n,m)` holds the mouse and takes pictures. The first picture of a
   page takes 1 to 3 minutes (shader making).

## What works well (checked)

- **Zoom is smooth.** Colour did not jump by more than about 4 points of 255 between two steps in 8 ladders. The only
  bigger steps: lake water 0.3 to 0.15 m/px (-10, ripples start) and world C forest 1.5 to 0.6 m/px (-9). Wheel zoom from 1.5 m/px down to 0.013 m/px at a river follows the river, trees keep
  their kind and colour: `photos/sheet_wheelRiverNE.jpg`.
- **No flicker.** I took 5 pictures of a still view of forest, 1.5 s apart: they were identical to the pixel.
- **Panning is clean.** 7 drags at 3 m/px, no holes, no half-drawn tiles: `photos/sheet_pan.jpg`.
- **Lakes and sea are very good.** The natural lake is clean and smooth at every zoom (`photos/sheet_lakeS.jpg`).
  A dug lake fills at once and has a rim of spoil; its shallow edge at 0.1 m/px is believable
  (`photos/lakeDug_00000.1.jpg`).
- **Fire is thrilling.** Flames, smoke, embers, then a burn scar with black trunks at 0.15 m/px
  (`photos/sheet_fire1.jpg`, `photos/sheet_fireScar.jpg`).
- **A meteor makes a real crater** with a bright rim, dark floor, smoke column and burning ground
  (`photos/sheet_met1.jpg`).
- **Phone layout is clean** (`photos/phone_0overview.jpg`, `photos/phone_4list.jpg`).
- **Raise land can dam a river** and leaves ponds beside the new hill (`photos/sheet_raise1.jpg`). Nice.
- The page raised no error of its own in the whole session (only the software-drawing toast).

Overview of world A: ![](photos/first.jpg) Overview of world C: ![](photos/C_overview.jpg)

---

## Visual problems

### R3-V1. High: floods and waves leave big flat round grey discs, hard rim, no link to the land
- Where / when: world A, year 42 month 10.
- Steps:
  1. Set the camera at `16,16` at 40 m/px. Powers, tab Destruction, tile Tsunami (brush 1 km, height 25 m).
  2. Hold 3 s at screen `(350,450)`, then `(600,300)`, then `(500,550)`, then `(300,250)`. Wait 10 s.
  3. Look at 40 m/px, then at `18.84,20.52` at 12, 3, 1 m/px.
- See at 40 m/px: four round grey-brown discs, each about 3 km wide, with a clean circular edge. They lie over hills,
  forest and the lake. They do not follow low ground. A real flood would fill valleys, not round patches.
  The disc is where the brush was, but the wave comes from the sea, so the cause is not clear to a player.
- Smaller test: camera `18.96,19.8` at 12 m/px, Tsunami, hold 7 s at `(700,350)`. The wave comes from the east edge as a
  straight wall (good), then a brown mud sheet with a jagged edge fills the lake's south tip and the stream bed.
- Pictures: `photos/tsuMulti_final.jpg` (the discs), `photos/sheet_tsuMulti.jpg` (while it happens),
  `photos/tsu1_h1.jpg` (the wave), `photos/tsu1_r3.jpg` (the mud), `photos/sheet_tsu1.jpg`.

### R3-V2. High: a hard white rectangle cuts into the snow after a wave
- Where: world A, year 44 month 5 (I had played 1.6 years; the snow is the same at year 42).
- Steps: camera `16,15` at 50 m/px. Powers, Destruction, Meteor shower (600 m): hold 2 s at `(300,300)`, `(650,250)`,
  `(500,450)`. Then Tsunami: hold 2 s at `(400,500)` and at `(700,400)`.
- See: on the snow field the flood drew a bright white rectangle with dead-straight edges, beside a round grey disc. A
  meteor in the lake also left a pure white spike island in the water (`photos/mess_3.jpg`, `photos/mess_1.jpg`).

### R3-V3. Medium: mud after a flood looks like cloth, then blurs, then shows ruler-straight bands
- Where: world A `18.84,20.52` after the small tsunami test of R3-V1. Take 12, 3, 1, 0.3, 0.1, 0.03 m/px.
- See: 3 and 1 m/px: parallel diagonal streaks over the whole sheet, like fabric grain. 0.3 m/px: smooth soft brown
  with no grain (blurry). 0.1 m/px: water with ripples sits in two straight-edged bands, with hairline horizontal
  seams near the tree feet (`photos/tsuMud_00000.1.jpg`). Trees stand in it, trunks cut flat at the water line.
- Pictures: `photos/sheet_tsuMud.jpg`, `photos/tsuMud_0000001.jpg`, `photos/tsuMud_00000.3.jpg`.

### R3-V4. Medium: flood tool: flat beige pools with straight corners, charcoal drain lines, striped storm cloud
- Where: world C (year 25 month 10). Camera `22.9,16.4` at 12 m/px, Meteor shower, hold 5 s at the middle. Move the camera to
  `12.8,21.0` at 6 m/px, hold a second meteor 5 s. Then tile Flood (rain Violent, 600 m), hold 5 s at the middle.
- See: the storm cloud is bright and big (good). Its right edge and its shadow show horizontal hatching lines
  (`photos/flood1_h3.jpg`). After the rain the crater floor holds flat beige-grey pools with straight polygon edges and
  no water look (no blue, no shine), and the drain lines are thin dark charcoal strokes (`photos/flood1_r5.jpg`).
- Picture: `photos/sheet_flood1.jpg`.

### R3-V5. High: tree stands look like grid blocks with stair-step edges at 6 to 1.5 m/px
- Where / when: world A `26.2,14.4` (1.5 m/px) and `26.8,9.9`; world C `18.2,13.1` (3 and 1.5 m/px). Year 42 or 25.
- See: green and orange (A) or green and yellow (C) patches have straight sides and stair steps, like tiles. At 1.5 m/px
  in A it looks like a mosaic of blocks. Inside the C patches there is a honeycomb dot pattern. At 0.6 m/px and closer
  the same ground is real crowns, so the "tile look" is a far-view stand-in that shows too long.
- Pictures: `photos/riverNE_00001.5.jpg`, `photos/greenC_00001.5.jpg`, `photos/pan_01.jpg` (lower half), `photos/sheet_greenC.jpg`,
  `photos/sheet_riverNE.jpg`.

### R3-V6. Medium: crowns pop in around 0.9 m/px after a soft green smudge
- Where: world A `12.2,16.9`, camera steps of about 15 % from 3.0 m/px down to 0.5 m/px (`tools` `H.cam` in a loop).
- See: 3.0 to 1.1 m/px: green stands are soft smudges. At 0.96 to 0.82 m/px single round crowns appear at once. A sharpness
  number (mean Laplacian of grey) goes 29.8 (3 m) to 22.5 (0.69 m) as things get *softer* while zooming in.
  Colour stays smooth (about 1 to 3 points a step).
- Pictures: `photos/sheet_grad.jpg`, `photos/grad_06_1.13.jpg` (smudge), `photos/grad_08_0.82.jpg` (crowns).

### R3-V7. Medium: steep mountain ground turns into flat beige paper at 3 to 0.3 m/px
- Where: world A `10.1,11.2` (north-west mountains). Take 12, 6, 3, 1.5, 0.6 m/px.
- See: at 12 and 6 m/px a strong relief with ridges. At 1.5 m/px the whole view is a low-contrast beige sheet with
  faint scratches and a few dark specks. No rock, no slope. Looks like parchment.
- Pictures: `photos/sheet_mountNW.jpg`, `photos/mountNW_00001.5.jpg`.

### R3-V8. Medium: shrubs on dry ground are black pepper at 6 to 3 m/px, mostly gone at 1.5 m/px
- Where: world A `7.9,22.1` (south-west desert). Take 6, 3, 1.5, 1 m/px.
- See: at 3 m/px: many clusters of black dots on the pale ground. At 1.5 m/px most are gone, and at 1 m/px there are
  only a few. The same patches should keep their place.
- Pictures: `photos/desertSW_0000003.jpg`, `photos/desertSW_00001.5.jpg`, `photos/sheet_desertSW.jpg`.
  World C `5.8,14.2` at 0.3 and 0.15 m/px: flat dark blobs with crisp edges (`photos/plainC_00000.3.jpg`).

### R3-V9. Medium: rivers on dry plains are a perfectly even teal ribbon
- Where: world A `7.9,22.1` at 3, 1.5, 0.6 m/px; world C `12.8,21.0` at 6 to 0.6 m/px.
- See: same width, same colour, no bank, no wet edge, no green strip along it, no ripples. It looks drawn on the
  ground. At 0.6 m/px in C a bend has a better look, but it still has no bank detail.
- Pictures: `photos/desertSW_0000003.jpg`, `photos/desertSW_00001.5.jpg`, `photos/sheet_riverC2.jpg`.

### R3-V10. Medium: straight-edged rectangles of different tint (tile seams) are still there at 6 and 3 m/px
- Where: world C `5.8,14.2` (west coast), 6 and 3 m/px. A pale band and a red-brown block meet at straight right
  angles, each side about 1 square. They fade by 1.5 m/px. Same as round 2 (R2-V1).
- Pictures: `photos/plainC_0000006.jpg`, `photos/plainC_0000003.jpg`, `photos/sheet_plainC.jpg`.

### R3-V11. Low: a soft smooth green blob without grain on dry ground at 0.15 m/px
- Where: world C `18.2,13.1`, 0.15 m/px, bottom left: a blurred yellow-green cloud on grainy ground. It has no detail
  while everything around it is sharp. Picture: `photos/greenC_0000.15.jpg`.

### R3-V12. Medium: planted trees are invisible until 0.3 m/px, then dashes, then rows
- Where: world A, new hill near `7.1,22.4`. Powers, Nature, Plants, Trees (600 m). Drag from `(330,330)` to `(620,560)`
  at 3 m/px (sees 2.5 km^2 planted). Then take 3, 1, 0.3, 0.1, 0.03 m/px at `7.1,22.35`.
- See: at 3 and 1 m/px nothing shows. At 0.3 m/px the trees are dark short dashes in rows (a barcode). At 0.1 m/px
  they are small pale trees in a dead-straight orchard grid with long shadows. Only a few dozen trees for 2.5 km^2.
  The message ("ground is very dry now: most will die in a few months") is good.
- Pictures: `photos/sheet_plantNew.jpg`, `photos/plantNew_00000.3.jpg`, `photos/plantNew_00000.1.jpg`, `photos/sheet_plant1.jpg`.

### R3-V13. Low: the new hill has radial "fur" streaks and a dark smudge beside it
- Where: world A, after Raise land (600 m, hold 3 s at `(250,450)`, camera `7.9,22.1`, 6 m/px). Look at `7.15,22.4` at 3 m/px.
- See: a pale cone with thin hair-like streaks running down, and a big soft dark-brown smear on one side. Close up
  (0.3 to 0.03 m/px) the hill is plain gravel, with nothing grown. Pictures: `photos/hillNew_0000003.jpg`, `photos/sheet_hillNew.jpg`.

### R3-V14. Low: fire and meteor edges are pixel stairs at 12 m/px
- Where: world C, camera `22.9,16.4`, 12 m/px, after a meteor. The crater's pale rim, the burn edge and the glowing
  embers all have a blocky pixel-stair outline. Picture: `photos/met1_r4.jpg`.

### R3-V15. Low: odd round shapes
- A perfect little round pond sits on the stream below the lake's south tip: world A `18.47,20.83`, 12 m/px
  (`photos/tool_00_powers.jpg`, bottom left; also `photos/sheet_lakeS.jpg`, 12 m/px).
- Lake water gets darker by about 10 points between 0.3 and 0.15 m/px (`photos/sheet_lakeS.jpg`,
  `photos/lakeS_0000.15.jpg`). It is the ripples starting, but it is a visible step.

### R3-V16. Needs a second look: the forest did not change while the game played
- Where: world A `26.8,9.9` at 0.5 m/px. Press play (24 s a year) and take pictures every 2.5 s for 20 s.
- See: the clock went from year 42 month 10 to year 44 month 2, but the 8 pictures taken during play were identical to the
  pixel in the map area. After I paused, the same view was completely different (77 % of pixels changed): autumn orange
  had turned to pale winter tan (`photos/flick_base.jpg`, `photos/flick_after_settled.jpg`). It may be my software
  drawing (frames not presented while busy), so please check on a real card.

---

## Tool and usability problems

### R3-T1. Medium: half of the tool tiles and two whole tabs are "soon"
- Powers, Nature: Mountains, Rivers and Smooth land are greyed "Soon". Destruction: Volcano, Drought, Heatwave, Glacial
  times and Tornado & storm are "Soon". The tabs Animals and Human open a page that only says "come soon".
  A player taps six tiles that do nothing. Pictures: `photos/tool_00_powers.jpg`, `photos/tool_01_destruction.jpg`,
  `photos/tool_02_animals.jpg`.

### R3-T2. Low: the tool name is cut ("Meteor sho...") on a wide screen
- Pick Meteor shower. The title shows "Meteor sho..." with plenty of room (`photos/met1_r4.jpg`).

### R3-T3. Medium: the Tsunami brush does not say where the wave starts or where it ends
- The hint says "Waves roll in from the sea while you hold". With the brush far inland the wave comes from the screen edge
  and a grey disc appears under the brush. A player expects the wave to arrive at the brush (see R3-V1).
  Picture: `photos/tool_04_tsunami_picked.jpg`, `photos/sheet_tsu1.jpg`.

### R3-T4. Low: pressing the map with no tool does nothing and says nothing
- Open Powers, do not pick a tool, hold on the map for 9 s: no message, no ring. A one-line hint ("pick a tool first") would help.

### R3-T5. Low: planting feedback is far bigger than the result
- While dragging, a green sweep of 2.5 km^2 is shown. After you let go only a few dots remain (R3-V12). The sweep promises more
  than the page gives. Picture: `photos/sheet_plant1.jpg`.

### R3-T6. Low: on the phone, Powers takes three taps
- Powers, then "Pick a tool" (tap the name), then the tile. On the desktop the list opens at once. The hint "Tap the name
  to see the tools" is clear, but the first tap could open the list. Pictures: `photos/phone_4list.jpg`.

### R3-T7. Note: first picture at a new zoom takes very long on my software machine
- Not an app bug: the shader making takes 1 to 3 minutes at each new zoom range. On a real card it should not show.

## Priorities (what I would fix first for a clean, logical and engaging game)

1. R3-V1, R3-V2, R3-V3, R3-V4: one flood look that follows the ground. These are the most visible and look the most "stuck on".
2. R3-V5, R3-V6, R3-V10: the far-view stand-ins (blocks, smudge, tile seams) that show between 6 and 1 m/px.
3. R3-V12, R3-T5: planting must show what it planted, from the zoom you plant at.
4. R3-V7, R3-V8, R3-V9: dry ground, mountains and dry rivers at 3 to 0.3 m/px.
5. R3-T1, R3-T3: hide the "soon" tiles, say where the wave comes from.

## Not tested
Pinch zoom on a real phone, the Layers and Look panels in depth, Undo after several tools, play at high speed with tools,
saving and reopening a world, new worlds with other climates.

## More contact sheets
All ladders are in `photos/sheet_*.jpg` (lakeS, greenNE, riverNE, desertSW, mountNW, riverC1, greenC, riverC2, plainC,
lakeDug, hillNew, plantNew, tsuMud, fireScar, grad, pan, wheelRiverNE) and by tool (`sheet_tsu1`, `sheet_tsuMulti`,
`sheet_flood1`, `sheet_fire1`, `sheet_met1`, `sheet_raise1`, `sheet_plant1`, `sheet_mess`, `sheet_phone`, `sheet_tabs`).
Each tile of a ladder is labelled with its m/px. The ladder pictures at the top of the sheets are the far views.
