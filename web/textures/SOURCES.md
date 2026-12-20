# Where the page's textures come from

Every image here is CC0 (no rights reserved; free for any use) from Poly Haven (polyhaven.com), ambientCG (ambientcg.com) and Kenney (kenney.nl), but for the trees
rendered from PlantCatalog's models, which are CC BY 4.0 (credited below): the ground photographs resized and packed for
the page by hand, each with its large-scale light divided out (so its repeat does not show); the carpets and the sprites
rendered from 3D models by the tool in `bake/`. Each is a strip of 512 x 512 layers, top first, kept in files of at most
four layers (`ground.jpg`, `ground2.jpg`, ...; `bake/split.py`, `strips.json` names them), as a phone decodes a file whole.

## ground.jpg

| layer | asset (Poly Haven, unless named) | its side in the world |
|---|---|---|
| 0 | dry_river_pebbles (diffuse) | 2.0 m |
| 1 | aerial_rocks_02 (diffuse) | 50 m |
| 2 | brown_mud (diffuse) | 1.3 m |
| 3 | forest_leaves_02 (diffuse) | 3.0 m |
| 4 | damp_beach_sand (diffuse) | 2.0 m |
| 5 | coast_sand_02 (diffuse) | 15 m |
| 6 | brown_mud_02 (diffuse) | 1.3 m |
| 7 | ganges_river_pebbles (diffuse) | 2.2 m |
| 8 | river_small_rocks (diffuse) | 2.9 m |
| 9 | brown_mud_leaves_01 (diffuse) | 1.3 m |
| 10 | forest_leaves_03 (diffuse) | 2.3 m |
| 11 | dirt_floor (diffuse), https://polyhaven.com/a/dirt_floor | 2.07 m |
| 12 | mud_cracked_dry_riverbed_002 (diffuse), https://polyhaven.com/a/mud_cracked_dry_riverbed_002 | 2.0 m |
| 13 | mud_forest (diffuse), https://polyhaven.com/a/mud_forest | 2.35 m |
| 14 | ambientCG Ground094B (color), https://ambientcg.com/a/Ground094B: rippled sand with water in its troughs | 4.0 m |
| 15 | ambientCG Ground100 (color), https://ambientcg.com/a/Ground100: rippled silt | 3.0 m |
| 16 | ambientCG Ground083 (color), https://ambientcg.com/a/Ground083: mud under a film of algae | 2.0 m |
| 17 | low_tide_rocks (diffuse), https://polyhaven.com/a/low_tide_rocks: wet gravelly sand | 2.17 m |
| 18 | bark_brown_02 (diffuse, 2k), https://polyhaven.com/a/bark_brown_02: the bark of the felled trunks (snag.wgsl `felled_seen`), its moss's green taken back to 55 % of its colour; not laid as ground detail | 1.2 m |

Each is the 2k diffuse (ambientCG's: its 2K-JPG colour map) shrunk to 512 x 512, its light divided by itself blurred (a
Gaussian of 40 texels, wrapping round, so the layer still repeats) and scaled back to its mean. All are CC0
(polyhaven.com/license, ambientcg.com/license). ambientCG gives no size for layers 14 to 16: layers 14 and 15 are
laid with their ripples some 40 cm apart, as large as the larger ripples of a flat (current ripples lie 10 to 15 cm
apart), so they show at the map's nearest views (the Earth view's look); layer 16 is laid 2.0 m across, as its clods
and the stones on it are a few centimetres, as the other photographs' of mud.

## carpets.jpg

Tiles of ground cover rendered with three.js from Poly Haven's CC0 3D models (glTF, 1k textures) scattered over a ground
texture: the ground from straight above, each thing standing up half its height up the screen (the map's angled view),
lit from the north-west with shadows, each thing repeated across the tile's edges so the tile repeats; rendered at
1024 x 1024 and halved. The tool is in `bake/`: `fetch.sh assets` downloads what `carpets.json` names; with a folder
served at localhost:8835 holding `assets/` and `render/` (the files of `bake/` beside three.js 0.160 in `node_modules`),
`node bake.cjs carpets.json out` (with Playwright) renders each tile to `out/<name>.png`, and the strip is the tiles in the order of the
table below.

| layer | ground | models | side |
|---|---|---|---|
| 0 | leafy_grass | grass_medium_01, grass_medium_02, weed_plant_02, celandine_01, dandelion_01 | 1.5 m |
| 1 | dry_ground_01 | grass_medium_01 and grass_medium_02 dried in colour, namaqualand_stones_01 | 1.5 m |
| 2 | forest_leaves_02 | dry_branches_medium_01, bark_debris_01, fern_02, periwinkle_plant, celandine_01, stone_01 | 3 m |
| 3 | leaves_forest_ground | fern_02, periwinkle_plant, celandine_01, grass_medium_02, dry_branches_medium_01, bark_debris_01 | 3 m |
| 4 | dry_ground_rocks | namaqualand_stones_01, stone_01, dry grass_medium_01, dead_quiver_branch_01, weed_plant_02 | 3 m |
| 5 | mud_cracked_dry_03 | namaqualand_stones_01, dry grass_medium_01, dead_quiver_branch_01 | 3 m |
| 6 | coast_sand_01 | namaqualand_stones_01, stone_01, dry grass_medium_01 and _02, dead_quiver_branch_01, bark_debris_01, weed_plant_02 | 3 m |
| 7 | white ground with wind ripples (sums of waves) | none | 3 m |
| 8 | brown_mud | grass_medium_01 stretched twice as tall, some dried in colour, grass_medium_02 | 2 m |
| 9 | none (black) | flower_ursinia, dandelion_01: their petals alone, grey, all else black | 0.8 m |
| 10 | leafy_grass | short turf: grass_medium_02 and _01 small and dense, weed_plant_02, celandine_01 | 2 m |
| 11 | forest_ground_04 | tussocks: grass_medium_01 and _02 large, in clumps, with bare ground and stones between | 2 m |
| 12 | dry_ground_01 | layer 10 dried in colour | 2 m |
| 13 | dry_ground_rocks | layer 11 dried in colour | 2 m |

grass_medium_01's tall stems with seed heads (its meshes named `_ta…`) are left out of every tile.

## fire.jpg

Two 512 x 512 layers, made by `bake/fire.py` (`python3 -I bake/fire.py KENNEY_PNG_DIR burned_ground_01_diff_2k.jpg
fire.jpg`):

| layer | what | source | author | licence |
|---|---|---|---|---|
| 0 | four sprites, a quarter each, their density alone (grey times cover) on black, each fitted to its quarter with its foot on the bottom middle: two flame tongues (`flame_05`, `flame_06`), two puffs of smoke (`smoke_07`, `smoke_08`); the map's own flames, sparks and smoke are made in the shader, `shaders/lib/flame.wgsl`, from noise, and the Fire tool's tongues are baked in `src/god-fire.ts`; only `bake/god_fx.py` reads them | [Particle Pack 1.1](https://kenney.nl/assets/particle-pack), its `PNG (Transparent)` folder | Kenney Vleugels (kenney.nl) | CC0 1.0 |
| 1 | burnt ground: charred soil, ash, needles and grass stalks; 1 m across | [burned_ground_01](https://polyhaven.com/a/burned_ground_01) (diffuse, 2k), shrunk, its light divided out as `ground.jpg`'s | Rob Tuytel (Poly Haven) | CC0 1.0 |

## water.png

Two 512 x 512 layers that hold numbers, not colours (`web/src/detail.ts` `NUMBER_LAYERS`), each repeating, made by
`bake/water.py` (`python3 -I bake/water.py FOAM001_DIR FOAM002_DIR water.png`, the folders of the two 1K-JPG downloads
unpacked), then `bake/sizes.py` for its smaller sides. Drawn by `shaders/lib/tex.wgsl` (`waves_read`, `foam_read`).

| layer | what | source | licence |
|---|---|---|---|
| 0 | a sea of small waves: red and green its slope east and south, blue the light it focuses on a bed (its caustics); laid 8 m and 2.5 m across | made by `bake/water.py` from a wave spectrum (no download) | CC0 (made here) |
| 1 | sea foam's lace, two of them made even over 0..1 (red, green), and the foam's light over its mean, halved (blue); laid 6 m across | ambientCG [Foam001](https://ambientcg.com/a/Foam001) (opacity and colour maps) and [Foam002](https://ambientcg.com/a/Foam002) (opacity map), 1K-JPG, shrunk to 512 | CC0 1.0 (ambientcg.com/license) |

## surge.png

Three 512 x 512 layers, each repeating, that go with `water.png` in the Tsunami tool's waves (`web/src/brush-wave.ts`,
`shaders/wave.wgsl`), made by `bake/surge.py` (`python3 -I bake/surge.py FOAM001_DIR FOAM003_DIR wood_chip_path_diff_1k.jpg surge.png`,
the folders of the two 1K-JPG downloads unpacked), then `bake/sizes.py` for its smaller sides. Layers 0 and 1 hold numbers
(as `water.png`'s); layer 2 holds colours.

| layer | what | source | licence |
|---|---|---|---|
| 0 | a third sea foam: its lace made even over 0..1 (red), its relief, the normal's east and south (green, blue); laid 4.5 times as large as the first foam, in turn | ambientCG [Foam003](https://ambientcg.com/a/Foam003) (opacity and NormalGL maps), 1K-JPG, shrunk to 512 | CC0 1.0 (ambientcg.com/license) |
| 1 | the relief of `water.png`'s foam: Foam001's normal, east and south (red, green); and Foam003's light over its mean, halved (blue) | ambientCG [Foam001](https://ambientcg.com/a/Foam001) (NormalGL map) and Foam003 (colour map), 1K-JPG, shrunk to 512 | CC0 1.0 |
| 2 | what a muddy flood carries: flecks of bark and wood in earth, its large-scale light divided out as `ground.jpg`'s and its mean light set to 0.25 (linear); 3 m across | Poly Haven [wood_chip_path](https://polyhaven.com/a/wood_chip_path) (diffuse, 1k) | CC0 1.0 (polyhaven.com/license) |

## snags.png

512 x 512 layers, the trunks each a whole layer and the stumps each a quarter of one, each a sprite with its cover,
rendered by `bake/sprite.html` as the trees are (`node sprites.cjs snags.json OUT burned_tree_photogrammetry
burned_trunk_lassen old_burned_tree`, the models downloaded by hand into `assets/sketchfab/<the model's id>/`) and packed by `bake/snags.py`
(`python3 -I bake/snags.py OUT snags.png ../shaders/lib/snag_sprites.wgsl`, which writes the sprites' table with each sprite's
width and foot row too, keeps each one's largest piece alone, without the chips and the scraps of ground of the scan,
and sharpens each once): six sides of a charred standing trunk and ten charred stumps (one model from six sides,
cut 0.3 of its height above its foot, one from four sides, cut 0.35, so the ground they were scanned on is left out), each with its light scaled to a mean of 0.06 (linear) and its darkest lifted by 0.006: burnt bark in the sun
reads charcoal grey, as light as the bare trees' bark. Each licensed under CC BY 4.0
(http://creativecommons.org/licenses/by/4.0/); the sprites are rendered from them (changed: lit, cut at the ground,
shrunk, sharpened, their light scaled). Drawn by `shaders/lib/snag.wgsl` among the plants' marks, with the bare twins of the trees of models.png.

| sprite | model | author | licence |
|---|---|---|---|
| `burned_tree_photogrammetry` | [Burned Tree Photogrammetry](https://sketchfab.com/3d-models/burned-tree-photogrammetry-1dc8bcac00e2433eb645e6c837a8d5b7) | [gino.demurtas](https://sketchfab.com/gino.demurtas) | CC BY 4.0 |
| `burned_trunk_lassen` | [Burned tree trunk - Lassen Volcano Park](https://sketchfab.com/3d-models/burned-tree-trunk-lassen-volcano-park-82f510d9e012414d9aa980bf944efc93) | [David Antalek](https://sketchfab.com/David.Antalek) | CC BY 4.0 |
| `old_burned_tree` | [Old burned tree](https://sketchfab.com/3d-models/old-burned-tree-f15f10996647483185a04926a33758e6) | [Igor Denisov](https://sketchfab.com/Digor) | CC BY 4.0 |

## animals/ (packs)

The single animals the map draws among the plants (`shaders/lib/herd_marks.wgsl`): each rendered by `bake/animals.cjs` with
the plants' camera and light (`bake/sprite.html`: an orthographic camera looking north and 35 degrees down, lit by the sky and
the sun from the north-west) from a 3D model downloaded from Sketchfab (sketchfab.com) under CC0 or CC BY 4.0; the models
themselves are not kept in the repository. An animal's cells are its poses, each in five headings (north, north-east,
east, south-east, south; the three to the west are those mirrored), the frames of a pose before its headings:
standing; head down (grazing, drinking, eating a kill: for a grazer three frames, the head in the grass and two more lifted a third and two thirds of the way up, a round the page plays with the standing pose as the head right up; a taker at its kill has one); walking (`CYCLE_MOST` frames, 8, the first the pose nearest standing: `nearestStanding`); running (4 frames);
lying; and dead (the standing pose rolled onto its side). A pose is made one of three ways. From a clip of the model (`stand`,
`graze`, `walk`, `run`, `lie`, `dead`: the clip's frames, a cycle's evenly spaced over its length, `inplace` for a clip
that travels). From the model's standing frame with its skeleton's bones turned (a grazer's `cycle` lists its three head-down frames, each with its own clip time `t` or the share `by` of the turns of its bones and of its bend that is kept; `bones`: `sprite.html` `turned`; `bend`
bends the front of a model with no skeleton down, `bent`). Or, for a model with no clips, from its mesh alone: `stride`
swings its legs about their hips in turn (`strided`: two or four legs, a walk or a bound, `deg` of swing, `lift` of foot,
a `centre` guard where the legs meet the body; `bobbed`: its body rises and falls twice a stride by `dip` of its height and its head nods `nod` degrees) and `fold` folds them under it for lying (`folded`). A model whose materials are specular-glossiness
(KHR_materials_pbrSpecularGlossiness, which three.js no longer reads) is first made metal-rough with the diffuse map as its
colour map (`bake/sg2mr.py`, run on the model's GLB download); `leave` names the materials (a donkey's saddle) a model is baked without. A pose a model has none of is the
pose the page draws instead (`pose_drawn` in `animals.wgsl`: a run is a walk, any other is the standing pose). A cell is kept as its box: the texels its cover fills with 2 clear texels about them, on the corner of a multiple of 4 of its frame (every cell of an animal is in one frame, at one scale, its foot on one point). Each animal is baked in packs, `base` (stand, head down, walk, lie, dead) and `run` (the run; the page loads it when a chase begins, and draws the walk until then), at sizes of 48, 96, 192 or 384 texels along the body (the smallest that gives one texel a device pixel at 0.01 m a device pixel: `largestSize`; the cells are rendered once at that size and halved in light to the others). A file `animals/<name>-<pack>-<size>.png` is one image 1024 wide with the cells shelved in it, and a private chunk `anBx` holding the table (the frame's side, then for each cell its corner, size and place in the frame); `animals.json` holds each animal's sizes and the cells of its packs, and the page keeps them in one array on the card with a lookup texture (`web/src/animal-store.ts`, `cell_box` in `animals.wgsl`). The colour is kept premultiplied by the cover, in light, as the sRGB byte of it (so the sampler's mix at an edge is the cover's share of the colour: no dark fringe), the colour of an edge texel first that of the solid texels beside it; the page's worker makes the 3 mip levels of it as it is (`detail-worker.ts` `photoMips`). Where a sprite is stretched the shader makes its cover's step as steep as a pixel (`animal_texel`). The list `bake/animals.json` names each animal (the library's name, `web/src/animal-form.ts`),
its model's file, title, author, licence and source, and its real length.
`node bake/animals.cjs bake/animals.json MODELS OUT` writes `animals/*.png`, `strips.json`, `animals.json` (`textures/`) and
`animals.wgsl` (`shaders/lib/`) to OUT; `python3 -I bake/icons.py OUT` the icons. An entry of the list is a
glTF or GLB model (`file`, `forward`, the clips and `stride`, `fold`, `bones` and `bend` of its poses) with `name`, `title`, `author`, `licence`, `source`
and `length_m`, the animal's real length from nose to rump.

`python3 -I bake/icons.py .` cuts `animal-icons.png` from these sprites: each animal standing, seen from the side, one
cell of 96 texels a side in a row, which the page draws on the herds' badges and the Animals panel's cards.

| animal | model | author | licence | length |
|---|---|---|---|---|
| tortoise | [Tortoise Realistic Stylized Animal Character](https://sketchfab.com/3d-models/tortoise-realistic-stylized-animal-character-f113a5c650364565aa4bc03d7312abc5) | Pigcraft | CC BY 4.0 | 0.35 m |
| squirrel | [Curious Squirrel](https://sketchfab.com/3d-models/curious-squirrel-0b5e2372910c4bd18e5c2fe2f1ee0b4c) | iRahulRajput | CC BY 4.0 | 0.4 m |
| rabbit | [Hare (animated)](https://sketchfab.com/3d-models/948938cd237d49a9868662213fa05543) (a hare, hopping as the rabbit's walk) | bluekiwi.dog | CC BY 4.0 | 0.45 m |
| wolf | [Grey Wolf Rebuilt](https://sketchfab.com/3d-models/grey-wolf-rebuilt-c0fd1738fa31413b906e2914f5a332b9) | kenchoo | CC BY 4.0 | 1.4 m |
| hyena | [Elder Spotted Hyena (Crocuta) - Sculpted, Furry](https://sketchfab.com/3d-models/elder-spotted-hyena-crocuta-sculpted-furry-dc49d898720f4b1297d7ee22452c9452) | Animal Animator | CC BY 4.0 | 1.3 m |
| gazelle | [Pronghorn Animated Cel Shading 3D Model](https://sketchfab.com/3d-models/f2f60199a0614a438cd8c0432c1b3b8d) (a pronghorn, an antelope, as the gazelle; its materials made metal-rough) | WildMesh_3D | CC BY 4.0 | 1.1 m |
| roe_deer | [Realistic Animated Doe 3D Model](https://sketchfab.com/3d-models/b6172618aa304473a4cf7b9246c0a218) (its materials made metal-rough; one model for the three deer, each at its own length) | WildMesh_3D | CC BY 4.0 | 1.2 m |
| fallow_deer | as roe_deer | WildMesh_3D | CC BY 4.0 | 1.5 m |
| white_tail | as roe_deer | WildMesh_3D | CC BY 4.0 | 1.7 m |
| red_deer | [Realistic Animated Elk 3D Model](https://sketchfab.com/3d-models/787834f9caa2474d9f1814b807c072d7) (its materials made metal and rough) | WildMesh_3D | CC BY 4.0 | 2.1 m |
| ibex | [Alpine ibex Goat 3D Model](https://sketchfab.com/3d-models/alpine-ibex-goat-3d-model-ae0234e8def04ddd807040e6618d105f) | iRahulRajput | CC BY 4.0 | 1.3 m |
| boar | [Bristled Wild Boar 🐗 3D Model Free](https://sketchfab.com/3d-models/bristled-wild-boar-3d-model-free-1c243598b9e54606a0bf1d8f5bf0a8b1) | iRahulRajput | CC BY 4.0 | 1.5 m |
| bison | [Bison buffalo](https://sketchfab.com/3d-models/bison-buffalo-317d538305cc4b3e993489edd9d52277) | iRahulRajput | CC BY 4.0 | 3.0 m |
| wildebeest | [Wildebeest](https://sketchfab.com/3d-models/wildebeest-f01175538f7b4ffe8e2648d772e94c5c) | hendrikReyneke | CC BY 4.0 | 2.1 m |
| horse | [Akhal-Teke Stallion — Rigged & Animated 3D Model](https://sketchfab.com/3d-models/akhal-teke-stallion-rigged-animated-3d-model-3d6e93ffd4154c308ee2e35cfde3bc42) | Animal Animator | CC BY 4.0 | 2.4 m |
| grizzly | [Realistic Animated Bear 3D Model](https://sketchfab.com/3d-models/bffc3c87d2d148ff8533e1cc8a11c9f1) (its materials made metal-rough) | WildMesh_3D | CC BY 4.0 | 2.0 m |
| tiger | [Siberian Tiger - Rigged, Animated, Fur (Amur)](https://sketchfab.com/3d-models/siberian-tiger-rigged-animated-fur-amur-860f119b7a9f485096136789eedee908) | Animal Animator | CC BY 4.0 | 2.5 m |
| ostrich | [Ostrich](https://sketchfab.com/3d-models/878b929ac77e4af7a5cb068c1a06ee50) | kenchoo | CC BY 4.0 | 1.6 m |
| giraffe | [Reticulated Giraffe - Rigged & Animated](https://sketchfab.com/3d-models/reticulated-giraffe-rigged-animated-b8a7cf34d2614b8c93e76d5300f9aaaa) | Animal Animator | CC BY 4.0 | 3.2 m |
| elephant | [African Elephant Bull - Rigged & Animated](https://sketchfab.com/3d-models/african-elephant-bull-rigged-animated-436483857ce84c77bd0f6c76fb3d4d2d) | Animal Animator | CC BY 4.0 | 4.5 m |
| red_fox | [Red Fox Standing Pose Realistic](https://sketchfab.com/3d-models/red-fox-standing-pose-realistic-3278bddb17024f3287aa374cc1e9f6f6) (a still pose: it stands and turns, as the wolf does) | s8819296 | CC BY 4.0 | 1.0 m (with its tail) |
| lizard | [Lizard](https://sketchfab.com/3d-models/cf3ea8020d334756836b71359f3e5766) | LostModels2025 | CC BY 4.0 | 0.2 m |
| monitor | as lizard (a larger lizard, a monitor, at its own length) | LostModels2025 | CC BY 4.0 | 0.9 m |
| mouse | [Field Mouse](https://sketchfab.com/3d-models/f201c715687141378159e4ba1285c9f7) | meewn | CC BY 4.0 | 0.1 m |

The domestic types, the animals people kept for milk, meat, work and eggs (they are drawn as any other animal of the
library, by their kind's genes):

| animal | model | author | licence | length |
|---|---|---|---|---|
| sheep | [Woolly Sheep](https://sketchfab.com/3d-models/woolly-sheep-354e7259470048ab9b29933978c0176c) | iRahulRajput | CC BY 4.0 | 1.2 m |
| cow | [Realistic Holstein Cow - Game Ready Asset](https://sketchfab.com/3d-models/realistic-holstein-cow-game-ready-asset-0bd2f1c0c79a4b5b9d36e67f0f700c5e) | 3Dima | CC BY 4.0 | 2.3 m |
| goat | [Realistic Domestic Goat - Curved Horns](https://sketchfab.com/3d-models/f67b3514cb834587ace458ec37c59c1e) | Pigcraft | CC BY 4.0 | 1.1 m |
| pig | [Domestic Pig - male](https://sketchfab.com/3d-models/3abdf13ff0c341078526d4a4a79560f5) (its colour made lighter) | Noa Seller | CC BY 4.0 | 1.5 m |
| donkey | [Realistic Animated Donkey 3D Model](https://sketchfab.com/3d-models/2b4086035df94d9e88fd0f18d34b3872) (its materials made metal and rough, its saddle hidden) | WildMesh_3D | CC BY 4.0 | 1.5 m |
| chicken | [Realistic Brown Chicken Hen - Game Ready Asset](https://sketchfab.com/3d-models/realistic-brown-chicken-hen-game-ready-asset-43f9097171404f3cadce8b5fea33ce95) | 3Dima | CC BY 4.0 | 0.4 m |

## trees.png, models.png and the sprites' table

The two coconut palms in `trees26.png` are original meshes made by `bake/coconut.mjs`. The `coconut` field in
`bake/sprites.json` selects a trunk and frond pattern. The two forms face opposite ways and use the same
camera, lighting, cutout and leaf calibration as the other trees. To render them alone with the bake server
running, use `node sprites.cjs sprites.json out coconut_01 coconut_02` in `bake/`.

Other sprites rendered from Poly Haven's CC0 3D models (glTF, 1k textures) and from Sketchfab's CC0 and CC BY 4.0 models
(PlantCatalog's and the water's edge models below: glTF, or FBX at its finest level of detail) with three.js by `bake/sprite.html`: an
orthographic camera looking north and 35 degrees down, lit by the sky and by the sun from the north-west, matte, no
shadows, on a clear background; each sprite fills its cell but for a 64th of its side, its foot two texels above the
cell's bottom middle, rendered at twice the cell's side and shrunk. `trees.png` and `trees2.png` hold the trees one to
a 512 x 512 layer; `models.png` the rest four to a layer. `bake/sprites.json` names each model, its parts (its nodes), the sides it
is seen from (turns about the vertical), how much of its foot is cut off (the patch of ground some trees stand on), and
whether it is set down on the face it rests on (the face of its convex hull nearest its centre of weight: the rocks)
and how far it is sunk into the ground (a fifth of its height, cut off at the ground line), whether it is stood as a
clump (the reeds, cattails and sedges: a scanned stem stood several times about one foot, each copy turned, shrunk to
between 0.6 and its whole size and set off from the foot, by a fixed draw), which of its materials are
its leaves (a tree that sheds gets a bare twin: rendered again in the same frame with its leaves hidden, at half the
side, four to a layer after the models' own sprites), and the mean lightness its
leaves are scaled to (texels whose green stands out, as the page tells leaves: the models'
leaves differ several times in lightness as the files have them), and the sets the page draws from; a model with a
`file` is read from that file under `assets/` (the Sketchfab models, downloaded by hand from the links below into
`assets/sketchfab/<the model's id>/`: a glTF model's `scene.gltf` (or `scene.glb`), an FBX model's finest level, `source/..._LOD0.fbx`,
each with its textures). The models that stand in water (`height`: the bald cypress, the mangrove, the reeds, cattails and
rushes) are rendered once more in the same frame with each texel's height over the ground as a share of the sprite's
height for its grey (held to 1), at half a tree's side, four to a 512 x 512 layer of `heights.png`; with them the
bake writes `heights.wgsl` (`web/shaders/lib/heights.wgsl`): which sprites have heights, and of each the height of its
stem's foot (the middle of its model's box on the ground) over its lowest point. The mangrove is cut at 0.09 of its
height: its prop roots end in the ground there, and only a few root tips reach lower. With the files fetched (`fetch.sh assets` also downloads the Poly Haven models `sprites.json`
names) and served as for the carpets, `node sprites.cjs sprites.json out` writes the strips, `out/models.png` and
`out/trees.png`, each split into more files of whole layers (`trees2.png`, ...) where one would be over 12 MB (the bake
tool's `STRIP_BYTES`: the owner's page host takes no file over 15 MB), `out/strips.json`, the strips' files in their
layers' order (`web/textures/strips.json`, which the page is built with), and `out/sprites.wgsl`, the table the page reads (`web/shaders/lib/sprites.wgsl`: each set's first sprite and count, each
sprite's width, height, mean cover and mean leaf lightness) with the heights' strip and table; `node sprites.cjs
sprites.json out <model>...` writes those models' sprites alone, to compare; `node sprites.cjs sprites.json out
--heights` the heights alone.

| strip | sprites (sets) |
|---|---|
| trees.png, trees2.png | round: island_tree_01, island_tree_02 each from three sides, northern_red_oak_5 from two, red_horse_chestnut_16 and _24, dwarf_red_horse_chestnut_17; umbrella: jacaranda_tree from three sides, african_continental_baobab_1, _15 and _5; quiver: quiver_tree_01 and joshua_tree_19 each from two sides; lobed: black_poplar_50, common_fig_tree_11 and _30 each from two sides; column: lombardy_poplar_55 from two sides, black_poplar_25; conifers: norway_spruce_17, _18 and _23, engelmann_spruce_17 and _3, black_spruce_10, mountain_hemlock_21 and _23, fir_tree_01's first two trees; young spruces: fir_sapling_medium's three, black_spruce_16 from two sides; pines: pine_tree_01's three; young pines: pine_sapling_medium's two and pine_sapling_small's three; palms: date_palm_16 and _28, california_fan_palm_22, mexican_fan_palm_3, canary_island_date_palm_21, mediterranean_fan_palm_19; young palms (a wide crown on a short trunk): mediterranean_fan_palm_1, canary_island_date_palm_31, california_fan_palm_21, canary_island_date_palm_26, california_fan_palm_11; ferns: male_fern_20. The broad-leaved trees, the baobabs and quiver_tree_01 have bare twins (their leaves hidden); cypresses (flared feet): great_bald_cypress from two sides; mangroves (propped feet): red_mangrove from two sides |
| models.png | shrub_02's four shrubs; rocks: boulder_01 from three sides, namaqualand_boulder_02, _03 and _05 each from two; wood: dead_tree_trunk, dead_tree_trunk_02 from two sides; dead bushes: wild_rooibos_bush's first four; grass tufts: grass_medium_01's meshes 0, 10, 1, 6, 7, 9 and grass_medium_02's 2, 4; bushes: searsia_lucida's 0, 2, 3, 4, 5, othonna_cerarioides's 0, 1, 2, 4, 5 and didelta_spinosa's largest; shore rocks: rock_moss_set_02's meshes 0, 1, 2, 3, 4, 6, rock_moss_set_01's 0 and 2, rock_09, namaqualand_boulder_04 and _06; driftwood: dead_quiver_branch_01 and _02, dry_branches_medium_01's three, pine_fallen_trunk_02 and _01 and mossy_old_log each from two sides; reeds: reed_plants's five stems each stood as a clump of 9, 12, 7, 10 and 8; cattails: cattail's stem stood as clumps of 6 and 11, cattail_clusters from one side; rushes: cattail's two leaf tufts (meshes 11, 14) each stood 4 times, carex_dispalata's two stems each stood 8 times, carex_maximowiczii's stem stood 14 times; pads: water_lily's floating leaf (meshes 33 to 37) from three sides, cut at its stalk; a pad's flower: water_lily's flower (meshes 6 to 23) cut at its stalk; patches of pads: lily_pads's mesh 2 from two sides, cut at its stalks; cobbles: rocks_pack_5's meshes 4, 6, 8, 10, 12, 16, 18, 22, 32, 34, 40, 42, rock_scan_11 and rock_scan_12; then the trees' bare twins |

The trees' strips end with these sets, in order (the tables of `sprites.wgsl` give their places): acacia (flat_top_acacia
from two sides), succulent (saguaro_cactus_27 and _15 from two sides), bamboo (bamboo_clump and bamboo_tree from two
sides), birch (birch_oguzokk from two sides, birch_grove_5, _6 and _1, with bare twins), rainforest (kapok_tree and chinese_banyan from two sides),
cordyline (cabbage_tree_18 and _47 from two sides, spineless_yucca_28 and _18) and cycad (japanese_sago_palm_25 and _21 from two sides) and young column (the young poplars: lombardy_poplar_51 and _46, _16 from two sides, _1, with bare twins). The
models' strips end with heath (rosemary_willow_81 from two sides), steppe (beaked_yucca_22 and _12), cactus
(golden_barrel_cactus_16) and candelabra_tree_2 from two sides.

The trees from PlantCatalog's models (author PlantCatalog, https://sketchfab.com/PlantCatalog), each licensed under CC
BY 4.0 (http://creativecommons.org/licenses/by/4.0/); the sprites are rendered from them (changed: lit, cut at the
ground, shrunk, their leaves' lightness scaled):

| sprite | model |
|---|---|
| `northern_red_oak_5` | [Realistic HD Northern red oak (5/138)](https://sketchfab.com/3d-models/realistic-hd-northern-red-oak-5138-06474083fabe4e0f88e40848ea7aa8f9) |
| `red_horse_chestnut_16` | [Realistic HD Red horse chestnut (16/30)](https://sketchfab.com/3d-models/realistic-hd-red-horse-chestnut-1630-bc56ed3eb15948c6b61c75eff557eac7) |
| `red_horse_chestnut_24` | [Realistic HD Red horse chestnut (24/30)](https://sketchfab.com/3d-models/realistic-hd-red-horse-chestnut-2430-578463dffe1e45cbb99c529886ca17c7) |
| `dwarf_red_horse_chestnut_17` | [Realistic HD Dwarf red horse chestnut (17/20)](https://sketchfab.com/3d-models/realistic-hd-dwarf-red-horse-chestnut-1720-0f38b4d5eb934fa49829a841c68ee7a5) |
| `african_continental_baobab_1` | [Realistic HD African continental baobab (1/20)](https://sketchfab.com/3d-models/realistic-hd-african-continental-baobab-120-d42e970e89ce43f9b06cfef4d466eb7f) |
| `african_continental_baobab_15` | [Realistic HD African continental baobab (15/20)](https://sketchfab.com/3d-models/realistic-hd-african-continental-baobab-1520-f76b402dbdfb4d4b873fba9ea38f507d) |
| `african_continental_baobab_5` | [Realistic HD African continental baobab (5/20)](https://sketchfab.com/3d-models/realistic-hd-african-continental-baobab-520-d3c3363a23704d92a4368974cad63c5a) |
| `joshua_tree_19` | [Realistic HD Joshua tree (19/30)](https://sketchfab.com/3d-models/realistic-hd-joshua-tree-1930-7198687a6a9645e38e33108cbb4c71dc) |
| `black_poplar_50` | [Realistic HD Black poplar (50/105)](https://sketchfab.com/3d-models/realistic-hd-black-poplar-50105-562a96bc020e49c68f1f001dbe585cab) |
| `common_fig_tree_11` | [Realistic HD Common fig tree (11/30)](https://sketchfab.com/3d-models/realistic-hd-common-fig-tree-1130-bcbde4dd01264c6e82954f9acc9fe40e) |
| `common_fig_tree_30` | [Realistic HD Common fig tree (30/30)](https://sketchfab.com/3d-models/realistic-hd-common-fig-tree-3030-2e6b64be3c6a466eb6b86591d9ef2ebc) |
| `lombardy_poplar_55` | [Realistic HD Lombardy poplar (55/75)](https://sketchfab.com/3d-models/realistic-hd-lombardy-poplar-5575-1884f92a179a408ca472e6a2f6469497) |
| `black_poplar_25` | [Realistic HD Black poplar (25/105)](https://sketchfab.com/3d-models/realistic-hd-black-poplar-25105-a927d7f2dd6a41fa855e93dcfd6fdb96) |
| `lombardy_poplar_51` | [Realistic HD Lombardy poplar (51/75)](https://sketchfab.com/3d-models/realistic-hd-lombardy-poplar-5175-9b84401d0bc741a79f509ef6dfb0a143) |
| `lombardy_poplar_46` | [Realistic HD Lombardy poplar (46/75)](https://sketchfab.com/3d-models/realistic-hd-lombardy-poplar-4675-45ade9904ac746669a2ad5edad6b3bc9) |
| `lombardy_poplar_16` | [Realistic HD Lombardy poplar (16/75)](https://sketchfab.com/3d-models/realistic-hd-lombardy-poplar-1675-df487c1ace6f4b8e9808499cca68ac60) |
| `lombardy_poplar_1` | [Realistic HD Lombardy poplar (1/75)](https://sketchfab.com/3d-models/realistic-hd-lombardy-poplar-175-9a7f3416eacd47c3b731bf171c4ae5db) |
| `norway_spruce_17` | [Realistic HD Norway spruce (17/43)](https://sketchfab.com/3d-models/realistic-hd-norway-spruce-1743-652321a0e80c4bb3a36dbe6c9542e3cb) |
| `norway_spruce_18` | [Realistic HD Norway spruce (18/43)](https://sketchfab.com/3d-models/realistic-hd-norway-spruce-1843-9391e9fda97f4efa98e075442291a17b) |
| `norway_spruce_23` | [Realistic HD Norway spruce (23/43)](https://sketchfab.com/3d-models/realistic-hd-norway-spruce-2343-facebfa5baf84c4aafc1141745570714) |
| `engelmann_spruce_17` | [Realistic HD Engelmann spruce (17/43)](https://sketchfab.com/3d-models/realistic-hd-engelmann-spruce-1743-e9b6fb45fb1b4227982231f62d00684e) |
| `engelmann_spruce_3` | [Realistic HD Engelmann spruce (3/43)](https://sketchfab.com/3d-models/realistic-hd-engelmann-spruce-343-70e6fc24f73146a0866a87fccd168076) |
| `black_spruce_10` | [Realistic HD Black spruce (10/38)](https://sketchfab.com/3d-models/realistic-hd-black-spruce-1038-32e73f7c100e44768370b12bff737d34) |
| `mountain_hemlock_21` | [Realistic HD Mountain hemlock (21/43)](https://sketchfab.com/3d-models/realistic-hd-mountain-hemlock-2143-225cd2dfbf7d4163bc3a062a0c0623aa) |
| `mountain_hemlock_23` | [Realistic HD Mountain hemlock (23/43)](https://sketchfab.com/3d-models/realistic-hd-mountain-hemlock-2343-9b77f3c62f764602a76efae67704eb71) |
| `black_spruce_16` | [Realistic HD Black spruce (16/38)](https://sketchfab.com/3d-models/realistic-hd-black-spruce-1638-a9d79680963d44c3acf025e172c5bbec) |
| `date_palm_16` | [Realistic HD Date palm (16/78)](https://sketchfab.com/3d-models/realistic-hd-date-palm-1678-2f34e3f54bef40eb8d94ca6507c2f822) |
| `date_palm_28` | [Realistic HD Date palm (28/78)](https://sketchfab.com/3d-models/realistic-hd-date-palm-2878-52c8a8dc801c4c3492992e0a3f32efc1) |
| `california_fan_palm_22` | [Realistic HD California fan palm (22/25)](https://sketchfab.com/3d-models/realistic-hd-california-fan-palm-2225-5492bd27db734608bb41409efeba238c) |
| `mexican_fan_palm_3` | [Realistic HD Mexican fan palm (3/10)](https://sketchfab.com/3d-models/realistic-hd-mexican-fan-palm-310-5591dc5028ef466db828a962d4780a87) |
| `canary_island_date_palm_21` | [Realistic HD Canary Island date palm (21/40)](https://sketchfab.com/3d-models/realistic-hd-canary-island-date-palm-2140-7eac1bcdfe984bf8ba3fcd2430854a67) |
| `mediterranean_fan_palm_19` | [Realistic HD Mediterranean fan palm (19/30)](https://sketchfab.com/3d-models/realistic-hd-mediterranean-fan-palm-1930-db1b8aa7f06b499f9de68460de1eea6b) |
| `mediterranean_fan_palm_1` | [Realistic HD Mediterranean fan palm (1/30)](https://sketchfab.com/3d-models/realistic-hd-mediterranean-fan-palm-130-093ea16cae024efa828b00b472061864) |
| `canary_island_date_palm_31` | [Realistic HD Canary Island date palm (31/40)](https://sketchfab.com/3d-models/realistic-hd-canary-island-date-palm-3140-622ffb9dc2904166a1b6f58de6cee854) |
| `california_fan_palm_21` | [Realistic HD California fan palm (21/25)](https://sketchfab.com/3d-models/realistic-hd-california-fan-palm-2125-5ced84f2ddce4902b75e379febddba05) |
| `canary_island_date_palm_26` | [Realistic HD Canary Island date palm (26/40)](https://sketchfab.com/3d-models/realistic-hd-canary-island-date-palm-2640-4e7b4ac7b9e04b5fb2370abe683e8223) |
| `california_fan_palm_11` | [Realistic HD California fan palm (11/25)](https://sketchfab.com/3d-models/realistic-hd-california-fan-palm-1125-475bdeaeff984bc8a161ea81a1a33fe8) |
| `male_fern_20` | [Realistic HD Male fern (20/50)](https://sketchfab.com/3d-models/realistic-hd-male-fern-2050-9da5a089892d480fa3d2add186ce4f03) |

The water's edge and the swamp trees from these Sketchfab models, each licensed under CC BY 4.0
(http://creativecommons.org/licenses/by/4.0/) or given to the public domain under CC0 1.0
(http://creativecommons.org/publicdomain/zero/1.0/); the sprites are rendered from them (changed: lit, cut at the ground,
shrunk, stood as clumps, their leaves' lightness scaled):

| sprite | model | author | licence |
|---|---|---|---|
| `reed_plants` | [Reed Plants Pack](https://sketchfab.com/3d-models/reed-plants-pack-bc77ea5218e44f2dbc23b2a4aef0c898) | [Nicholas-3D](https://sketchfab.com/Nicholas01) | CC BY 4.0 |
| `cattail` | [Рогоз (Cattail)](https://sketchfab.com/3d-models/cattail-00cf5598ba274050b784b8a4beb00f03) | [Hakujin](https://sketchfab.com/hakujin) | CC BY 4.0 |
| `cattail_clusters` | [Cattail Clusters](https://sketchfab.com/3d-models/cattail-clusters-7a37d2dafc88414a8cb22eca27b1414c) | [kirbinator505_](https://sketchfab.com/kirbinator505_) | CC BY 4.0 |
| `carex_dispalata` | [CC0 カサスゲ Kasa-sge Sedge, Carex dispalata](https://sketchfab.com/3d-models/cc0-kasa-sge-sedge-carex-dispalata-79f4b32c824c45be8e3f668d18062cdf) | [ffish.asia / floraZia.com](https://sketchfab.com/ffishAsia-and-floraZia) | CC0 1.0 |
| `carex_maximowiczii` | [CC0 ゴウソ Maximowicz's Sedge, Carex maximowiczii](https://sketchfab.com/3d-models/cc0-maximowiczs-sedge-carex-maximowiczii-5737d74736ab440cb5b87f1c23ff96ff) | [ffish.asia / floraZia.com](https://sketchfab.com/ffishAsia-and-floraZia) | CC0 1.0 |
| `water_lily` | [CC0 スイレン Water Lily, Nymphaea cv.](https://sketchfab.com/3d-models/cc0-water-lily-nymphaea-cv-e7830f486a0248b6b894f3e7a63b8c16) | [ffish.asia / floraZia.com](https://sketchfab.com/ffishAsia-and-floraZia) | CC0 1.0 |
| `lily_pads` | [Lily Pads](https://sketchfab.com/3d-models/lily-pads-a732c7e7de0d43b8bf498b53fc163831) | [kirbinator505_](https://sketchfab.com/kirbinator505_) | CC BY 4.0 |
| `rocks_pack_5` | [Rocks - Pack 5](https://sketchfab.com/3d-models/rocks-pack-5-3b55666b3b8e41a3a72d94a1d5a76072) | [Loïc Norgeot](https://sketchfab.com/norgeotloic) | CC BY 4.0 |
| `rock_scan_11` | [Rock Scan - 11](https://sketchfab.com/3d-models/rock-scan-11-6195afc03d5f4c539273aa24873ef808) | [Loïc Norgeot](https://sketchfab.com/norgeotloic) | CC BY 4.0 |
| `rock_scan_12` | [Rock Scan - 12](https://sketchfab.com/3d-models/rock-scan-12-462ba9c87ce1445191899a6b74f4203c) | [Loïc Norgeot](https://sketchfab.com/norgeotloic) | CC BY 4.0 |
| `pine_fallen_trunk_02` | [Pine Tree Fallen Trunk Scan 02](https://sketchfab.com/3d-models/pine-tree-fallen-trunk-scan-02-f5ad948275cd4d13ba3ce2040b72ed47) | [Per's Scan Collection](https://sketchfab.com/perz_scans) | CC BY 4.0 |
| `pine_fallen_trunk_01` | [Pine Tree Fallen Trunk Scan 01](https://sketchfab.com/3d-models/pine-tree-fallen-trunk-scan-01-eca72dd7e85941eb8ecb9907df8aa560) | [Per's Scan Collection](https://sketchfab.com/perz_scans) | CC BY 4.0 |
| `mossy_old_log` | [Mossy old tree log](https://sketchfab.com/3d-models/mossy-old-tree-log-c65a00ca4a174653beb4c59cb42b9143) | [Julian Malik](https://sketchfab.com/julianmalik) | CC BY 4.0 |
| `great_bald_cypress` | [Great Bald Cypress](https://sketchfab.com/3d-models/great-bald-cypress-dca97787b1b24fd8a0fb6bb536e383e3) | [BaptisteBerard](https://sketchfab.com/BaptisteBerard) | CC BY 4.0 |
| `red_mangrove` | [red-mangrove-tree](https://sketchfab.com/3d-models/red-mangrove-tree-e806105d83bc440499495e62bb010f7a) | [ingdearco](https://sketchfab.com/ingdearco), published by [SAVIA_Colombia](https://sketchfab.com/Minambiente_Col) | CC BY 4.0 |


The dry, thin-leaved, rainforest and birch plants from these Sketchfab models, each licensed under CC BY 4.0
(http://creativecommons.org/licenses/by/4.0/); the sprites are rendered from them (changed: lit, cut at the ground,
shrunk, their leaves' lightness scaled; the birch's bare twin is rendered with its leaves hidden). The kapok and the banyan
come as glTF with the `KHR_materials_pbrSpecularGlossiness` extension, which three.js does not read: `bake/sg2mr.py IN.glb OUT.glb`
rewrites their materials as metal-roughness (the diffuse texture becomes the base colour) and saves them as `scene_mr.glb`.

| sprite | model | author | licence |
|---|---|---|---|
| `flat_top_acacia` | [Acacia](https://sketchfab.com/3d-models/acacia-1290bc3b4b104996874a1667765778a1) | [Aziz.Sisi.Akafomo](https://sketchfab.com/Aziz.Sisi.Akafomo) | CC BY 4.0 |
| `saguaro_cactus_27` | [Realistic HD Saguaro cactus (27/30)](https://sketchfab.com/3d-models/realistic-hd-saguaro-cactus-2730-124202937a8c45e091f3af365446a087) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `saguaro_cactus_15` | [Realistic HD Saguaro cactus (15/30)](https://sketchfab.com/3d-models/realistic-hd-saguaro-cactus-1530-fb499e4ae4c749f58a9f10f60e38cf1a) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `bamboo_clump` | [Bamboo](https://sketchfab.com/3d-models/bamboo-b2e6f889630e4ab593376a151836a3e1) | [arthur](https://sketchfab.com/arthur_mf) | CC BY 4.0 |
| `bamboo_tree` | [bamboo tree](https://sketchfab.com/3d-models/bamboo-tree-d0161434cf6844a8bc6eaeb0c0692ed0) | [tojamerlin](https://sketchfab.com/tojamerlin) | CC BY 4.0 |
| `birch_oguzokk` | [birch tree](https://sketchfab.com/3d-models/birch-tree-0a6ec5aac8164dc1969a8253df782fe3) | [Oguzokk](https://sketchfab.com/Oguzokk) | CC BY 4.0 |
| `birch_grove_5` | [Gt 016 Birch 05](https://sketchfab.com/3d-models/gt-016-birch-05-c80ae9f38332487fb6f96eb87e5d75f8) | [ztrztr3](https://sketchfab.com/ztrztr3) | CC BY 4.0 |
| `birch_grove_6` | [Gt 016 Birch 06](https://sketchfab.com/3d-models/gt-016-birch-06-004401bcd30e42d2a6c65788d4818ada) | [ztrztr3](https://sketchfab.com/ztrztr3) | CC BY 4.0 |
| `birch_grove_1` | [Gt 016 Birch 01](https://sketchfab.com/3d-models/gt-016-birch-01-57070f9908c3436fa7af78ee041bd9eb) | [ztrztr3](https://sketchfab.com/ztrztr3) | CC BY 4.0 |
| `kapok_tree` | [Ceiba Pentandra Tree](https://sketchfab.com/3d-models/ceiba-pentandra-tree-9142b8f06e384f1c9554c9b10da79d2a) | [Valery.Li](https://sketchfab.com/Valery.Li) | CC BY 4.0 |
| `chinese_banyan` | [Chinese Banyan (Ficus Microcarpa)](https://sketchfab.com/3d-models/chinese-banyan-ficus-microcarpa-2a0dbcdf8f5d48f5ad79987c7a8170ce) | [Valery.Li](https://sketchfab.com/Valery.Li) | CC BY 4.0 |
| `cabbage_tree_18` | [Realistic HD Cabbage tree (18/50)](https://sketchfab.com/3d-models/realistic-hd-cabbage-tree-1850-3d22d3ed01ad4f589b3bfcbcae294407) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `cabbage_tree_47` | [Realistic HD Cabbage tree (47/50)](https://sketchfab.com/3d-models/realistic-hd-cabbage-tree-4750-2e641d5c51d84a558a6b3a995786fdc2) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `spineless_yucca_28` | [Realistic HD Spineless yucca (28/30)](https://sketchfab.com/3d-models/realistic-hd-spineless-yucca-2830-4c979638fb514601ba1207814d1e54c8) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `spineless_yucca_18` | [Realistic HD Spineless yucca (18/30)](https://sketchfab.com/3d-models/realistic-hd-spineless-yucca-1830-f49744bc463a4d14a52a24ae40a5d051) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `japanese_sago_palm_25` | [Realistic HD Japanese sago palm (25/40)](https://sketchfab.com/3d-models/realistic-hd-japanese-sago-palm-2540-8d88fe258469404d993f836b4220a3e8) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `japanese_sago_palm_21` | [Realistic HD Japanese sago palm (21/40)](https://sketchfab.com/3d-models/realistic-hd-japanese-sago-palm-2140-cd2160f544654d5fa73c8b176c3f2d6b) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `rosemary_willow_81` | [Realistic HD Rosemary willow (81/99)](https://sketchfab.com/3d-models/realistic-hd-rosemary-willow-8199-04165be20ed94ae1b28c5793fe5180de) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `beaked_yucca_22` | [Realistic HD Beaked yucca (22/30)](https://sketchfab.com/3d-models/realistic-hd-beaked-yucca-2230-1a0da8faf2c54e65a1d8eb39151b914e) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `beaked_yucca_12` | [Realistic HD Beaked yucca (12/30)](https://sketchfab.com/3d-models/realistic-hd-beaked-yucca-1230-06576dfa424443108ab4c8b1cf48f8e2) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `golden_barrel_cactus_16` | [Realistic HD Golden barrel cactus (16/30)](https://sketchfab.com/3d-models/realistic-hd-golden-barrel-cactus-1630-027019be54544182a7d4b15fb04e9819) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |
| `candelabra_tree_2` | [Realistic HD Candelabra tree (2/40)](https://sketchfab.com/3d-models/realistic-hd-candelabra-tree-240-1ff5da588f5e4f1c8ba545d3d50ba034) | [PlantCatalog](https://sketchfab.com/PlantCatalog) | CC BY 4.0 |

## boot.webp, boot.json

The boot of the Stomp tool: "Wolverine Work Boot" by inciprocal (CC BY 4.0, https://sketchfab.com/3d-models/wolverine-work-boot-25a1d798e17e44dfa9a1e96ec9dbadbf), with a denim leg of Poly Haven's denim_fabric (CC0). Two poses of the side view (the toe east, the toe west), flat, lit from the north-west, each at 0.05 m a texel for a 30 m sole, the leg running off the top; `bake/boot.html` and `bake/boot_render.js` (three.js) render a pose, `bake/boot_pose.cjs` takes the poses, and `bake/boot.py` packs them into the atlas and its table; the model's files (`boot/boot.gltf` and its maps) are the download's.

## clods.webp, clods.json

The flying clods of the Stomp and Flick tools and the dust of their rain: 10 lumps of torn turf and soil crumbs, each at 8 tumble angles, and 6 dust puffs, in one atlas. The lumps are 3D shapes (three.js, `bake/clods.html`, `bake/clods_render.js`, `bake/clods.cjs`) that carry the grass of Poly Haven's `sparse_grass` (Amal Kumar, CC0) and the soil of its `dirt_aerial_02` (Rob Tuytel, CC0), with roots and blades as tubes, lit from the north-west at the map's camera. `bake/clods.py` packs the renders and draws the dust puffs (numpy noise, no photograph). The two photographs are fetched by `bake/god_fetch.sh`.

## god/

The pictures of god mode's tools (`god/<name>@480.jpg`, 480 x 270, drawn at 960 x 540 and shrunk; the plant kinds
`god/kind-<name>@160.jpg`, 160 x 120, drawn at 320 x 240): small scenes seen from above as the map is, looking north and some 50
degrees down, lit by a warm sun from the north-west, with a darker edge. Each is made by `bake/god.py`: a height field
shaped by noise and carved by rain (Beyer 2015), painted with the textures below and the game's own layers, the page's
sprites stood on it with their shadows, rendered by ray marching (`bake/god_render.py`), then smoke, flames, glow,
rain and heat shimmer laid over it (`bake/god_fx.py`) from the fire layer's sprites. `bake/god.json` names, for each
picture, its scene, its random seed and the textures and sprites it uses. `bake/god_fetch.sh DL [name...]` downloads what
god.json names (with names, only what those pictures need); `python3 -I bake/god.py DL OUT [name...]` writes the pictures to OUT (a few minutes for all).

The game's layers they use (sources and credits above): `ground.jpg` layers 5, 6, 7, 9, 11, 12, 13, 14, 16; `carpets.jpg`
layers 0, 3, 4, 5, 8, 9, 10, 11, 13; `fire.jpg` both layers; the sprites of `trees.png`, `models.png` and their
bare twins, the charred trunks of `snags.png`, and the animals of `animals/` (the deer and the wolf of Stomp and Flick, in any
pose), which keep their models' licences (CC0 or CC BY 4.0, credited above). The downloads, each from Poly Haven under CC0 1.0 (polyhaven.com/license), the textures' 2k diffuse (and of
aerial_rocks_02 its relief), the skies' tone-mapped JPEG panorama (only seen reflected in water):

| asset | used for | author |
|---|---|---|
| [aerial_beach_01](https://polyhaven.com/a/aerial_beach_01) | sand, ash | Rob Tuytel |
| [aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock) | meadows, crops, the meadow of Stomp and Flick | Rob Tuytel |
| [aerial_ground_rock](https://polyhaven.com/a/aerial_ground_rock) | bare ground | Rob Tuytel |
| [aerial_rocks_02](https://polyhaven.com/a/aerial_rocks_02) | rock faces, the mountains' relief | Rob Tuytel |
| [aerial_rocks_04](https://polyhaven.com/a/aerial_rocks_04) | grassland with rocks | Rob Tuytel |
| [snow_field_aerial](https://polyhaven.com/a/snow_field_aerial) | snow | Rob Tuytel |
| [dirt_aerial_02](https://polyhaven.com/a/dirt_aerial_02) | tilled fields, the fresh soil of Stomp and Flick | Rob Tuytel |
| [withered_grass](https://polyhaven.com/a/withered_grass) | dry grass | Charlotte Baglioni |
| [sparse_grass](https://polyhaven.com/a/sparse_grass) | grass detail, pasture | Amal Kumar |
| [cracked_red_ground](https://polyhaven.com/a/cracked_red_ground) | scorched ground | Amal Kumar |
| [kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | sky in water | Greg Zaal, Jarod Guest |
| [kloofendal_overcast_puresky](https://polyhaven.com/a/kloofendal_overcast_puresky) | sky in flood water | Greg Zaal |
