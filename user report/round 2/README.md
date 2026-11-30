# User report, round 2: what still looks or works wrong

I used the live app like a user. Tested commit: `3e93105` (main). No app code was changed.
Round 1 is one folder up (`../README.md`, commit `0b8735e`). This round checks the same app after many fixes.

**How I tested.** A real browser (Chromium, software drawing), a 1000 x 700 window, the real buttons and the mouse
(wheel zoom, drag to pan, hold to use the powers). I took about 420 screenshots. Zoom ladders went from 100 m/px
down to 0.02 m/px. As you asked, most ladders are on the **far north, north-east, south and south-west edges** (dry
ground, few trees). Pictures are in `photos/`. Tools I used are in `tools/`.

"m/px" means metres a pixel. Places are `x,y` in squares (1 square = 2 km, x east, y south).

## Worlds

| Name | How to make it | Date |
|---|---|---|
| A (the page's own world) | `target/fast/ew run --seed 1 --size 32 --band 20,65 --roster --fauna-year 52 --years 43 --snapshots-at 9.75,42.75 --out DIR` | file `snap_00042_09.bin.gz`, year 42, month 10 |
| B (young world) | the same run | file `snap_00009_09.bin.gz`, year 9, month 10 |
| C (other climate) | `target/fast/ew run --seed 7 --size 32 --band 0,40 --roster --fauna-year 52 --years 26 --snapshots-at 25.75 --out DIR` | file `snap_00025_09.bin.gz`, year 25, month 10 |

## How to repeat any picture

1. Build: `cd web && npm run wasm && npm run build`.
2. Easy way, one picture: `npm run look -- shot OUT.png --at X,Y --mpp M` (world A). For B and C add `--world FILE`.
3. User way: open `index.html?world=<URL of the snapshot>`. Put the point in the middle and zoom with the wheel.
   One wheel notch zooms about x0.64, so 40 m/px to 0.03 m/px is 16 notches.
4. My own way (a warm browser, many pictures): `tools/driver.mjs` + `tools/run.sh` + `tools/helpers.js`.
   Example: `./run.sh 'await H.open("A"); return await H.ladder("sw",6.5,21.5,[12,6,3,1.5,0.75,0.4,0.2,0.1,0.05,0.02])'`.
   The first picture of a page takes 1 to 2 minutes (shader making). The toast "gpu: the card has not finished a
   frame" comes from the software drawing. I did not count it as a bug.

## What works well (checked)

- **Colour is smooth.** In 15 very small zoom steps (4 m/px to 0.58 m/px, steps of about 15 %) the mean colour never
  jumped by more than 1 point of 255. See `photos/gradual_south_4_to_0.58m.jpg` and `gradual_north_4_to_0.58m.jpg`.
- **Zoom in then out gives the same picture.** I compared 6 pictures going in and coming out: mean difference 0.0 to 0.1 of 255.
- **Panning is clean.** 7 drags at 3 m/px: no holes, no half-drawn tiles (`pan_southwest_3m.jpg`).
- **Wheel zoom from 40 m/px to 0.03 m/px is smooth** and forest turns into single leaves (`wheel_northeast_40_to_0.03m.jpg`).
- **Water close up** (calm lake and sea at 0.4 to 0.02 m/px) looks very good. World C rivers at 3 m/px have white rapids.
- **Tools give feedback now.** Plants say "Trees: planted on 2.8 km². The ground is dry now. Many may die before the
  rain." Kinds have names. Fire shows a filling ring, flames and a burn scar (`tools_11_fire_2s_5s_after.jpg`).
  Raise land has a limit per stroke and says "This buried water under land. Undo brings it back."
  The Powers panel opens on Nature, not on "Human".

---

## Visual problems

### R2-V1. High: straight-edged rectangles of different tint on dry hills (tile seams)
- Where / when: world A year 42.
  - `15.5,15.2` at 12 m/px: right of the lake, 3 lighter rectangles on the hills. Picture: `photos/seam_lake_12m.jpg`.
  - `17.1,7.2` at 12 m/px (north coast): the right third of the view is a darker rectangle with a straight left edge. `photos/seam_north_12m.jpg`.
  - `11.7,26.5` at 12 m/px (south coast): a straight vertical line, left side red-brown, right side darker. `photos/seam_south_12m.jpg`.
- World C `12.8,22.5` at 12 m/px: a grid of 6 or more light and dark rectangles. `photos/seam_worldC_12m.jpg`.
- World B `17.1,7.2` at 12 m/px: a straight vertical band on the left. `photos/seam_worldB_12m.jpg`.
- See: each rectangle is about one square (1.8 to 2 km) wide. The edges are dead straight. They show at 12 m/px and 6 m/px, and fade by 3 m/px.
- How to repeat: `npm run look -- shot x.png --at 11.7,26.5 --mpp 12` (world A), or open the world and zoom with the wheel until the scale bar says about 1 km.

### R2-V2. High: dry ground and grass go blurry from 6 to 1 m/px, sharp again at 0.75 to 0.4 m/px
- Where: world A, south-west `6.5,21.5`; south coast `11.7,26.5`; north coast `17.1,7.2`.
- Steps: take 12, 6, 3, 1.5, 0.75, 0.4 m/px at the same point (or zoom with the wheel).
- See: at 6 to 1.5 m/px the ground is a soft smudge with no grain. Grass on the north coast is a smooth yellow cloud at 3 to 0.75 m/px. Texture comes back only at 0.75 to 0.4 m/px, so a user zooms into a blur and then it "wakes up".
- Numbers (sharpness = std of a Laplacian of the grey picture, bigger = sharper): south-west 12 m 8.2, 6 m 6.2, 3 m 6.1, 1.5 m 9.7, 0.75 m 12.0, 0.4 m 14.9, 0.1 m 20.1. South coast small steps: 3.5 m 9.6, 1.3 m 16.1.
- Pictures: `ladder_southwest_dry.jpg`, `ladder_south_coast.jpg`, `ladder_north_coast.jpg`, `gradual_south_4_to_0.58m.jpg`.

### R2-V3. High: flat grey or brown "puddles" with crisp edges on dry ground at 0.2 to 0.02 m/px
- Where: world A south-west `6.5,21.5` and south coast `11.7,26.5` (0.1, 0.05, 0.02 m/px). World C `12.8,22.5` (0.05, 0.02). World B `17.1,7.2` (0.75 to 0.02 m/px).
- See: smooth flat grey-brown shapes with a thin lighter lip. No sky reflection, no ripples. They sit on dry bare ground in a dry season and partly cover rocks. In world B they start as dark flat blobs at 0.75 m/px and become a smooth chocolate pond at 0.02 m/px.
- Pictures: `southwest_0.02m_grey_puddles.jpg`, `ladder_worldB_north.jpg`, `ladder_worldC_rivers.jpg`.
- Question for the owner: is this meant to be wet mud? If yes it needs the look of mud (shine, small cracks); if no it should not draw.

### R2-V4. Medium: black needle and spindle shapes on dry slopes
- Where: world A `6.5,21.5` at 6, 3, 1.5 m/px (hard black triangles on pale slopes). Pan test from `5.4,19.6` at 3 m/px: flat dark "fish" shapes (picture #5).
- See: hard-edged dark wedges, no texture, not like shade or plants.
- Pictures: `ladder_southwest_dry.jpg`, `pan_southwest_3m.jpg`, `tools_01_powers_panel.jpg` (6 m/px, background).

### R2-V5. Medium: dark "pepper" at 3 m/px, but other shapes at 0.75 m/px
- Where: world B `17.1,7.2`. At 3 m/px: black dusty clumps. At 0.75 m/px they are gone and flat beige-grey patches and green tree clumps show instead. The two views do not match.
- Picture: `ladder_worldB_north.jpg`. Same black-dust look on world A south-west at 3 m/px (`pan_southwest_3m.jpg` #5 and #6).

### R2-V6. Medium: grass carpet is flat and repeats; river banks have one-sided dark crescents
- Where: world A north coast `17.1,7.2` at 0.2 to 0.02 m/px.
- See: an even olive carpet with grey specks of the same size everywhere. A small river has dark crescents on one bank only (`photos/north_river_0.2m_zoomed.jpg`, a 2x zoom of the 0.2 m/px picture).
- Picture: `ladder_north_coast.jpg`.

### R2-V7. Medium: rivers look flat
- Where: world A north-east `28.9,12.4` at 2.7 to 0.44 m/px: a wide flat grey-green ribbon like a road, not water. World B stream `14.4,22.8` at 0.2 m/px: opaque bright cyan, no depth or ripples. Round 1 said the same (V7).
- Pictures: `northeast_sea_ovals_river_forest.jpg`, `ladder_worldB_stream.jpg`, `wheel_northeast_40_to_0.03m.jpg` #6 to #10.

### R2-V8. Medium: a chain of turquoise rings in the sea, and speckled lagoon at river mouths
- Where: world A north-east `28.9,12.4` at 25 to 10 m/px: 8 to 10 small pale rings in a line off the coast. At 4.2 to 1.7 m/px the river mouth is a white-blue lagoon with a speckled ring pattern.
- Picture: `northeast_sea_ovals_river_forest.jpg` (left part), `wheel_northeast_40_to_0.03m.jpg` #1 to #7. Round 1 had this as V10: not fixed.

### R2-V9. Low: neon lime-green dots in forest at 2.7 m/px
- Where: world A north-east, same place at 2.7 m/px. Bright dots that no other zoom level shows. Picture: `northeast_sea_ovals_river_forest.jpg` (middle).

### R2-V10. Medium: lake dug with the Lake tool: perfect circle, loose blue slivers, hairline ring
- Steps: world A, open Powers, Nature, Lake (depth 5 m, brush 600 m). Tap at `6.95,21.44` (6 m/px, window point 650,330).
- See: the lake is a perfect circle with a nice rim of spoil (good). But around the rim there are separate straight-edged flat blue slivers (north, east) at 6 to 1.5 m/px, and a thin blue hairline circle stays on the water at 1.5 and 0.75 m/px.
- Pictures: `tools_02_lake_before_after.jpg`, `tools_03_dug_lake_ladder.jpg`.
- The natural big lake is smooth at all zooms (`ladder_lake_middle.jpg`), but at 6 and 3 m/px a few thin lens shapes sit along its shore.

### R2-V11. Medium: new hill (Raise land) has a lighter rectangle and "fur" streaks
- Steps: after the lake, choose Raise land. Hold 1 s at window `250,420`, then 6 s at `450,520` (6 m/px at `6.95,21.44`). Zoom at `6.80,21.95`.
- See at 3 m/px: the hill is a pale rectangle with straight edges and hair-like streaks. At 0.05 and 0.02 m/px: dark brown flat lumps with grey halos. The second hold buried half of the dug lake; the message was clear.
- Pictures: `tools_05_raise_1s_and_6s.jpg`, `tools_06_new_hill_ladder.jpg`.

### R2-V12. Medium: Lower land leaves dark hairline rings around a big crater
- Steps: same place. Choose Lower land. Hold 3 s at window `700,300` (6 m/px at `11.7,26.2`). Then drag from `800,500` to `850,420` to `760,380`.
- See: a crater about 3 km wide, with a thin dark double line around it (one line has a straight piece), a small lone pond, and a light-grey blur inside. The drag made one round pit and one separate pond, not a trail.
- Pictures: `tools_07_lower_3s_and_scribble.jpg`, `tools_08_crater_outline_rings.jpg`.

### R2-V13. Medium: planting leaves a dark-brown stain, and everything dies in a few months
- Steps: world A `11.7,26.2`, 6 m/px. Plants (Trees, 600 m): drag `300,430` to `500,540`. Dry shrubs: `380,300` to `470,330`. Short grass: `250,250` to `330,220`. Tall grass: `400,600` to `520,620`.
- See at once: a large dark-brown area around the planted strips, with a straight edge along the top (`tools_10_more_kinds_dark_stain.jpg`). After pressing play for about 7 months (year 42 month 10 to year 43 month 5) no green is left. Black and orange patches cover the whole area (`tools_14_before_and_after_7_months.jpg`). The page did warn "Many may die before the rain", but a user reads it as "planting does not work".

### R2-V14. Low: burnt ground changes look abruptly
- Steps: Fire, hold 5 s at `380,420`. Zoom at `11.34,26.41` through 3, 1.5, 0.75, 0.3, 0.1, 0.03 m/px.
- See: a flat blue-slate area at 3 to 1.5 m/px, then speckled light grey on black at 0.75 m/px, then burnt trunks at 0.1 m/px. The slate colour does not look like ash.
- Picture: `tools_12_burn_shrub_tallgrass_ladders.jpg` (top two rows).

### R2-V15. Low: planted shrubs and tall grass at close zoom
- Planted shrubs at 0.3 m/px: a dead straight diagonal edge between green and red-brown soil. Trees' cast shadows read as dark scratches at 0.3 m/px (`tools_13_shrub_0.1m_zoomed.jpg` shows them clearly at 0.1 m/px: they look right there). Tall grass planted at `11.58,26.98` is almost invisible at 0.1 and 0.03 m/px: only flat brown soil.
- Picture: `tools_12_burn_shrub_tallgrass_ladders.jpg`.

---

## Tool problems

### R2-T1. Medium: wrong message with Lower land
- Steps: Raise land buries water (message shown). Pick Lower land and hold. The panel still says "This buried water under land. Undo brings it back." although Lower land buried nothing.
- Picture: `tools_07_lower_3s_and_scribble.jpg`.

### R2-T2. Medium: Lower land and drag
- A drag makes one pit and a separate pond, not a trail (see R2-V12). A user who drags expects a groove.

### R2-T3. Low: the tool list covers a third of a 1000 px window
- It is 350 px wide, and the brush circle goes under it. On a narrow desktop window it hides the map you want to edit. Click the tool's header to open or close it. `tools_04_tool_list_open.jpg`.

### R2-T4. Low: planted kinds are not easy to see afterwards
- See R2-V13 and R2-V15. There is no way to see "what I planted" later (no marker or layer).

### Checked and fine
Round 1 problems that are fixed: the Human tab first (T1), kinds without names (T4, now named), weak fire feedback (T6), Raise land without limit (T7).

## Not tested
Phone and pinch zoom, the Layers and Look panels, the middle of the island (forest and snow), the river mouth `29,14.4` of round 1 (V1), save and load. One of my own runs of the north-west of world C stopped early (two jobs used one page), so it has pictures only down to 0.2 m/px.
