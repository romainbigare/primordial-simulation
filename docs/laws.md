# The laws as they are now

What each law does, its rule, its physical reason and where it lives. How the code does it (rounds, caches, buffers,
orderings) is said once, in the code's doc comments; the code is the truth. Numbers, units and anchors are in
`docs/numbers.md`, what a run records in `docs/tape.md`. Names in backticks are code names under `core/src/` unless a
crate is named.

**Where the code is** (`core/src/`): time in `clock/` and `schedule.rs`; the shape of the world in `space/`; how a
cell's means lie over its own ground in `inside/`; shared maths in `solve/` (`sweep`, `line`); nodes and books in
`store/`, `world.rs`, `check.rs`; ground heat in `ground.rs`; settings in `params/`, constants in `units.rs`; the
cover in `cover/`; the life of each cell and its chunks in `life/`; what lies between the natural world and its takers
in `contract/`; keyed random numbers in `rng.rs`; the tape's events in `event.rs`; threads in `par/` (the same
results on any count of threads).

**Words.** A **cell** is a square of the map (2 km on the island, latitude-longitude on a globe) or a block of 2 x 2
or 4 x 4 of them. A **node** is anything that holds stuff: a cell's ground, an air column, a cell's cover. A **gene** is
a number a kind of cover inherits, often log10 (1 means ×10). The **key liquid** is the liquid life's chemistry runs
in (substance 0). **Light-eaters** (plant-like) are the **cover** of each cell, a field (3). The **open low ground**
is the sea: what lies under 0 m joined to the map's lowest sample (on a globe, all that lies under 0 m).

## 0. The world, one step, the books

**The map** (`space/`, `World::mesh`): cells, links with widths and headings, and a coarser air level. The laws step
only on links; each link takes one of 8 compass directions (`Level::way`). A map is an island of 2 km squares, its rows
spread evenly from `Config::lat_south` to `lat_north`, or a globe (`--globe`) of latitude-longitude squares whose rows
wrap east to west. An air block is 4 x 4 squares. The cells are the leaves of a quadtree under each air block
(`space/tree.rs`; only the leaves are kept, `Square::leaves`, placed in 64-bit integers of `DEPTH_MOST`); a square is
depth 2. A cell is 1, 2 or 4 squares a side, and follows the ground (**Cells**, below). Cells across a border differ by
one depth at most; one builder cuts every map (`space::cells`) and one makes its mesh (`Square::mesh`). Cells link
across a border by its width, as far apart as their centres across it, so a steady change passes exactly between two
sizes. Across a corner (width 0) two cells link if they are one depth apart at most and neither has 8 links; heat, pore
liquid and creep pass none across a corner (width 0), the downhill path of surface liquid may use all 8 ways. A cell's
height is the terrain's mean over it
(`Terrain::inside`).

**Cells** (`space::cells`). One builder cuts every map: a world's rule (`World::cell_rule`, saved) says which region
of squares may be one cell. Of each cell there is, a region that lies inside the map and fits the rule is one cell,
else it is cut in four, down to single squares; then cells are split where they border finer ones until cells across a
border differ by one depth at most. A world's first cut starts with every air block one cell. The rules read the
samples of the ground as they stand. No law reads which rule cut a map. The rules:

- **The open low ground** (an island's standard cells): a region is one cell where no sample of land (ground above
  0 m) lies in it, nor in the squares within `LAND_RING` of it. Land and the liquid beside it stay in squares; open
  liquid away from land is in cells of up to an air block.
- **The window** (a globe): squares in the window `--fine`, one cell per air block elsewhere.
- **Alike ground** (an island made with adaptive cells: `ew run --adaptive`; the page's own choice, the World panel). A square
  stays by itself where one of its samples borders, across a side, a sample of another pond or of none (the shore of a
  pond or of the open low ground), or where a sample of land in it drains `CHANNEL_AREA_M2` or more. Any other region is
  one cell where its squares lie in one pond; on land only where also, over the whole region, their mean heights span at
  most `HEIGHT_SPAN_M`, their starting temperatures at most `TEMP_SPAN_K` and their mean wetness indices at most
  `WETNESS_SPAN`.

A larger cell is one ground, one climate and one set of slots, as many as a small cell's: its founders take their draws
from its north-west square (5), a small refuge or barrier inside it is lost, and a channel a later build moves may run
inside it. A snapshot keeps the cells.

**A cut** (`recell::Follow`). When the edits settle and after each build of the years, the rule is asked of the
samples as they stand, and a cell it no longer fits is cut in
four, down to single squares, then balanced; cells are never joined again, as joining would mix what lives on them. One
place carries over everything held per cell (`core/src/recell/`):

- An amount is shared among the parts so that they add up to the whole. Solids: each part takes what makes its column
  stand at the mean of its own samples. Liquid: what lies under the old cell's level over its own samples, pond by pond,
  and of what the pores hold as its solids; a mineral of growth, what is dissolved of it as the liquid and the rest as the
  solids. Heat: with the matter that holds it, at the old cell's temperature and molten share, so a cut leaves every part
  as warm as the whole was (its land and its liquid are found again from the node at the next solve). Cover:
  what a patch holds by the part's land samples in the patch. Takers: a count under `N_WHOLE` member by member, each to
  a part drawn by its land; a larger one by the shares of land, each share under `N_WHOLE` made whole by a draw, the
  rest to the part with the most land. What lies on a cell at large: by the land.
- A state (a temperature, a texture, a mean per area) is the old cell's. A sleeping node wakes and brings its part up to
  date. What names a cell takes the part with the most land.
- A cache is built again by the code that builds it: the samples over the new cells' offsets, Flow's curves and bodies,
  the passes of a month's start.

A cell counts the height of its mean column; its parts count the relief that was inside it. The outside node pays that
difference, and no cell's heat moves.

**The relief told before a settle** (`view::Ground::settled_relief_bytes`) is a forecast on the cells as they are, by
which the page makes its ground while the world settles; the settled relief, whose version is newer, always takes its
place. Where the settle cuts no cell the two are equal to the last byte; where it cuts, the grounds they build differ by
the offsets of the new parts, millimetres.

**The terrain** (`space::terrain`) is one function of the seed and a point, at any size: value noise over octaves,
with ridges, its domain warped (Perlin 1985; Musgrave 1989). On an island a unit of the noise has a fixed length
(`ANCHOR_M` / `ACROSS`), so its coarsest valleys lie 20 to 30 km apart, as across a real range (Hovius 1996); a larger
map holds more hills, not larger ones. The world keeps its seed, its map and `World::terrain` (the rise at 0 m,
`ISLAND_LEVEL` on an island, and the island's shape).

- **Rises** (`space::rises`, `Lift`): an island's noise falls with the distance from the nearest rise, so land stands
  round each rise. `Shape::Drawn` draws one to several rises: their count by the number-area rule of
  islands, N(>A) ~ A^-B (Korčák 1938; Mandelbrot 1975; `NUMBER_AREA`), each a dome or rarely a ring round a sunken block
  (`RING_SHARE`, most breached, `BREACHED`), long, tilted and lifted by drawn amounts, the land's share drawn in
  `SHARE`. Between two rises that raise the land alike the crust sags (`DIVIDE`): a strait. `Shape::One` (`--shape
  one`, the tests' worlds) has one rise in the middle.
- **Ranges** (`Range`): along a drawn axis of each rise the land rises fastest (`RISES`): a rough range, foothills, a
  low plain; the octaves from `FINE_FROM` on keep their size on a plain. A globe's land rises alike everywhere.
- **Highlands** (`Shape::Highlands`, the default) gives each drawn block a coast and a range in its own
  coordinates (`space::ranges`). Lobes of the coast fade toward the middle. Ground falls away at the outer
  margin. A branching spine stands to one side with staggered spurs and a lower flank. A tilted spine falls
  along its length through saddles. An inland rim encloses a broad hollow with a break on the lower side.
  A subdued rise carries a single summit. The block itself may still be a coastal ring. Small islands
  have room for fewer blocks.
- **Shoulders** (`space::ranges::bench`) share the crest's warp. A gently inclined surface falls to a lower
  tread and then blends into the surrounding ground. Some shoulders enclose a hollow with a lower saddle
  and a descending passage. To place a hollow, the block compares a bounded set of positions on the
  same coarse noise samples used to choose the land area. It favours interior support across the
  hollow and sill. This changes neither the coastline solver nor how often a block draws a hollow.
  The same blend flattens the fold of the bed toward the upper quarter of its
  most resistant available layer. This cap has finite thickness. Seams and bodies still cross the stack,
  and a channel can cut through to other layers. The uplift and cap fade toward the low ground and blend
  across blocks before wear. The worn ground sets the actual basin, spill and path. Only the running
  liquid supply determines how much a basin holds and whether it spills.
- **The samples** are the leaves of the map's sample depth below an air block (`Square::sample_depth`; the finest,
  `SAMPLE_DEPTH`, is 125 m on the island), worn (below), found from the seed when first read (`space::samples`), not
  saved. All that reads them takes their spacing from the map or from the samples.
- **Coarse ground** (an island made with it: `ew run --coarse-ground`; the page's own choice, the World panel;
  `terrain::island_squares`, `space::samples::coarse`). The ground is made once at the finest spacing, the same island
  for the same seed, and a map reads it at the spacing it holds, twice the finest here. A coarser sample stands at the
  height of the fine sample under it that the most liquid drains through, where its liquid leaves it, so a valley
  narrower than a coarse sample keeps its floor and runs on (a drainage net upscaled by its outlet pixel; Yamazaki et
  al. 2009, from memory). Its loose ground, settled load, age and dunes are means of the fine samples it covers, and
  its bed's make is that of one of them, drawn. Its ways, ponds and wetness index are found again from those heights
  (`found::Found`), as after each build. Every law runs on the coarse samples as on the finest; narrow ridges and
  gorges are less sharp.

**The wear at the world's start** (`space::wear`, in a fixed serial order in 64-bit numbers, so a seed gives one
ground on every machine). The sea stands at `LOW_STAND_M` (Fairbanks 1989). Land rises from it to the noise's height
over `WEAR_YEARS` while flowing liquid cuts it by the stream power law (Howard 1994; Whipple and Tucker 1999): it lowers
by K √A S, A the area draining through a sample (spread by Quinn et al. 1991's weights), S its slope to where it runs.
Each step is solved exactly up the ways, h = (h₀ + f h_down) / (1 + f), f = K dt √A / d (Braun and Willett 2013), so
any step is stable. Under a closed basin's level the liquid does not cut, and what comes in fills the basin from its
floor up; the rest runs on over its pass (`space::ponds`). Slopes creep (`CREEP`; Culling 1960), and the ground floats
back up by `FLOATS` of what was removed, spread over `BENDS_M` (Airy isostasy; Molnar and England 1990;
`space::slopes`). Time runs on grids from coarse to fine (`STAGES`, `MOST_SAMPLES`), each carried to the next by the
lean of `space::below`. At the end the sea rises to 0 m and drowns the valleys cut toward the low stand.

- **The bed's makes** (`space::strata`): a few makes, each a mix of the chemistry's bed substances (`makes`), each cut
  faster than the first by its substances' shares over their bond strengths, as Flow's wear breaks it (`Strata::cut`).
  They lie in folded layers (`LAYERS`, `THICK_M`, `FOLD_M`), with bodies of the hardest make standing through them
  (`BODY_ABOVE`), thin seams (`Lies::Seam`) and rims round some bodies (`Lies::Rim`). How deep the wear has cut, plus
  the fold, says which make a sample's surface is in (`Strata::make`), and the wear cuts at its K: a soft layer opens a
  vale, a hard one stands as a scarp. A cell's bed is its samples' makes by area.
- **The shelf** (`space::shelf`): the load that reaches the sea is spread along the shore (`ALONG_M`) and builds a
  platform `TOPSET_M` under the low stand, as wide as the load needs, fronted by a slope of `FORESET` (Gilbert 1885).
  After the sea rises it is a drowned shelf. What the wear took off the land lies in the basins, on the shelf and off
  the map (`Samples::books`, `wear::Books`).
- **The high stand** (`space::stand`): the sea then stands at 0 m for `HIGH_STAND_YEARS` (Fairbanks 1989; Stanley and
  Warne 1994). Each mouth brings its catchment's yield, Qs = ω Q^0.31 A^0.5 R T (`YIELD_OMEGA` and the rest; Syvitski
  and Milliman 2007): Q from `RUNOFF_M`, A its area, R its highest ground, T the surface temperature over 273.15 K. The
  catchment loses that ground where the wear lowered it fastest, never under where it runs to.
- **The lobes** (`space::delta`, `space::fill`, `space::hollows`), largest load first: a mouth fills the liquid from
  its channel's entry, in order of least cost (Dijkstra), each sample up to the surface of the channel's flood
  (`Terrain::channel` carrying `FLOOD_RUNOFF`; Leopold and Maddock 1953). A step costs more in deeper liquid
  (`DEPTH_COST_M`), more away from a coast open to the waves (`ALONG_COAST`; openness is the fetch over `FETCH_REF_M`,
  Håkanson 1981), less on along a sheltered channel (`DOWN_CHANNEL`) (Wright and Coleman 1973; Galloway 1975). A front
  falls at `FORESET`. The load is shared between the top and the sloping front. Halvings find how much of the
  top can stand with its front, which thins to take the remaining load. Where the last sample of the top is
  partly filled, the front from a higher neighbour can still reach it. Neither rises past the flood surface.
  Hollows a lobe cuts off are filled to their spill level (Barnes, Lehman and Mulla 2014). What found
  no room is `Books::unlaid`, what catchments held back `Books::held`. Loose ground is as old as the mean of its layers
  (`Samples::age`). **Known limit:** the volumes ignore the load's pores.
- **The loose ground** (`space::mantle`, `Samples::loose`): on land, the depth where the bed's breaking into loose
  ground (`BREAKS`, e times slower under each `BREAKS_UNDER_M`; Heimsath, Dietrich, Nishiizumi and Finkel 1997) balances
  what takes it away, the smaller of two balances: against the lowering E of the last step, `BREAKS_UNDER_M` ln(`BREAKS`
  / E) plus what settled (none where E outruns the breaking, at most what a lowering of `SLOWEST` of the breaking
  keeps); against creep down slope S, a depth H where H `CREEP` S / (1 − (S / `REST`)²) / `CREEP_DEPTH_M` =
  a `BREAKS` exp(−H / `BREAKS_UNDER_M`) + what settled, a the area draining per m of width (Roering, Kirchner and
  Dietrich 1999); none at `REST` or steeper. So steep slopes are bare and their feet
  hold what they shed. On the open low ground: the shelf over `OOZE_M` of fine load.
- **Wind-built ground** (`Shape::Dunes`, `space::dunes`): this optional island shape uses the drawn rises and, after
  wear and before the final flood, adds a seeded deposit to the samples. A preliminary flood excludes open low ground,
  channels and basins; height and local and broad slopes select low, gentle ground. Distance and the share of suitable
  ground nearby taper the deposit at its margins. A seed fixes one transport axis; smoothly varying bends and crest
  strengths make long, joining ridges and shorter broken crests, with a long gentle stoss, short steep lee and low
  rolling aprons (Lancaster 1995). The added thickness raises height, loose ground and settled ground alike, and its
  initial age is zero. It is an initial source, not a transfer from the wear's sediment books. The final flood and
  the cells' heights read the resulting ground. The large ridges assume an earlier episode with a mobile
  supply and dry conditions. Their original direction is geological. Continued movement on any island follows the
  measured wind and the ground that remains available.
- **Transport by the wind** (`space::transport`). Each day of the air step supplies its low wind plus the weather's
  synoptic wind (1.6). The north component reads the field over the air node. The independently drawn east
  component is shared across the island. The latest daily vector is retained for display. The wind components
  on the scientific layers and the drift carrying falling drops continue to read the step's low wind.
  For ground with little available liquid for three consecutive months, integrate the daily potential to move
  coarse particles (Bagnold 1941). A neutral logarithmic profile estimates shear speed u = 0.4 |wind| / ln(10000).
  For air and particle densities a and b, gravity g and representative diameter d, nothing moves below the threshold
  t = 0.1 sqrt((b − a) g d / a). Above it the potential solid volume per width and time is
  q = 1.8 a u (u² − t²) / (b g). Partial pressures and temperature give a, and the mass and solid volume
  supporting the loose ground give b. Exposed land area, its unsaturated fraction, light passing the plants
  and the coarse fraction scale q. The month uses one ground state over the daily winds. Each cell keeps the
  integrated magnitude, the signed vector and the double-angle moment of the potential. These record capacity.
  No material has moved yet.
- **Crest formation** (`space::bedforms`). With each periodic terrain build, find adjacent cells still dry with
  broad ground clear of ponds, steep slopes and large channels. Each field shares a direction. A strong
  double-angle moment supplies the axis for reversing winds, with the sign of the resultant. Otherwise the
  resultant itself supplies the direction. Opposing winds cancel in the available transport. Each cell can
  move at most the positive projection of its own integrated vector times its width. The length scale and
  asymmetric profile follow the ridges above, with a lower branching set. Sample areas set the mean of this
  template inside the cell. The lower parts supply the higher parts up to the available volume and coarse
  depth at each donor. The signed height changes integrate to zero in each cell. The loose and settled layers
  and the retained wind-sorted tracer change with them, and the new heights feed the next drainage, pond and
  routing calculation. The build accounts for the change in gravitational energy. A build spends the interval's
  capacity once. An edit or reload cannot spend it again.
  **Limits.** Transport is internal to each ground cell. It does not import sand or advect a dune between
  cells. The roughness and representative diameter are idealisations. The field direction can change at a later
  build. The crest template guides new deposits, leaving existing deposits in place until material moves.
- **The flood** (`space::drain`) from all the open low ground does not raise the ground (Barnes, Lehman and Mulla
  2014): it reaches samples by the level their liquid stands to, lowest first. Each sample runs to a neighbour reached
  before it that the surface falls to, drawn in proportion to the fall (Fairfield and Leymarie 1991), so ways follow the
  mean fall, not the grid; across a corner only where both side samples lie lower. Under a basin's level and on a plain
  the surface rises along the flood's way by `FLOOD_RISE` per m, so ways in a basin run to its pass (Planchon and
  Darboux 2001; Cordonnier, Bovy and Braun 2019). A basin under `GRADED_M` deep is filled. The samples of a basin under
  its level are **a pond** (`Samples::pond`, `Samples::ponds`): its pass is the first sample out on its liquid's way,
  its level the pass's height; the parts of the open low ground are ponds of no pass.
- **The channels** (`space::network`): the area draining through a sample is its own and all that runs to it; the
  runoff runs down these ways (1.2). The wetness index is found with them (`space::samples::sample_index`).
- **Facing the sun**: a cell's mean rise toward the south over its samples (`Samples::rise_south`), held in
  `World::rise_south`, found again at each build (`World::rise_at_build`); the sun reads it (1.4).
- **Below the samples** (`space::below`, `Terrain::heights_on`): a leaf's quarters depart from its mean by the quartic
  through it and two neighbours each way (`LEAN`; average interpolation, Donoho 1993), which keeps the mean, so the
  ground has no steps or kinks; the wear's grids scale the lean down where it would make a new pit or peak (Barth and
  Jespersen 1989). Nothing random is laid on it. A shell finds the leaf at a point by `Tree::cell_at`.

**One step** (`schedule::step`, a month; time in whole seconds) is a fixed list of passes (`schedule.rs` `fn month`),
each for the whole month:

1. The month's start (`schedule::START`; alone, `month_start`): the surroundings (`contract::surroundings`: Flow's
   state built in full and each cell's place from it); what stands on each cell (`contract::stands`); each cell's soil
   from its ground (`soil::month`).
2. At a year's start every `build_years`: the build of the samples (`flow::build`, 1.3).
3. Flow (`flow::chain` books its parts as one): the air in steps of `AIR_STEP_DAYS` (two a month), each at
   its own time in the month and each followed by the sink into the bed's store; the liquid; heat sideways and creep
   every 12 months (`CREEP_MONTHS`); the recheck of slow ground every 3 months (`flow::refresh`, `REFRESH_MONTHS`).
4. The month of life (`life::month`): where the soil's liquid saturates each cell's land (`contract::wet_grounds`);
   the ways to liquid where takers live (`contract::ways_to_liquid`); each cell's cover, then its holdings' rot, then its
   takers, on the chunks; the flames (`flame::month`, 3c); the seeds and what takers sent land.
5. Change (`change::step`).

In debug builds each pass is followed by `check::broken`.

**Edits and their settling** (`core/src/edit/`). Edits are made between two months (3, **Edits**); `Edit::valid`
refuses one whose place or numbers are not finite, or whose brush's radius is under none. Each acts through the law it
belongs to; matter and heat an edit adds or removes come from or go to the outside node (`World::cross`), with the
potential energy of where they lie, so the books close. An edit takes no world time: it is made at a step boundary and
the clock does not move (what it starts that takes no time runs at once, **Settling**). The compound edits of god mode's
tools are made in the core and told as edits: `World::meteors` (a crater, and heat about it on land), `World::plant_edits`,
`World::wreck_edits`, `World::rain_edits`; a shell keeps strokes and undo only.

- **Earth moved** (`edit::Act::Move`, `World::move_earth`, `edit/earth.rs`): a bowl cut under one brush, depth (1 − (d/r)²)²
  of its depth at the centre, and all the ground it gave laid as loose ground under a second brush as a heap, as high as
  (1 − (d/r)²)² of its distance, scaled to the volume the cut gave; what the cut takes, substance by substance, is what
  the heap gets, so the outside node gives and takes no ground (`Act::Ground` makes or unmakes ground from it). It is
  not worn, as a crater is not, and comes to rest as one does (`World::slide_as`).
- **Ground under a brush** (`edit::Act::Ground`, `World::shape`, `edit/shape.rs`): raised or lowered by (1 − (d/r)²)²
  of its height at the centre. A raise lays the cell's bed rock and, at a stroke's top, `edit_top_m` of loose ground of
  one terrain make drawn for the stroke (`Make::of`, `World::draw_make`); a lowering takes first the loose ground
  that lies on the samples it lowers (the cell's loose ground as deep as on its mean, down to what each is lowered
  by), then rock, never more than the cell holds; the liquid in the pores of the loose ground it takes stays in the
  cell (under a pond, it joins the pond). Where in a cell the ground moved is kept on its samples (`Relief::shaped`).
- **It comes to rest** (`World::rest`, `World::slid`, `space::slide`): one paint's edits are laid in layers no higher
  than `LAYER` of the radius, the ground resting after each, so a held brush raises the same hill at any pace. First
  what edits moved spreads as creep would (`slide::spread`, `SPREAD`, out to `SPREAD_RADII` radii); only edited height
  spreads, so the old relief stays. Then a sample steeper than `REST` (or than it stood before any edit, if steeper)
  slides to its lower neighbours until it is `SLID_UNDER_DEG` gentler (a pile rests a little under its failing angle;
  `slide::fails`, `slide::slide`, at most `SLIDE_PASSES` passes, volume kept). A slope is the upwind steepest way
  east-west and north-south (as in the eikonal equation), so a rest is round. What a cell takes in is laid as loose
  ground of the stroke's make. A basin's ground does not slide.
- **A basin of liquid** (`edit::Act::Basin`, `World::basin`, `edit/basin.rs`): its level is the lowest level of the
  closed ponds it reaches, else its rim's outlet. The ground under the brush, and of a pond it joins, is cut to a bowl,
  depth × (1 − (d/r)²) / (1 − (d₀/r)²), d measured from the shore, so brushes laid over each other make one pond with
  one floor. Dry rim samples that would let the liquid out are raised to `edit_bank_m` over the level, but the outlet;
  banks past the brush are cut toward the level with no step. Nothing is filled; no pond it does not reach is lowered.
  The banks do not close a way into the open low ground, so where the ground falls to it under the bowl no liquid would
  stand at the middle: the basin is then refused before any ground is cut (`World::would_stand`, the pond finding of a
  build of the samples).
  The key liquid fills the pond to its pass, with what the pores under it lack (`flow::pores_lack`), from the outside
  node at the ground's temperature, poured into each cell's part of that pond (`flow::pour`); none where the floor opens
  to the sea. What pores and other liquid took is poured again, at most `TOP_UPS` times.
- **An impact crater** (`edit::Act::Impact`, `World::impact`, `edit/impact.rs`; a simple crater, Melosh 1989): the
  ground under the brush is cut to a bowl, depth × (1 − (d/r)²), the loose ground first, never more than a cell holds.
  What the cut took, substance by substance, is laid past the bowl's edge as loose ground, out to `BLANKET_RADII`
  (2.5) radii: the ejecta, `RIM_M` × R^`RIM_POWER` m thick at the rim (R the bowl's radius, m; 0.14 R^0.74, about 23 m
  at 1 km: McGetchin, Settle and Head 1973) and thinner as x^`BLANKET_POWER` (x the distance in bowl radii, −3) ×
  (1 − (x/`BLANKET_RADII`)²)², no more than the cut gave; and the rest of the cut, the ground the blow compacts and
  heaves up at the rim (Pike 1977: the rim of a crater stands 0.036 of its diameter), a ring as thick as
  (1 − (x/`BLANKET_RADII`)²)². So the rim stands raised: where the cut is deep (the page's bowls are a fifth as deep as
  they are wide) the ring holds most of it, since the books keep every m³ of solid ground. The ejecta lie in 7 to 13
  rays (`RAY_WIDTH` 0.12 rad wide, `RAY_GAIN` 4 times as thick on their lines as between them, their bearings drawn
  from the world's seed and the place; Shoemaker 1962), none within `RAYS_FROM` (1.25) radii of the centre and whole
  from `RAYS_FROM` + `RAYS_FADE` (1.75), their volume the same. Both go through the outside node in equal amounts, so
  the books close and no ground is made or lost. Then the ground slides till it rests (`World::slid`), what slid laid
  as that same loose ground. The crater is not worn as settling wears shaped ground: made in a moment, it stands
  fresh, its rim sharp and its blanket whole (Melosh 1989, ch. 7); what other edits shaped before it is worn first. The
  page's Meteor shower adds `Act::Heat` about each impact, out to `edit_blast_radii` radii of its crater (`World::meteors`, `edit_impact_heat_j_m2` J/m² at its centre; none where it strikes liquid deeper than `edit_afloat_m`).
  Every taker standing on the land under the blanket dies, excavated, struck or buried (Melosh 1989, ch. 6 and 7;
  `fauna::slay`, cause `BROKEN`): of each cell the share of its land (`flow::dry_at` samples by area over
  `contract::land`) under the blanket, counted before the bowl is cut; a blow over liquid kills none. The blast of the
  page's meteor (`Act::Flatten`, `World::flatten`) breaks the takers on the share it fells the plants of the same way
  (at Tunguska the blast that felled the forest killed the animals under it: Florenskiy 1963, Vasilyev 1998; from
  memory); `Act::Clear` kills none.
- **A small tool's shape** (`Act::Press`, `edit/stamp.rs`, `edit/marks.rs`): the cover holds plants as patches of no
  less than one sample of the cell's ground (`World::sample_share`, 1/side² of it) and the takers by cell, so a boot 30 m
  long or a finger 7 m wide is far below what either can place. What the tool did is kept as a mark (`Mark`: the path
  its middle went, its width, kind, depth, age, seed), a short list the world saves (`World::marks`; it holds no matter
  or energy). The shape is all ground within half the width of the path: a sole's is one straight leg, a finger's bends as
  the finger went. In each cell the plants under the shape die by the share `s` of the cell's land it covers
  (`World::under_path`, on tiles of an eighth of the width, over `contract::land`; ground the path crosses twice counts
  once): of a print all the plants, of a scrape the tall ones (those over
  `surface_m`). Under one sample's share (always, for a scrape) no patch opens: every patch is thinned by `s`
  (`World::trample`, one `kill` with no new patch), the dead lie as remains on the cell's ground, booked as a
  clearing's; a print of a cell's larger share is a clearing (`World::clear`). A scrape with a landing place carries
  the dead matter of all its cells to the cell there (`World::carry`) and lays a heap mark (the scrape's width and depth, as long
  as the scrape but no longer than `HEAP_WIDTHS` widths, along the throw) where they land. A mark ages each month by the depth of rain that fell on its cell
  (`World::rain` as depth of the key liquid) over `edit_mark_rain_m` times its depth, and is dropped at age 1
  (`World::wear_marks`, the end of life's month); no more than `MARKS_KEPT` are kept, the most worn dropped first.
- **The course of a flood** (`edit/course/`, `Course`): the liquid a flood brings runs over the terrain's samples in
  time, by the shallow liquid's equations in their local-inertial form (the advection of momentum left out: Bates,
  Horritt and Fewtrell 2010), in the q-centred scheme of de Almeida, Bates, Freer and Souvignet 2012. The state is the
  depth h of the liquid over each sample's ground (64-bit) and the unit discharge q across each face between two
  samples. Across a face of length L between their centres,
  q⁺ = (θ q + (1 − θ)/2 (q₋ + q₊) − g h Δt (η_b − η_a) / L) / (1 + Δt F(h) |q|), θ = 0.7, h the higher surface over
  the higher ground, q₋ and q₊ the faces before and after it the same way (θ = 1 on a face the liquid did not cross in
  the step before: at a wetting front the smoothing would hand a thin face the discharge of the deep faces beside it).
  The friction is semi-implicit, F(h) = g / (h² C²), C the flow's Chézy number (`course::drag`; Baptist and others
  2007): C = (n² / h^(1/3) + C_d a(h) / (2 g))^(−½) + (√g / κ) ln(h / k). Its first part is the bare ground's
  friction (Manning, n `edit_roughness`) and the plants' stems' drag in series: each size group of each slot of a
  cell's cover is a stand of cylinders as wide and tall as the cover's own laws give its plants (`Cover::stems`), a(h)
  their frontal area a m² of ground up to the depth or their height, C_d `CYLINDER_DRAG` (1: Nepf 1999), so a forest
  or a dense sward slows a flood among its stems as the n of wooded and grassed floodplains does (Petryk and Bosmajian
  1975; Chow 1959; Arcement and Schneider 1989). Its second part is the liquid over the stems' tops, which runs free
  in a logarithmic layer (κ `VON_KARMAN`, k the mean height of the stems in the liquid, a(h) over their frontal area
  a m of height; none while all stand out of it: Nepf and Vivoni 2000): a flood metres over a stand runs some times
  faster than one among its stems. A channel narrower than a sample (`World::discharge`, `Physics::channel` of it, along the
  samples' way) is a link of its own as wide as the channel, its depth the liquid over the banks and the channel's
  own, the bare ground's friction only (sub-grid channels: Neal, Schumann and Bates 2012); the face it runs along is
  that much narrower. Below its banks a channel is full of its own liquid. So a surge runs faster and farther up a
  channel than over its banks, and a channel's flood spills over them.
  - **Liquid at rest stays at rest.** Liquid shallower than `WET_LEAST_M` (1 mm) over a face does not cross it, and a
    sample gives none over a crest it stands under (no more than draws it down to the crest), so a surface at rest over
    any ground stays at rest (the scheme is well balanced) and a hollow is not drawn below its pass. No sample gives
    in a step more than it holds: where its faces would take more, they all take that share less (3.4). What rounding
    leaves below zero is set to zero and counted (`Field::clipped`, m³: the tests hold it under 1e-12 of the liquid).
  - **What is there is part of the state.** Each pond stands at its level, the sheet an earlier flood left at its
    level, the open liquid at its level: a flood that reaches a pond raises it and runs on over its pass, and what
    reaches the open liquid leaves into it. The open low ground (and the body a surge rose from) holds its level from
    outside; it floods no land under its level beside it unless a surge raises it.
  - **Cost follows the wet area.** The course works on a set of samples that grows with the wet front: a sample
    joins when one beside it first holds other than it held at the start. The map's edges are walls.
  - **Steps.** A step lasts 0.7 (`COURANT`) of the least time a gravity wave takes to cross a wet sample,
    L / √(g h), h its depth with its channel's (the open liquid on the most a surge raises it), no more than
    `FORCING_STEPS` (100) of the shortest forcing's time. The liquid's own speed is not in it (Bates, Horritt and
    Fewtrell 2010, eq. 14; de Almeida and others 2012): the scheme's friction and its rule that no sample gives more
    than it holds keep it stable, and a channel's discharge over the thin film on its banks is no speed of the liquid.
    The step is set by the state alone, so a shell that advances a course in pieces gets the course of one go bit for
    bit (`World::begin_course`, `Course::advance`, `World::end_course`; `World::edit` runs one go).
  - **Floods joined.** A flood may join a course under way at its time now (`Course::join`, `World::join_course`): a
    wave of a train, or another strike. It brings its own forcing (its shore samples and their shares, its rise and
    its passage; or its rain) from that time on, and the samples it forces join the set. The step and the end read all
    the forcings. A surge does not join where its body's samples are in the set as liquid it already runs over.
  - **A course and the edits.** A course under way belongs to the world, like the stroke it is made in: an edit does
    not end it. It holds the ponds' levels and samples it began on, and keeps each body a surge rose from by a sample
    in it (a pond's number may change when the samples are built again). Where an edit moves the ground and the samples
    are built again (`Relief::version`), each sample of its set that is not the open liquid takes its new height and
    keeps the depth of its liquid, so no liquid is made or lost and the flood runs into a fresh crater
    (`Course::follow_ground`). Only an undo, a month or a new world drops it; a second course is never begun over it
    (a flood that cannot join waits till it is laid), and the end of its stroke lays it first.
  - **End.** A course ends once its forcing passed and its fastest liquid runs under `REST_M_S` (1 cm/s), or
    `AFTER_S` (1 hour) after its forcing passed: what stands then is laid (step 6 of the flood path).
  - **Records.** Of each sample: when the liquid first stood on it, the deepest it stood, the fastest it ran, how long
    it stood deeper than `edit_drown_m` (the plants' roots), the stream through it (`Field::through`, item 7) and how deep it stands at the
    end; and of the flow over its banks, the most of h² u² at one moment and the way it ran then, and the most of u².
    A sample's velocity over its banks is, each way, the discharge across its two faces over the depths the liquid
    crossed them at (the velocity at the faces, where the scheme carries it: Bates and others 2010), not over the
    sample's own depth: a bore that climbs from a deep sample onto a thin film crosses the face metres deep. Its mean
    velocity weights that and its channel's (the channel's discharge over its depth) by the share of its width each
    takes. A land sample it stood on deeper than
    `FLOODED_LEAST_M` (10 cm: under it the thin sheet that runs off a slope, Emmett 1978) is flooded: its head is the
    deepest it stood, its rank u = 1 − its fastest over the flood's fastest (0 where the flood ran fastest, 1 where it
    stood still).
  - **Its limits.** The equations leave out the advection of momentum: a dam's break runs about 3 per cent off
    Stoker's solution on a wet bed and 17 per cent off Ritter's on a dry one (the tip lags; de Almeida and Bates 2013).
    The form holds where the flow varies gradually and runs well under its wave speed (de Almeida and Bates 2013). A
    bore on a steep coast and a flash flood down a steep valley run near or above it: there the course runs
    them too slow and too deep, and a sudden spill into a hollow can leave it some cm under its pass where the spill's
    momentum carried liquid over it (a hollow filled slowly ends at its pass). Where a bore climbs ground that rises
    metres from one sample to the next (a steep coast), the thin liquid at its tip runs tens of m/s for a moment, at
    Froude numbers of 5 to 20, over most samples it climbs; the deep flow behind it runs as fields measure (4 to 12 m/s,
    Froude 0.4 to 0.7).
- **A surge of liquid** (`edit::Act::Surge`, `World::begin_surge`, `edit/surge.rs`): a wave of height H at the brush.
  Only how its liquid arrives is its own; then the course runs and the flood path (below) lays it. A wave is no higher
  than the liquid it rises from can hold: H is held to `edit_breaking` (0.78: a solitary wave breaks at that share of
  its depth, McCowan 1894) times the median depth d of the body's liquid over the samples it comes ashore over (a lake
  some metres deep makes no wave of tens of metres; the open sea holds a tsunami). A wave of the Tsunami comes ashore
  from the sea (`Source::Open`: the open low ground, a pond of no pass) at the coast nearest the brush, found only as
  far as a wave of height H runs over level ground, (3/4) D^(4/3) / (n² g) with D = `edit_runup` × H (the friction
  slope of a bore, n² g D^(−1/3), integrated: Hills and Mader 1997); where the sea lies farther, the surge floods
  nothing. Over the open liquid within `ASHORE_RADII` (2.6) radii of the brush of the place it comes ashore at, at each
  sample beside other ground, the sea's level rises by `edit_runup` × H (Synolakis 1987) across `FULL_SHARE` (0.45) of
  that breadth, falling smoothly to none at its ends. The waves of a meteor in a lake or the sea (`Source::Ring`) run
  out over the widest body of liquid within the brush's radius and rise along all its shore within that radius.
  The level rises and falls as sin²(π t / T) over the wave's passage T = 2 r / √(g d): a long wave about twice as long
  as its source is wide (r the brush's radius; Kajiura 1963) running at √(g d) (Lamb 1932). So its liquid runs in,
  up the low ground and far up the channels, stops where the ground stands over what it can reach, and its backwash
  runs back into the sea. A second wave runs over what the first left: the levels rise, the depths do not stack. A
  wave joined to a course under way (a train of waves in one course) rises over the liquid the first still moves.
  What the land holds at the course's end is laid; what ran back into the body it rose from is its own liquid; of a
  course of surges from two bodies, what ran into either body is laid in neither (it is the open liquid's).
- **A deluge** (`edit::Act::Rain`, `World::begin_rain`, `edit/rain.rs`): D m of the key liquid falls from the outside
  node at the centre of the brush, D × (1 − (d/r)²)² at d from it, over a storm of `edit_storm_days` (1 day),
  anywhere: no open liquid need be near. Where it falls on land the pores of its cell take what they lack
  (`flow::pores_lack`), no more than their conductivity when full (`Pores::seep`) over the storm (infiltration excess:
  Horton 1933), laid straight into the cell's ground. The rest falls at its rate through the storm on each sample of
  land and of the ponds, and runs (the course): down the slopes, into the hollows, along the channels and over their
  banks, downstream of the brush too. Rain on the open low ground joins it at once. The live
  page's Flood paints the rain of a stroke while the brush is held (wasm `Tool::Rain`, a rate in m a second at the centre)
  and lets it fall as one deluge for each place when the stroke ends (`Live::rain`).
- **The flood path** (`World::flood`, `edit/flood.rs`, `edit/scour.rs`, `edit/wrack.rs`), the same for every flood,
  of the land samples it flooded (`Flooded`, from the course's records) and the liquid it leaves:
  1. A surge that flooded no land lays nothing (`Edit` told as not made).
  2. **Its force breaks stems** (`World::press`, `edit/force.rs`, `World::break_stems`), before it drowns them. The
     flow over a flooded sample's banks presses each stem standing in it with the drag ½ ρ C_d D h u² over the depth
     h it stands in (Nepf 1999), whose moment about the stem's foot is ¼ ρ C_d D h² u²: of the moment of the sample's
     largest h² u² (one moment, not the deepest with the fastest), and of a stem the flow ran over no more than H²
     times the largest u². A stem breaks or is turned out of the ground where that passes the moment it bears
     (`cover::bears`; so a stem breaks where min(h², H²) u² of that moment, `edit::reach`, passes what it bears over
     ¼ ρ C_d D, one bound a size group, `edit::bound`): the lesser of its breaking moment, the walls' solid breaking stress times the share of the stem
     that is solid times π D³ / 32 (Gardiner, Peltola and Kellomäki 2000), and the moment its roots hold, `uproot` times
     its stem's walls. So a thin tree breaks where a thick one stands (Tanaka and others 2007: trees under about 0.1 m
     across broke in flows over 4 to 5 m deep, trees over 0.3 m mostly stood). Plants no taller than `surface_m` bend
     under the flow and stand again. **A tree also falls where the flood digs deeper than its roots reach:** where the
     scour (4) cuts the ground of a sample by more than the loose ground a tree of that height roots in,
     `root_per_height` of its height and at least `root_least` (the root depth of `cover`), it falls however slow the
     flow, by the same path (`edit::force`, `falls`). The cut is at most `edit_scour` × the head, so a tree h m tall
     falls so only under a head over `root_per_height` h / `edit_scour` (1.7 h). Of each size group, the share of the cell's land where its stems broke dies
     (`Cover::die_by`, `life::BROKEN`) on a new patch on the ground the flows that broke a stem stood over
     (`Footprint::Flood`, as the drowned in 3). Their soft tissue, their leaves and their stems lie as remains, of the
     stems the share `edit_stand` whole: the logs.
     **Floods take the banks** (`edit/course/banks.rs`). Where a flood runs a stream q through a sample that holds a
     channel, the channel that carries it with its own discharge (`Physics::channel`) is wider and deeper (rivers widen by
     up to a factor of 2 or 3 in large floods: Krapesch, Hauer and Habersack 2011, from memory, not checked). The flood
     takes the strip between the old banks and the new ones, no wider than the sample: the trees on it, its share of the
     sample's land, fall where the swollen channel is deeper than their roots reach (`falls`, as ground dug that deep).
     q is the most liquid that ran out of the sample in a step of the course, over its banks too. It happens while the
     course runs, as the stream grows. Only the trees are taken: no ground moves, since a channel's width is no ground
     of the books. Their logs lie on the strip, along the channel's way.
     **The logs** (`edit/course/drift.rs`, `edit/logs.rs`). A course makes a log at the foot of the trees it breaks, by
     the same rule sample by sample, as soon as the flow there first passes their bound: along the way the flow runs, as
     long as the tree is tall and as thick as its stem, standing for the trees it came from (at most three logs a size
     group and sample, 4,000 a course and in the world, the oldest first out). It falls for 4 s, then, where the liquid
     is deeper than it is thick, floats with the current and turns towards it, and stops where the liquid is thinner. It does
     not go into the open liquid, whose samples run no current of the course: it stays at the water's edge at its own
     place, where the backwash may take it along again, so driftwood strands along the shore.
     The walls of the whole stems of a cell are carried (`World::carry`) to the cells where its logs came to rest, by the
     walls each took; a log holds no matter (`Aftermath::logs`). It rots as the dead walls standing fall (`snag_life`) and
     is forgotten when 5 per cent is left.
  3. **It drowns the plants** (`World::drown`), on the flooded samples that are land still once it scoured (4): the
     roots stood under the liquid for the time t₁ the course ran deeper than `edit_drown_m` over them, and then under
     the sheet it left (h deep at its end) while that drains as exp(−t / `edit_sheet_days`), for
     `edit_sheet_days` × ln(1 + h / `edit_drown_m`); they die at the rate 1 / `edit_drown_days` (Kozlowski 1997): the
     share 1 − exp(−t₁ / `edit_drown_days`) (1 + h / `edit_drown_m`)^(−`edit_sheet_days` / `edit_drown_days`) dies. A
     surge that runs back off the land in an hour drowns few plants; a deluge whose liquid stands in the valleys for
     days drowns many. The plants die above the ground as in a clearing (`World::clear`), but of the walls of the
     plants taller than `surface_m` the share `edit_stand` stays standing dead on the new patch (`Patch::snag`, as a
     flame's dead walls do), the rest lies as remains, and the seeds lying on that ground are washed away. The standing
     walls stay in the cover, with their heat. The page draws them as bare grey trees (charred only where a burn killed
     them, `burn_of`). The drowned take the land the flood ran over (`Footprint::Flood`, `inside::flood_foot`, the stems it broke in 2 alike:
     the cell's ground under the surface the flood stood to over the drowned samples (their mean level
     by the land each drowned, and for a deluge the way it rose over the ground), within the distance that holds them of
     their middle; a hill it left dry is not of it); the ground an earlier flood left
     bare (its patches that hold no living plant, the share d of the land; not the ground whose stems it broke in 2, where
     the plants that bore its force live on) lies under this one first, so of a drowned share s only (s − d) / (1 − d) of
     the rest dies.
     **The takers drown** (`World::drown_bodies`,
     `edit/caught.rs`; 3b, "A flood"): from how its liquid rose over each sample while it ran (`course::Rise`: on a
     ladder of depths, `RUNGS` from `RUNG_FIRST_M` each twice the one before, when it first stood deeper than each and
     the fastest it ran while it did), on each cell that holds takers the members on the ground it stood deeper over
     than they stand get away, swim or drown (`World::caught`); each group dies by the share of its own height and pace
     (`fauna::slay`, cause `DROWNED`). Their remains lie on the cell's ground as dead plants do, and are carried with
     them (5).
  4. **It scours and lays ground** (`World::scour`): a flooded sample of rank u is scoured by `edit_scour` × head ×
     (1 − u) m, no deeper than the loose ground of its cell (the flow scours where it runs fastest), and what was taken
     is laid as loose ground of the same substances (`World::take_ground`, `World::move_ground`) over the flooded
     samples by the shape u³ (1 − u), thickest at u = 3/4 (where the flow slows) and none where it ran fastest and
     where it stood still, no thicker than `edit_deposit_m` (1 m) at its peak, and where an earlier wave of the train
     laid ground L (a surge of the same stroke, until the edits settle: `World::laid`) only the share
     exp(−L / `edit_deposit_m`) of that, as the wave reworks the sheet it runs over. It is a sheet of sand and mud
     (a flow carries load as the cube of its speed: Soulsby 1997; Jaffe and Gelfenbaum 2007; Goto and others 2011).
     What the land does not take the backwash carries out as suspended load: it settles on the floor of the open
     liquid the flood ran into, under the planet's level, by its depth there (all on the land where it ran into none).
     No ground is made or lost. **Known limit:** the load settles by the flow's shape alone, with no settling by grain
     size: a surge lays nearly all it scours on the land it scoured over (the land's cap, `edit_deposit_m`, rarely
     binds), and its backwash carries little out, where a real backwash carries its fine load offshore (Jaffe and
     Gelfenbaum 2007). What it laid is loose ground that settled, as a flow's load lays it
     (`Relief::lay_built`: in the samples' `loose` and `settled` at once, not shaped), so the soil and the page read it
     as a deposit; what it scoured is shaped. The samples are built again over it (`flow::build::reshape`).
  5. **It lays a debris line** (`World::wrack`): the dead that lie are carried to the limit of the flood, the flooded
     samples beside land it did not flood, each cell's by the limit's area and by exp(−d / ℓ) (d from the cell's
     centre, ℓ the flood's spread about it), so most land on the limit nearest them (Szczuciński 2012). They go
     through the outside node from the ground of the cell they died on to the ground of the cell they are laid on,
     substance by substance; so do the drowned takers' remains, and the page is told where (`Wrack::ends`, of each cell
     the limit sample that takes most of its dead; `Counters::taker_slain`).
  6. **The liquid is laid and stands**. Each sample of the course's set gained (end depth less start depth) × its
     area. What the samples of a closed hollow (a pond with a pass: a crater, a dug basin) gained is poured into the
     hollow's body (`World::fill_hollows`, `pour_pond`) to the level that holds it, up to its pass; what it cannot hold
     stands on its cells. What each other sample gained stands on its cell as a sheet; what a sample lost (a backwash
     draining an earlier sheet) is taken from that cell's sheet, no more than it holds. What ran into the open liquid
     is laid in its cells, but what ran back into the body a surge rose from (its own liquid). A deluge's soaked liquid
     and its rain on the open low ground are laid where they fell. All of it from the outside node, at the ground's
     temperature: every m³ is laid once. The pores fill first, and what stands over them stays over the ground as a
     **sheet** (`State::sheet`, saved, m³ a cell), at a level over the cell's ground by its own curve
     (`flow::sheet_levels`), through the edits' settles (the runoff's pass over no time keeps it). The soil takes what
     it can in the month's air steps (`drain::sink`); each month's pass (the runoff over a month's time) sends the share
     1 − exp(−month / `edit_sheet_days`) of what is left down the samples' ways to the hollows, the streams and the sea,
     and a cell's sheet ends once it is thinner than `SHEET_LEAST_M` (1 cm) on its mean. `World::settle` answers each
     cell a sheet stands over and the depth of the sheet on its mean (`Settled::flooded`).
  7. **The channels swell**: the month's pass sends the sheet down the samples' ways, summed as every pass sums what
     runs (`World::discharge`), so the channels carry it and its load as any run-off. For the page their water also shows the
     flood's mud (`flow::flood_runs`, a label that moves no matter): the sheet still standing drains at its volume over
     `edit_sheet_days`, thick with mud (`SHEET_LOAD_G`), which settles out along the channel as exp(−x / `edit_settle_m`);
     a channel's load is the mean by flow of its own water's (`Counters::load_month`) and the flood's
     (`FloodFlow::mixed`), so it is never above the sheet's and fades as the sheet drains.
     For the page each channel swells (`flow::swollen`: `Physics::channel` of the year's discharge and the flood's
     flow) by one rule while the course runs and once it is laid: the larger of the stream through the sample
     (`Field::through`: overland flow gathers into a sample's low line only while it runs thin, so where the liquid over
     its banks is no deeper than `FLOODED_LEAST_M` (0.1 m) all that ran out of it, across its faces and along its
     channel; deeper, the channel lies under the flood and carries only its own discharge) and what the liquid standing on the land
     drains through it (`flow::sheet_runs`: each sample's standing liquid at its volume over `edit_sheet_days`, summed
     down the samples' ways). A course's frame carries that flow (`Frame::channel`). The laying keeps each stream that
     still ran at `FLOOD_LEAST_M3S` (1 m³/s) or more as the course ended (`Aftermath::streams`; where an earlier one
     still runs, the larger), receding as Q₀ exp(−t / `edit_storm_days`) (`flow::streams_now`), and the standing
     liquid as `Aftermath::flood` keeps it (below); `flow::flood_channels` gives the larger of the two. So the channels
     right after the laying are those of the course's last frame, and they fall back to the sheet's drain within
     days. The month's pass forgets a stream once it carries under `FLOOD_LEAST_M3S`.
  For the page: the cells keep the ground laid (`Counters::load_month`), and the land samples
  (not the open liquid nor a pond, nor a shore scoured under the planet's level) the depth the flood stands over
  their ground as its course ended, every sample of its set it left liquid on, the thin ones too, and over a closed
  hollow what the hollow could not hold, so the record holds the whole sheet the laying lays, sample by sample,
  falling by the share of the sheet each pass runs off (none once it ran off); of those it flooded the deepest it
  stood there, how much of its mud still lies wet on them (1 where it flooded, fading as exp(−t /
  `edit_silt_days`), its mark), and the dead laid on them (`Aftermath::flood`), which rot as the dead walls standing fall (`Physics::snag_life`) and are kept till
  they are gone; and the samples of the open liquid its backwash ran into, with how much of the silt it carried
  there is still in suspension (`Aftermath::silt`: fading in the same time). The wasm `flood` hands them, with the swollen
  channels. The live page's Tsunami lays one surge a wave
  (wasm `course_end`). A body of the Meteor shower that strikes liquid lays one surge of `Source::Ring` for the whole shore
  of its body, and asks the core for its run-up once (wasm `run_up`), whatever the rings it draws. The page's wave
  runs up by this one rule: at launch it asks the core for the run-up of the surge it will lay (wasm `run_up`: the
  course run to its end on a copy of the world, `Course::ashore`: the height the wave keeps and the highest level over
  each sample reached and beside it), and the forecast of the same wave stands while the world does (a train of waves of one place asks once). A shell may also run a flood's course in pieces on the live world and draw each frame (wasm
  `course_begin`, `course_advance`: the depth and velocity of each sample of its box and when the liquid came, its
  records so far that its force reads at the end (the most h² u², the way it ran then and the most u²), and the open
  liquid its backwash ran into so far;
  `course_join` joins another flood to it at the course time the page gives, run there first; `course_end` lays it).
- **Settling** (`World::settle`): what an edit starts that the laws treat as instant in a month runs at once, with no
  time on the clock. What it returns (`Settled`) holds the takers the edits and their flames killed since the last
  settling (`Counters::taker_slain`, handover 11.3). Where the ground was shaped: (a) it is worn (`World::wear_edits`,
  `World::worn`, `space/shaped.rs`) as the start's wear would after `edit_wear_years`: the terrain's swells
  (`terrain::swells`) by how far each sample moved, then `WORN_STEPS` steps of the start's law, no sample going under
  where it stood before the edits; what the wear takes leaves the world; a basin's ground and an impact's crater are not
  worn. (b) The samples are built again (`flow::build::reshape`: no lobes, the offsets and pond numbers kept, a new
  `Relief::version`), and what runs through each sample is rerouted down the new ways (`build::reroute`), so a river
  runs round a raised hill at once. A new pond whose body does not stand full to its pass (`flow::spills`: a crater, a
  pit, a dammed valley) passes nothing on from its pass: it takes all that comes into it till the month's passes fill
  it, and the channel past it runs dry (the page draws a river into such a hollow only as far as it runs down,
  `view::Table::discharge`). (c) The month's start runs (`month_start`). Then, whether or not ground was shaped (a basin
  or a flood builds the samples itself), the cells follow the ground (`recell::Follow`, above). (d) Where ground or
  cells changed, the liquid settles (`flow::settle`: the runoff's pass over no time; nothing drains, seeps, mixes or
  carries load). Ground the hand raises lifts what stands on it as slowly as it rises, so it runs off with no fall:
  the settling makes no heat, and the outside node, which paid the lift, takes the potential energy back (a flood's
  falls do heat). What runs is what the nodes hold now: of a cell of parts (1.1) what an edit put in its node or took out
  is first shared between its parts; a flood settles its sheet the same way (`flow::lay_sheet`). Then strikes and added heat burn (`flame::now`, 3c). This is honest because a month's step already
  treats these as one event, and every move goes through the store. The samples' loose ground follows
  (`mantle::edited`). **Known limit:** the samples' bed make does not follow an edit; the soil keeps its texture.
- **The ground read anew** (`edit::anew`, `World::stale`): an edit that reads the samples (a basin, a flood) reads
  them over the ground as it stands. Where edits shaped the ground since they were built, or they are still the seed's,
  it first does (a) to (c) of settling (`edit::Anew`); a flood then runs the month's start before it begins.
- The live page settles when a stroke ends, the world held; while a ground stroke is held, liquid, channels and
  plants do not follow it.

**Chunks and the parallel pass** (`life::chunk`, `life::chunk::run`). The cells are cut into `Config::chunks` runs of
neighbouring indices of about equal load (a bare cell is 1, each slot of cover or takers 4 more), the same for any number
of threads. A chunk reserves room in its view only for the cells that hold life. Each chunk is one task, the world read only. In each cell in
order the cover's month and then the takers' run on the cell's **view of the store** (`store::Moves`,
`store/gather.rs`): its ground, bed and aside node as the store held them, with its own moves since, and **its share of
its air node** (`Mesh::share`, its area over the node's), so the cells under one air node never overdraw it together.
When the chunks end the world books their moves array by array, cell by cell in order (`World::take_chunks`,
`store::book_by_array`), so the world is the same for any count of threads and chunks. A serial step on one cell runs
on a chunk of its own (`World::in_cell`).

**The contract** (`contract/`): what lies between the natural world (ground, air, cover) and what takes from it: the
takers' field (`fauna`, 3b) and the plain taker of the tests (`worldgen::testkit::Taker`). The natural world names no
module of a taker (`cli/tests/sides.rs`). It is plain data and functions over the one source, with no copy.

| What | Function | Rule |
|---|---|---|
| What a cell shows | `shown`, `slots`, `Layer::Seeds`, `Layer::Holdings` | the cover whole, each slot by its height, the seeds lying, the holdings lying; mass, amounts, energy to break it (`life::breaking`) |
| Its place | `place` | ground temperature, standing liquid's depth, height, soft solid on its land (`Scratch::soft_land`) |
| Snow hides | `above` | matter spreads evenly up a plant: snow d deep on a slot h high hides d / h; any snow hides the seeds and the holdings |
| Take | `take` | a bite of all a layer's parts in their proportions, with heat, never more than is there (`Cover::take`) |
| Give | `give` | matter and heat back to the ground through the cell's view |
| Cut | `cut` | the share of a frame (`Layer::Frame`) a jaw of a force cuts (3b) |
| Key liquid | `liquid` | open, in pores (roots reach it, a mouth does not), frozen on top, frozen in pores; and the month's flow in its main channel (`World::liquid_month`) |
| Way to liquid | `ways_to_liquid`, `to_liquid` | per decade of need (`LEVELS`), the shortest way over land cells to the nearest open liquid that holds it (Dijkstra 1959; ties by index) |
| Vapour | `vapour` | a taker sheds heat by evaporating its ground's liquid or soft solid into the aside node, paying the latent heat |
| Press | `press` | work breaks the cover by the share it pays for; what breaks goes to the ground as remains |
| What stands | `Stand`, `stand` | mass, capture area, light absorbed and kept (`Cover::stand`); Flow reads it (1.3, 1.4) |
| Land | `land` | the cell's area out of the liquid over its pores (`flow::land_shares`) |

A cell's place, what stands and its land are as the month's start left them; its cover is as it is now. Takes land in
the takers' month; the cover feels them in its next month.

**Inside a cell** (`inside/`, handover 5.2): a cell holds means (its cover, its soil's liquid, what stands on it). The
ground inside it is the terrain's worn samples, and what stands lies on them (`flow::curve`, 1.2). The shell draws inside
the cells by the same general laws at each pixel of the ground's tiles (`view::Ground`, `view::Table`, `docs/tape.md`).

- **The liquid table** (TOPMODEL; Beven and Kirkby 1979; Beven 1997): the room at a point is the cell's room less
  `soil_m` (λ − c), λ the wetness index ln(a / tan β) (tan β at least `inside::TAN_MIN`), held between none and full, c
  found exactly so the mean room is the cell's (`inside::soil_level`, `deficit_at`, `soil_held`). The table lies in the
  loose ground over field capacity, else in the bed's store (`Means::deficit`). It moves no liquid; it shares it out.
- **Channels**: a sample whose channel flows (it drains a channel's source, (2 `hill`)², Horton 1945, and its yearly
  discharge is over none: `inside::drains_source`, `flowing`) has the table at the surface over its channel's width
  (`World::channel`): that share counts at an infinite index (`inside::channel_share`).
- **Wet ground** (`inside::wet_ground`, found by `contract::wet_grounds` at the start of life's month from Flow's
  state then): over a cell's land samples, the share saturated and the fill of the drier rest (`inside::rest`). Every law
  reads that one moment (`inside::land_filled`, `saturated_share`): the cover's roots (`cover::soak`), flames (3c), and
  the share of land that holds no gas in its pores (`inside::airless`: the saturated share plus, of the rest, what its
  liquid fills from the bottom over field capacity, `Pores::full`), which roots (3) and decomposers (2.3) read.
- **Patches** (`inside::patch_ground`): each patch of a cell's cover (3) stands on its own ground, nothing stored.

A picture need not keep a cell's mean exactly; the core keeps the books.

**Sleep and wake** (`clock::sleep`, a speed tool): a calm node sleeps until an alarm or until an amount grows by more
than `wake_share`; then its law brings it up to date over the whole time since. A node a gain woke first runs the time
it slept on what it held then, then the step on all it holds. What moves between nodes never sleeps.

**One ground temperature**: every law and the tape read Flow's last solve: the cover its land's (`World::t_ground_last`;
of a cell of parts its land, or its liquid's top where it has no land, 1.1), Change and the potential energy the node's
(`FlowView`), the tape the surface's mean by area (`World::t_surface_last`).

**Checks before a run**: `Config::validate`, `Chemistry::validate` (every reaction keeps its elements and mass).

**The books.** Every move takes from one node exactly what it gives another, with its heat. `store::apply` and the
booking by array (`store::book_by_array`, which adds as `apply` adds) are the store's only writers. Boundary nodes stand
for the sun, space and outside (`store::Boundary`; edits by `World::cross`).

- **Potential energy** is one function of what the nodes hold (`flow::potential`, `flow/potential.rs`). A ground cell
  is a stack from its base up (`stack::Column`): bed and solids each at its middle; its liquid (with what is dissolved)
  first in the pores of its loose solids (of a cell of parts, less the room its land's pores have left, 1.1) as a table
  from the bed's top, the rest standing over the cell's own ground at its centroid; its store `bed_depth` under the bed's
  top, filled from the bottom. An air node's matter lies at the mean head of its cells (the column's height is in its
  heat at constant pressure). An aside node's gas and a cell's life (cover, seeds until they land) lie at the cell's head.
- **Booking.** Each move carries potential energy from the node it leaves. What leaves a ground node that ends the
  booking with less matter than it began with takes what that much of the node's liquid held, from the top of its column
  at the start (`stack::Held::top_of`), so all the liquid of a node that empties takes what it held, however high it
  stood. What leaves any other node leaves from the height of its matter (a ground node's liquid top,
  `stack::Column::top`; an aside node's head; an air node's mean head; a store's table), the mean of the booking's start
  and end; what comes from outside brings none. What only passes through a ground node in one booking carries on what
  came in, mixed (`potential::relayed`), so a fall lands where the matter stays. Each node's heat takes what came in less
  what left less the change of its own (`store::fall_heat`): a fall heats where it lands, a lift is paid by the node it
  enters, and the matter's gain is one number (`Store::lifted`). A month's Flow after its start is booked as one
  (`flow::chain`); the month's start, and a part run alone, at their own end.
- **Other laws.** A gas lifted into the air goes from its cell's head to its air node's mean ground (`World::lift`, by
  the heads of Flow's last booking, `Scratch::lift_at`), paid by the air. A reacting ground node (Change) pays what its
  stack and its air gain (`flow::gain`); its gas leaves from its head (`change::booking`). What life gives or takes gains
  the potential energy the function finds between the cell before and after (`flow::gain`), paid by the ground node's
  heat (`store::life_moved`); seeds sent to another cell carry theirs (`store::life_sent`). An edit takes it from its
  boundary node.
- So every element and the energy are kept. `check::drift` checks them against `check::DRIFT` (1e-9), with the
  potential energy as the function of what the nodes hold (`check::Totals::potential`), not as `Store::lifted` booked
  it, so a move that books no lift or fall shows.

**No overdraw.** A law never asks a node for more than it holds; where it could, it cuts that node's own outgoing links
(`solve::sweep::within`), never a whole field. A cell's life takes no more than its view holds (checked in debug
builds). `apply` and `book_by_array` only add, and set rounding below zero to zero, counted (`Counters::rounded`).
Nothing takes ground heat below `T_FLOOR` (`store::Moves::take_from_ground`; what could not be given is counted in
`Counters::clamped_heat`).

## 1. Flow: stuff moves from high push to low push
Files: `core/src/flow/` (ground, liquid, erosion), `core/src/flow/parts/` (a cell's parts), `core/src/flow/runoff/` (the
runoff and its load), `core/src/flow/air/` (air: sun, heat, surface balance, rain, wind).

### 1.1 The ground of a cell
Layers from the bottom: the bed (bonded rock), loose ground, soft cover, standing liquid (`land::layers`,
`land::surface_of`); under them a deep store (`Class::Deep`, `bed_depth`, `bed_porosity`) that bodies and Change do not
reach. The loose ground's depth over a cell is held in bins from its samples (`cover::loose_bins`, `Samples::loose`),
which roots read.

- **Soft cover** is a solid warmer than the share `soft` of its melting point, lying on top: snow and ice. It holds no liquid: its pores close as it
  settles (Cuffey and Paterson 2010). It insulates the node under it (its depth over its conductivity), and its surface
  warms no further than its melting point: past it the top melts, so the node takes all the heat that reaches the
  surface (`air::surface`).
- **The solid surface** is one height (`World::surface_z`): Flow's, kept as matter moves; before Flow first built its
  state, the same sum from its amounts. Only the potential energy stacks its own from the store (`stack::Column`).
- **Heat capacity** is the bed's skin (`skin_m` of rock, `ground::skin_cap`) plus the loose amounts
  (`ground::ground_cap`), for Flow, Change and life alike.
- **Land** asks two questions. Against the sea: a cell's solid surface is above 0 m (`World::is_land`, `flow::on_land`,
  `space::wear::STAND_M`); what leaves it for a cell under that reaches the sea, and creep and sideways heat act on it.
  For life: the area out of the liquid that stands over its pores (`contract::land`, `flow::land_shares`).
- **Heat sideways** (`land::conduct`), yearly, one explicit `solve::sweep` between land cells: a link passes the
  harmonic mean of conductivity × thickness of the active layers, times width over length (two half cells in series;
  Patankar 1980).

**A cell's parts** (`flow::parts`). The ground of a cell with liquid standing over its pores is a short list of parts
under one air, each with its own heat and matter: its **land**, where its ground lies above what stands (`Fill::wet`);
the liquid's **top**, down to `h_mix` under the liquid's level; and its **deep** below that (`Fill::deep`), which holds
the ground under the liquid. A dry cell is one node; a cell partly under liquid no deeper than `h_mix` has land and top;
all under deeper liquid, top and deep; a coast over deep liquid, all three. The land and the top face the air, each
with its own heat, phases, soft cover and reflectance: a mosaic of tiles (Avissar and Pielke 1989; Koster and Suarez
1992); the top is a mixed layer over a deep (a slab ocean, Hansen et al. 1984).

- The store holds the cell's one ground node; Flow keeps how its matter and heat lie between the parts (`parts::Parts`,
  saved) and solves each part's state from what it holds (`parts::solve`, at every build of the state). Ice forms on the
  top at its melting point as soft cover.
- What other laws and edits move (Change, life, sideways heat, falls, an edit's liquid or ground) is shared between the
  parts: each substance by the share of it each holds, and what a part gains or loses of it comes or goes with its heat
  at that part's temperature; the rest of the heat by heat capacity (`moves::reconcile`). So a part that takes much
  matter with it takes its heat too, and no part jumps in temperature (a flood's liquid at the coast does not freeze
  the top). What Flow moves of one part it books there.
- The land keeps its own pores' liquid; what lies over them runs to the top with its heat (`moves::settle`). The share
  under the liquid follows what stands, newly covered pores filling first (`moves::covers`), and ground changes part
  with all it holds (`moves::strip`), so what stands is the same either way. Liquid moving between top and deep takes
  the heat of the part it leaves (`parts/deep.rs` `fn layer`).
- **The top and the deep swap liquid** once a month, after the runoff's levelling and before the body mixes its heat
  (`parts::mix`, `flow/parts/deep.rs`; 1.2): equal volumes, each with its heat, by eddy diffusion through the
  thermocline (`thermocline`), as two volumes that even out exactly; and all the way where the top is denser, so the
  column overturns: the top's main liquid is nearer the temperature where it is densest with what it holds dissolved
  (`Chemistry::dense_in`) than the deep's. So a top that cools toward that temperature sinks and mixes the column, and
  one that cools past it lies on the deep and freezes.
- **The shore**: the land and the top pass heat by conduction across the edge of the ground under the liquid
  (`Fill::shore`, `parts::conductance` in `flow/parts/node.rs`), in series from each middle. On kilometre cells this is
  far below what the air gives them.
- **The node's state**, which every other law reads (`parts/node.rs` `fn row`): its heat capacity the parts', its
  temperature their heat over that apart from their fusion enthalpy, each substance molten by the share they hold molten,
  its pores those under the liquid and what the land's hold.
- A cell whose land no longer stands apart is one node again; a cell where liquid comes to stand over part of its
  ground, or over all of it deeper than `h_mix`, is made parts at its temperature and phases (`parts::create`). No part
  holds less heat than its matter at `T_FLOOR`.
- **Known limits:** the parts share one mixture of the substances that move with the liquid, so a sea's salt and its
  land's rain stay apart only as the liquid moves them, and the top overturns by temperature alone. The top's depth is
  fixed; a real mixed layer deepens in winter.

**Melting plateaus** (`ground::melting`): a node holds the fusion enthalpy of what is molten in it, so it stays at a
melting point (lowered by solutes, 2.4) until that substance has all frozen or melted. A node whose heat melts or
freezes all of it within a step stays there only for the share of the step that takes, then goes on from that point;
a soft cover that melts away holds its surface at the melting point only until it is gone (`air::surface`).
**Known limit:** each surface solve is backward Euler: a step h against a node's time constant τ (heat capacity over
what its balance changes per K) ends 1/(1 + h/τ) of its distance from balance, where the exact answer is e^(−h/τ); it
errs most where h/τ is large (dry land, and in the dark, where the air is also taken at the step's start), and it
answers weakly to the length of the rest of a step after a plateau. The long-step test bounds what this does to the
climate (1.4).

- The state is found in full at each month's start (`land::ground_state`). Between, a node is solved again only on a
  plateau or when its temperature leaves the span between the melting points of its last solve; its surface (soft
  cover, reflectance, pores) only once it moved by `SURFACE_SHARE` of the depth that hides half a soft cover plus the
  liquid standing on it. As matter moves, heat capacity and fusion enthalpy follow (`Scratch::note`).
- The state is brought up to date after each air step, before the sink and the liquid read it; a node on a plateau that
  liquid left or reached finds its molten share again from its heat (`liquid::book`).
- Life reads its ground as Flow's last solve left it (`World::thaw_last`, `World::molten_last`), so what it takes or
  gives carries the fusion enthalpy of that share.

### 1.2 Liquid
`flow::liquid` (`flow/liquid.rs` `fn liquid`), once a month after the air's steps, in this order: the bed's stores
drain to the channels inside each cell (`drain::springs`); pore liquid moves between cells (`drain::under`); a cell of
parts' land drains to its liquid (`drain::land_drains`); the runoff's pass (`runoff::surface`); the top and the deep
swap (`parts::mix`, 1.1); each body mixes its heat (`basin::mix`); last, gases dissolve (1.5). The sink into the bed's
store ends each air step (`drain::sink`).

- **Pores first**: the loose ground's pores (each cell's porosity, `World::pores`, 4) fill first, under any soft cover;
  only liquid above them stands and has a head (`land::table`, `land::standing`), the depth bodies and Change read.
- **Each cell's own ground** (`flow::curve`): the terrain's samples inside the cell, their departures from their mean
  laid on the cell's mean surface. The samples of the cell that lie in a pond are its **parts** of the bodies of
  standing liquid, one per pond; what stands over the pores lies on them, each part at its body's level, by what each
  held at the last runoff's pass (`State::held`, saved). A cell with no pond's samples holds what stands only until the
  runoff's pass, from its lowest sample up. The lowest ground is the lowest sample (`flow::levels`, `flow::lowest`).
- **Bodies of standing liquid** (`flow::bodies`, `flow::basin`): a body is a pond of the samples (0), closed (its
  pass) or a part of the open low ground (no pass). Ponds keep their numbers when the samples are built again
  (a pond's key its first sample; `space::ponds::renumber`), numbered after the keys of the ponds as they were when the
  build began (`World::next_pond_keys`, saved in `Relief::ponds` with what the samples are built from), so a tile made
  before a build never reads another pond's level. Only a build of the years drops empty numbers, where they pass `EMPTY_SHARE` of the list
  (`ponds::compact`). A body's volume by level is its own samples': Σ area × (level − floor). Its liquid stays in the
  ground nodes of its cells, each holding its part. When the samples are built again, a part holds what its part of the
  pond it came from held (`build::held_by_pond`, `came_from`); a new part starts empty.
- **Running off** (`flow::runoff`, `flow/runoff/mod.rs`), once a month in one pass:
  - Each cell sends what may run off (what came up from the store; the pores' drainage to the channels, a share
    1 − exp(−conductivity × slope × time / (porosity × `hill`)), which what stands refills first; and what stands over its
    pores beyond what its parts held at the last pass) down the samples' ways from each of its samples, by its share of
    the cell's area. A way reaches the body of the first pond sample on it (`bodies::Bodies::ways`). The liquid goes
    straight from the cell it leaves to the cell it reaches: it wets no cell between, and its fall's heat lands where it
    lands.
  - The bodies come in turn, each before the body its pass leads to (`runoff::stand`): what its parts hold stands at one
    level over its samples (`level::level_with`), no higher than its pass, the pores of the ground it newly covers
    filling first (`parts::pores_first`). The level is found exactly, by halving between sample heights. Each cell whose
    part holds more than its samples hold under that level gives the share over it, mixed, to the cells that hold less
    (`basin::share_out`); what is over the pass leaves, mixed, to the part the pass's way reaches, in the same month.
  - A mineral of growth moves only by its share that stays dissolved: the cell's exchange sites take or give the rest
    at once (`basin::gain`). Of a cell of parts the pass moves its liquid alone (`parts::liquid_movable`): its land keeps
    its own pores' liquid.
  - What runs through each sample is summed down the ways, each sample before the one it runs to: the **discharge**
    (`World::discharge`, mol/s, a moving average over about a year). A cell's own is the most through one of its
    samples, its main channel (`World::liquid_flux`; the month's own, `World::liquid_month`, is what a taker drinks). On gentle deposited loose ground an active sample may send part of its liquid to a neighboring downhill sample whose ordinary path rejoins its primary path within the same land cell (`runoff::forks`). Each path is unponded, strictly descending on the current relief and follows the pass's topological order; overlapping branches are excluded. A slope-weighted share is bounded and liquid mol and mass use an exact residual for the primary. Selection reads the month's discharge and current relief. The prospective sources use the built samples' sediment and geometry, so a newly deposited source waits for a sample rebuild. `World::forks` records the month's selected links and liquid rate; the ordinary network is unchanged. On a scheduled rebuild the recorded paths are retained only where both still descend and rejoin along their former links; a retired branch's moving mean returns to the primary path. An edit reshape reroutes the means and clears the old links.
  - A body that gets less than it loses (evaporation, 1.5) falls under its pass and keeps what was dissolved in it.
  - **Where the edges are open** (`World::edges_open`, 1.6), the part of the open low ground at the map's edge
    (`Body::edge`) stands at 0 m as at a pass: what stands over it leaves for the outside node, and what it lacks comes in
    from there (`runoff/edge.rs` `fn come_in`), counted in `Counters::edge_liquid`.
  - **Known limit:** the sea's slope under wind and rotation is not modelled; levelling crosses the sea at once.
- **Each body mixes its heat** (`basin::mix`) under each air block: its cells off their melting plateaus, with no soft
  cover or plant cover and the same phases, take the block's temperature (of a cell of parts, its liquid's top).
- **The ground by height** (`flow::shore`, `flow::Shore`, `flow::shores`): the cell's samples by height under the
  levels its liquid stood at: the ground above a height, and of it the land and the ground under the liquid (3 reads
  it, `cover::footing`).
- **The channel** (`flow/channel.rs`, `Physics::channel`): what a cell passes on runs in a channel of width
  `channel_width` × Q^`channel_width_exp` and depth `channel_depth` × Q^`channel_depth_exp`, Q in m³/s (hydraulic
  geometry downstream, Leopold and Maddock 1953), its speed Q over width × depth. `World::channel` takes a cell's flux at
  the mol per m³ of its liquid (`World::liquid_in`). Every shell reads it here.
- **Under the surface** (`flow/drain.rs`, `flow/deep.rs`):
  - Pore liquid flows by Darcy's law, an explicit sweep on the liquid table: two cells' conductivities in series
    (harmonic mean of `Pores::seep`, 4) × saturated thickness × width / distance, at most half of what levels them, none
    from pores at or under field capacity (`Pores::field`). The bed's store flows so by `bed_seep` (`deep::flow`).
  - Liquid over field capacity sinks to the store after each air step (`drain::sink`, at most `Pores::seep` a second and
    the store's room): held to the liquid step, the rain would darken the ground (`land::reflectance`). A full store
    gives back what it cannot hold.
  - Real land drains to channels a few hundred metres apart, so pores and store also drain by Darcy's law down the
    cell's steepest slope over a hillslope of `hill` into the runoff (`drain::to_channels`, `drain::springs`).
  - **None of this runs under a body** (its pores are full, its store is not drained). In a cell of parts it acts on
    the land alone (`liquid::soil_share`, `liquid::mobile`), whose pores drain to the liquid (`drain::land_drains`); a
    link passes in each layer the product of the two cells' land shares (`liquid::reached`).
- **A cell of parts** (1.1): what the liquid laws bring gathers in its top; what the laws under the surface take leaves
  its land (`parts::Leaves`); what the others take leaves its top and deep by their liquid, and its land only for what
  they lack (`parts::to_liquid`). The land and the deep give heat at their own temperature (`Piece::heat_of`); the top
  takes the rest of the node's change of heat.
- **What goes with it**: its share of every liquid and of what is dissolved, with heat. Liquid passing through a node
  keeps its fusion heat whatever the node's phase and leaves at the temperature of the node mixed with what came in (on a
  plateau the plateau's substance melts or freezes first), so it never takes more heat than the node holds. A salt is a
  liquid that never boils: it moves with the liquid and stays when it evaporates. Each move carries potential energy from
  the node it leaves (`potential::apply`; 0, "The books"), and the fall turns to heat where it lands. The head it
  loses on the way does work (1.3).

### 1.3 Erosion and creep
**Work** (`flow::runoff::pick`, `pick_up`): the head lost by moving liquid does work in each land cell: g × what runs
through each of its samples in no pond in the month, kg, × the fall to the sample it runs to (the samples as last built). At a selected fork it uses the two current-relief falls weighted by the split.
In a body and below 0 m it wears nothing.

- It **carries** up to `carry` m³ of loose solids per J × the loose ground's erodibility against a loam's
  (`Texture::erodibility`: M^1.14 (12 − OM), Wischmeier and Smith 1978; middle particles carry most easily) × the bare
  share 1 / (1 + mass per area of what stands / `hold`) (`flow::bare_share`), at most all that lies loose.
- The work its load leaves free (the cover effect, Sklar and Dietrich 2004) **wears** `wear` m³ of bed per J over its
  bond strength into loose ground.
- Its pick-up takes first from the relief of its samples (below), each by its work, then from the cell's loose ground.

**The load settles on its way** (`flow/runoff/load.rs`, `carriage.rs`), in the three particle classes of the texture
(4), each as the cell it came from holds them. It goes down the samples' ways each month and is followed only at **key
samples** (`Carriage`): where some class settles, each land cell's main channel, and where the ways end. Where the built geometry admits prospective branching, sources and their neighboring successors are also keys even in months without a fork, so those extra sites can settle load in those months; at a fork each outgoing particle class, substance and heat goes to both downstream pools, with the primary taking the residual. Both branches settle by the same law. Each sample's
reach is the run L to the sample it runs to. The flood (`FLOOD_RUNOFF` from the area above it) runs in its channel at
shear velocity u* = √(g H S) (`soil::flood_shear`). The share φ of a class's log-sizes that sink faster than u*
(`texture::settles`, Bagnold 1966) settles at the sinking speed V of their mean log-size over the length ξ = q / V (the
ξ-q model, Davy and Lague 2009). Of what comes in at a reach's top, P = 1 − φ (1 − e^(−L/ξ)) passes; of what is picked up
along it, R = 1 − φ + φ (ξ/L)(1 − e^(−L/ξ)) (`soil::passes`). A sample where each class passes within `PASS_TOLERANCE` is
no key sample; what leaves a key sample reaches the next by the product of the passes between (`Carriage::skip`), the
rest settles in the next one's cell. What reaches a body piles on its entry sample; where a way ends on land, all of it
settles there.

- **The relief** (`space::relief::Relief`, saved, sparse): what settles at a key sample or piles at a mouth lies on that
  sample, as solid volume per area. It says where in a cell its matter lies; the matter is booked in the cell.
- **A sample holds load up to its room**: the volume that lifts it to the threshold slope over the sample it runs to
  (u* reaches the coarsest's sinking speed, S = w² / (g H), `soil::threshold_slope`; the threshold channel, Parker 1978),
  no higher than the lowest sample that runs to it (a deposit dams no way that feeds it). Where what would settle passes
  the room, each class settles by the share the room takes and the rest passes on. So a plain builds forward.
- **Books**: the load is booked apart from the liquid (`runoff::Crossings`), each move from the cell it leaves to the
  cell it reaches, with its heat; each key sample's pool leaves by the share that passes. The load is the loose ground's
  solids (`Scratch::solids`), never a frozen liquid. What settles mixes into the texture of the cell it reaches, by
  volume over its loose ground up to `skin_m` deep (`runoff/load.rs` `fn mix`); its pores follow at the next month's
  start (`soil::month`).
- **Known limits:** between builds a fan or plain builds forward but does not fill back up its valley (the rooms are of
  the slopes as last built). The load is booked after the liquid's pass, so the liquid in the pores of the ground it
  picks up stays in its cell until the next pass. Snow and ice do not shield the ground. What the skip product takes
  settles in the next key sample's cell. A fixed share per class ignores that a class loses its coarse end as it goes.
  A fork stays in one cell and rejoins the original network; its eligibility is a screen, not a proof of a braided channel. The heat of the liquid's fall lands with the liquid, not along its way.

**The build** (`flow::build`, at a year's start every `build_years`, after the month's start built Flow's state):

1. **The mouths lay their lobes**: what piled on the bodies' samples since the last build is laid as the start's lobes
   (0; `lobing::Lobing`), its top its body's level plus the flood's depth over its entry (`delta::flood_depth`), no
   higher than its pass. What a lobe lays in another cell moves there from the entry cell's loose ground with its heat
   and potential energy (`runoff::book_solids`), at most what that cell holds loose: the only matter a build moves.
2. **The samples stand at the seed's heights** with what the relief laid and edits shaped, raised so each cell's
   samples' mean is its ground exactly (`World::ground_z`: solids that stay solid at the surface, not snow and ice;
   offsets spread smoothly between cell centres, `space::relief`).
3. The flood finds the ways, ponds and wetness index again (`Terrain::built`). The sea is what lies under 0 m joined
   to the seed's lowest sample (`drain::open_from`), so a pit dug inland is a closed basin; a basin too shallow to hold
   a pond (`ponds::shallow`) is none.
4. The cells' ground, the bodies, the key samples and their rooms are found again; the parts' liquid follows their
   ponds (a new pond comes from the old one that held most of its samples). The relief joins the samples' loose ground
   (`Samples::loose`, `settled`); the loose bins and the facing are found again.
5. The cells follow the ground as built (`recell::Follow`, **Cells**): a delta grown into the open low ground is cut
   into small cells, and where any was cut the samples are built again over them and the month's start runs anew.

`World::is_land` stays the cell's own (its surface with snow and ice over 0 m), so a cell can be land while its samples,
built at its ground without them, lie under the level.

**Creep** (`flow::creep`, yearly, out of land cells): loose solids (`Scratch::solids`; not snow or ice) slide downhill
as a slow diffusion, `creep` × softness 1 / (hardness + `hard_min`) × volume × slope × the bare share, across each border
by its width (none across a corner), at most what levels the two surfaces.

### 1.4 The air's step, the sun and the cover's share
`flow::air::step` (`flow/air/step.rs`), every `AIR_STEP_DAYS`. Before it the heat the cover does not claim goes back to
the ground (`cover::release`). Then:

1. The gas of the aside nodes comes up into their air nodes (`book::up_from_bodies`), with its lift.
2. **Each cell's exchange** with the air it sees is solved once, an implicit surface balance (Newton's steps about its
   end temperature, with its plateaus, 1.1) at the air of the step's start: sunlight, heat radiation, sensible heat
   (`sensible`), evaporation (`air::cells` `fn exchange`). Its slopes against that air come from the same balance on the
   branch it ended on (the implicit function theorem), so the exchange is one law, linear in the air. They are cut so the
   cell never gives more gas or heat than it holds however the air moves (`outs::hold`, `AIR_SWING_K`). Of a cell of
   parts, the land (sun of the cell's slope) and the top (flat sun) each solve their own balance and the cell answers as
   their sum (`surf::parts_respond`), each part booked its own (`book::parts_moved`).
3. **The air's days** (`air::daily`), explicit on plain arrays: each node's exchange with its ground by that law, its
   heat radiation to space and its rain (1.5); each block's heat and vapour are linear in them through the day, so the
   day follows them exactly. Then the blocks are evened and the wind blows (1.6).
4. **The book** (`air::book`) takes each cell's law at the step's mean air, with the rain: what the days summed, so the
   air ends where its days left it. The 15-day step is checked against 1-day steps (`schedule::step_with_air`;
   `the_long_step_keeps_the_climate`, `tape/tests/ranges.rs`).

- **Sun** (`air::sun`): the daily mean by latitude, season and day length (Berger 1978; `sun_by_latitude`,
  `declination`), the mean over the step's days. **On a slope** (`on_slope`): by Lambert's cosine law the beam is linear
  in the slope, so a cell takes the sun of its mean slope. Over a day the east-west part cancels and the north-south part
  is the slope of the daily mean with latitude: Q + r ∂Q/∂φ, r the cell's mean rise toward the south (0), the equivalent
  latitude (Lee 1962; Swift 1976). A cell whose day sums below zero takes none. A cell under a body's level lies level.
- **Through the air** (`sun::Light`, `sun::Column`): the air node's gases absorb sunlight
  (`Chemistry::sun_depth`: `sw_abs` per mol/m², past `sw_sat` as the square root of the amount) and scatter it
  (Rayleigh, `scatter`: half up, half down), down along the sun's slant (1 / its mean height, `sun_height`) and back up
  as diffuse light (slant `DIFFUSE`, Elsasser's factor). What the air absorbs warms its node; what reaches the surface
  its balance takes; what passes back up leaves to space. The three sum to what came in. The surface reflects as its
  cover is at the step's start (`land::reflectance`), over its own ground: the share under standing liquid as a column
  with that liquid, the rest by what its pores hold; a soft cover as it is at the step's end. **Known limit:** a
  substance reflects the same share at every sun height and state (`refl`); no Fresnel, no ageing of snow.
- **Heat radiation** (`heat::band_depths`, `heat::Heat`): surfaces emit σT⁴ in three bands
  (`Chemistry::heat_spans`), each its Planck share (`Chemistry::heat_shares`); a band's power, its share times T⁴, and
  its slope with T come from one table by whole K, a cubic between (`Chemistry::heat_power`). In each band a gas's lines have the
  optical depth `Chemistry::depth` (`Substance::heat`: in proportion to its column, past saturation as the square root),
  at height hk H / (hk + H) where its amount times the pressure lies, hk the height its amount fills (`Scratch::hk`); its
  continuum (`Substance::continuum`) goes by its amount times its own pressure, at half its height. Each band is a core
  of strong lines `line_spread` times its depth and wings 1 / that; each part absorbs 1 − exp(−x) and emits from 2 grey
  layers that cool with height (`heat::column`), so more gas lifts the layer that reaches space into colder air and
  the ground warms. The air touching a cell is the air it sees (1.6), colder by the drop with height.
- **Clouds** (`exchange::cloud`, `sun::Cloud`): a node's cloud covers the saturated share b of its sky
  (`Seen::clouded`, 1.5) over the step before; what it rained then stays droplets for `cloud_life` (Smith and Barstad
  2004): a liquid path of condensation rate × `cloud_life` / b in droplets of `drop_m`, optical depth 3 path / (2
  `drop_m`) (Stephens 1978). For sunlight, two streams (Eddington; Meador and Weaver 1980; Joseph, Wiscombe and Weinman
  1976) with forward scattering `drop_forward`, absorbing `drop_dark` (Slingo 1989) into the air; its base sends back down
  what is reflected up (`Column::under`). For heat its depth is half that, grey, on the diffuse slant
  (`heat::drops_heat`). Clear and clouded skies are each their own column (`sun::Light`, `heat::Skies`),
  taken by the cloud's share. **Known limit:** droplets are spread like the air's mass, so a deep cloud sends its heat to
  space from the top of the air.
- **The cover's share** (`contract::Stand::caught`, at the month's start): the intercepted light over each rooted
  ring, its area times one minus the transmission through its crowns (`cover::canopy::shade`, 3),
  on the cover's own ground (`cover::ground`: all of a cell of parts, else its land), over its land first, then under its
  liquid. The liquid dims the light that can reach the crowns and their ground by e^(−depth / `light_depth`)
  (`cover::dimmed`). Each crown reflects a share of the light it intercepts and absorbs the rest. Adding the absorbed shares
  of the crowns gives the canopy’s absorption for Flow. Flow records the incident light above the crowns, averaged
  over the ground available to plants (`World::light`).
- **Shortwave energy for Cover**: Flow records the joules absorbed by the standing cover and the shortwave heat
  absorbed by plant ground through gaps in those crowns. Only the light that reaches this ground, including through
  any standing liquid, enters the budget. The ground stores its share as heat. A seedling can use that light when
  its leaves catch it (3).
- **The aside node** (`Class::Aside`, one per cell): Flow sets aside a share of the standing cover’s absorbed light
  (`Cover::keep`). Before each air step `cover::release` returns aside heat beyond this reserve to the ground. Cover
  draws the reserve in proportion to the original canopy’s absorbed light it uses. Light it stores beyond its reserve
  comes from the ground. Unused reserve returns there.
- **A body as one surface** (`air::surf`, `basin::one_surface`): under each air node the cells of a body that mix as
  one (1.2) face the air as one surface (`surf::Patch`): one balance with their summed area, heat, heat capacity and
  gases, at their mean temperature, reflectance, height and air, and the sun of their mean latitude. Each cell takes its
  share of what it gives: heat by heat capacity, each gas by what it holds. Its rain falls on it as on one place (1.5).
- **Gas from the cover and from Change** goes into the aside node with its latent heat; the air's step takes it up with
  its lift, the one way a gas the ground or its life gives rises into the air (`World::lift`; 1.5).
- **Shade**: the cover's kinds share their light by height (3).

### 1.5 Evaporation, rain and dissolved gases
`flow/layers.rs`, `flow/air/cells.rs`, `solve.rs`, `vapour.rs`, `daily.rs`, `ground.rs`, `rain.rs`, `seen.rs`, `rise.rs`, `drift.rs`, `soak.rs`, `exchange.rs`.

**Evaporation** goes by vapour pressure (the ground's saturation pressure against the air's), inside the surface
balance, taking the heat it held at the node's temperature:

- A liquid in the pores, by the share the ground holds for roots (`Pores::available`, the share plants feel, 3): the
  open rate at field capacity and over, none at the wilting point, linear between (Manabe 1969's bucket); the air does
  not dry it below the wilting point (a real ground dries slowly there, from its top: stage two; Ritchie 1972). A solid
  in the pores evaporates down to none.
- Only the top layer of the loose ground (`Physics::evap_layer`, `flow/layers.rs`) is dried, as one bucket of that
  depth (the evaporable layer of a bare soil is 0.10 to 0.15 m; Ritchie 1972; Allen and others 1998): the pores and
  field capacity above are the layer's. It is dried in two stages (Ritchie 1972; FAO-56 eq. 71-74): at the open rate
  while it holds over its field capacity less `Physics::evap_rew` (the readily evaporable water, 9 mm for a loam,
  FAO-56 table 19), then at the open rate times Kr, what is left of the total evaporable water over what it was when
  the first stage ended; the total evaporable water reaches down to half the wilting point (FAO-56 eq. 73), not to the
  wilting point. The layer is a part of the node's liquid, not more of it:
  `State::layers` says how much of the key liquid lies in it, and the books hold the node whole. Only loose ground
  of land with no liquid standing on it has the layer (`Vapour::of`): a body's patch, a cell under liquid, a cell of
  parts, ground with no pores and ice keep one bucket for all they hold, as the layer does not know them.
  - The air's draw on the layer is times the share of the light that reaches the ground, 1 - `Surf::catch` (what the
    leaves catch, 1.4): the soil under a canopy gets the rest of the energy that dries it (Ritchie 1972; FAO-56 eq. 75-76).
    The leaves' own film (the second one) keeps the whole air film.
  - Rain and melt fill the layer first, up to field capacity; the rest lies below, and the drainage (`drain::sink`) takes what
    lies there over field capacity. What sinks out of the layer's bucket on the days it rains (`Soak::day`, as the rain
    falls day by day) goes to the lower layer on those days, before the air can take it back: a wet day soaks below the
    top layer (Noy-Meir 1973). The layer is dried by what evaporates (the air's own draw and the second film's,
    which take the layer's liquid first); what leaves the ground otherwise (roots, flow, drainage) takes first what
    lies below over field capacity, then from both layers by what each holds over its wilting point, as roots of the
    same density at all depths draw (Feddes, Kowalik and Zaradny 1978). Plants see the node's whole liquid.
  - There is no upward flow between the layers: the lower layer wets the top layer only through rain and melt, so a
    dried top layer stays dry until water comes from above (real soil lifts a little by capillarity, which this law
    leaves out).
- **Rain on leaves** (`soak::Soak::day`, `Vapour::leaves`): each rainy day the rain first fills what the leaves hold,
  `Physics::canopy_store` per m² of the cover's capture area (0.1 to 0.3 mm per unit leaf area; Rutter and others 1971;
  Gash 1979), which goes back to the air within the day at the open rate of the air over a wet surface (the whole air
  film, not the shaded one) and so is booked as evaporation of the cell, with its latent heat; the rest falls through
  to the ground's bucket. The rain lands on the cell and its evaporation is booked beside the ground's (one booking,
  `Mean::soaked`), so matter and heat are kept as for any evaporation.
- Over the cell's own ground as its reflectance is: the share under standing liquid holds its pores' liquid and all that
  stands; the rest its pores' liquid; each a bucket by its area.
- Through a second film where the cover's open pores stand over its land (`World::second_film`, 3), in series with the
  air's film, at its open rate while its share of the ground's liquid lasts.
- A node over a substance's boiling point boils off what its heat over that point pays, cooling to it
  (`land::boil_off`).

**Rain.** A node's air is not evenly moist (`seen`):

- Its moisture spreads evenly over a width of 1 − `moist_min` of saturation, and its saturated part holds no more than
  saturates it. So the cloud's share at the node's ratio r to saturation is b = 1 − √((1 − r) / (1 − `moist_min`)),
  none below `moist_min`, all at 1 (`seen::saturated`; Sundqvist et al. 1989; Tompkins 2005; Quaas 2012). The air over
  each place is `seen::MOIST_PARTS` equal parts that saturate one after another (`seen::parts`), against what saturates
  the air touching that place (colder higher up).
- Each saturated part rains out in `rain_time` what the node holds over the ratio it saturates at; only the saturated
  share condenses, so the node's mean stays under saturation. Evaporation reads the node's mean vapour.
- **The ground lifts the air** (`air::rise`, Smith and Barstad 2004). Each mixed block reads its horizontal
  velocity from the signed lower-half flows of the day's implicit wind, including the weather's drawn flow.
  Divide the map flow by the lower-column density and face width, then multiply by the stretch for the physical
  speed over the ground. A direction without an inter-block face has no resolved throughflow.
  Each place's fitted ground slope dotted with this velocity gives its vertical speed. One place is a ground cell
  or a standing liquid patch, with slopes averaged by area over its cells. The wind acts for the lesser of
  `rain_time` and the time to cross a distance equal to the square root of the place's area.
  In this time the share f = min(1, |lift| × time / lower-half mol) changes places with the upper half, which
  holds ρ = split / (1 − split) of the vapour per mol (`Scratch::split`). Rising air saturates at
  full × (1 − f (1 − ρ)), sinking air at full / (1 − f (1 − ρ)) (`rise::saturates`).
  Each day's sorted place thresholds determine both condensation and the local share of the rain.
  Opposite slopes can therefore rain differently without cancelling before condensation. Only the rain law
  removes vapour and books its latent and fall energy.
  **Known limits.** A node has one mixed vapour state. There is no internal transport between places in a node,
  so local rainfall differences alone cannot demonstrate a transported rain shadow. A block without a border
  has no resolved flow. Rain drift reads the step's low wind (`rise::low_wind`), which also drives the page
  and flames. It can carry the drops to the opposite slope even when more condense on the rising side.
- **The day** (`rain::Pool`): each block's vapour follows what its cells evaporate and what its nodes rain; both are
  linear in the vapour between two ratios at which a place starts or stops raining, so the day goes exactly from one such
  ratio to the next.
- **Where it lands** (`seen::Seen::landing`, `flow/air/drift.rs`): a node's rain condenses over its places by what the
  air over each holds over its own saturation, so most over high ground. A place keeps 1 − e^(−d / L) of it, d its
  width, L the low wind × `rain_drift_s` (drops forming and falling; Smith and Barstad 2004); the rest drifts along the
  wind by an exponential of mean L, laid bilinearly on the nodes along its path, across their borders. A share whose path
  leaves the map lands by the rest's shares; a node with no wind rains where it condenses. **Known limit:** on the globe
  part of a node's rain lands a row away, and no frozen cover moves, so a lifeless globe's polar ice grows.
- **The rain in the bucket** (`soak`): a cell's exchange is solved without the step's rain; each day's rain wets the
  bucket it falls on, followed exactly through the day under the step's open rate. What the bucket evaporates over what
  it would without the rain goes to the air that day, the cell's other outputs moving by the slopes of its balance.
- The rain reaches each cell at the temperature of the air touching it (`touching`), the air paying what warms it.
  Under the gas's melting point at the node's mean ground it falls as snow, the air keeping the fusion enthalpy;
  condensing frees the vaporisation enthalpy in the air.

**Lift**: gas going up (evaporation, and the aside node's gas at the start of the air's step,
`book::up_from_bodies`) is lifted from the ground's head to its air node's mean ground, paid by the air's heat; rain's
fall gives it back (0, "The books").

**Dissolving** (`exchange::dissolve`, once a month at the end of the liquid step, over the month, at the ground's
temperature as the liquid step leaves it, under the air of the last air step's start). The gases that dissolve are
chosen at the month's start (`exchange::henry`) and evaporate in no air step of it. A gas that cannot condense
dissolves in the ground's liquid toward Henry's share, through the air's film (`evap`) and the liquid's (`dissolve`)
in series, freeing its vaporisation enthalpy, and comes out as the liquid warms, thins or freezes. A body under one
air node takes it up as one liquid, each cell by its share. **Known limit:** a liquid takes up gas into all its depth,
deep as well as top (1.1), so a deep sea takes up gas in months; a real one takes centuries.

### 1.6 Wind
`flow/air/wind.rs`, `implicit.rs`, `geometry.rs`, `daily.rs`, `cell.rs`, `stretch.rs`, `edge.rs`, `planet.rs`, `weather.rs`, `draw.rs`.

**Blocks.** Eddies (`mix`) even out the air within a day over sqrt(`mix` × day) (Taylor 1922; `geometry::BLOCK_DAY`):
the air nodes lie in blocks of that side (`geometry::blocks`), and each day every gas of a block is shared among its nodes
by volume, and its heat so each has the block's warmth (its temperature raised to one height by the block's drop with
height). An island smaller than a block is one block: it has no wind. The blocks, the links between them and their
lines depend on the map alone: they are found once and kept in `Scratch` (`air::Geometry`).

**Across the links between blocks** gas moves by three pushes (`wind::pushes`, `wind::push`), each day from the air at
the step's start:

- **Pressure** (p = nRT/V), evened in the time sound takes to cross the link (Lamb waves; Lindzen 1990), explicitly:
  each link at most half of what evens it over the links of the busier node, so no node gives more than half of a gas.
  **Known limit:** real sound is faster, so a pressure difference across many blocks takes days to even out.
- **Eddies** mix the columns: as many mol each way, `mix` × the column's mol × width over length a second, so every gas
  mixes by its share of the column. The heat a mol carries is the near-ground air's static energy cp T + M g z
  (`wind::aloft`), so the heat goes as −(p_s / g) `mix` ∇h, the diffusion the eddies of the measured climate follow
  (Hwang and Frierson 2010). Both sides book the one number. **Known limit:** the vapour goes by its share of the whole
  column, not the near-ground air's, so it carries about a third of the latent heat that diffusion would.
- **Overturning**: the lower half flows to the warmer column and the upper half back, a mass flux of `wind` per K/m of
  the warmth gradient along the link (the mean of the gradients fitted at its two ends, `wind::gradient`; a wave two
  nodes long is the mesh's own mode, not a flow of air, so the gradient is never a one-link difference), turned by the
  planet's spin (`rotation`), through half the link's cross-section, so it does not depend on the size of the nodes.
  - Down the gradient it runs only inside the month's overturning cell of the low latitudes (`air::cell`, `Cell::of`):
    the upper air flows poleward keeping its angular momentum until the warmth's fall can no longer balance the wind
    (Held and Hou 1980). With R = g H Δ / (Ω a)² (H = `air_top_m`, a the radius, Ω = `units::SPIN` × `rotation`, Δ the
    fall of radiative-balance warmth from equator to pole of the yearly sun), an equatorial heating makes a cell to
    ±sqrt(5R/3). The month's heating peaks where the sun is greatest as a layer of `h_mix` of the key liquid feels it,
    with a lag; about a peak off the equator the cell is Lindzen and Hou's (1988): the air rises poleward of the peak,
    the winter half is the wide one. The share down the gradient is 1 where the air rises, falling as
    1 − (distance / half's width)² to none at the half's edge; the turned part stays. With `rotation` 0 the cell spans
    the planet.
  - Each half carries its node's air, vapour crowding low, each mol with its node's heat per mol; the upper half holds
    more heat per mol than the lower by (M g − cp gam) × depth / 2 (gam the column's drop with height; Neelin and Held
    1987). The part down the gradient carries that rise to the colder column; the part turned along the isotherms
    carries none (Holton 2004, 3.4) (`wind::halves_heat`).
  - **Known limits:** no Ferrel cell (eddies alone carry heat poleward past the cell); the year's cell is narrower and
    weaker than the measured one, as Δ comes from the yearly sun's contrast. On coarse nodes the halves also mix the two
    nodes, as eddies of about its speed would.
- The eddies and the overturning are one implicit (backward Euler) step a day, along the east-west lines of links, then
  the north-south ones, each line solved exactly (`solve::line`: Thomas; a ring by Sherman and Morrison): stable at any
  rate, no gas goes below zero. **Known limit:** their rates per mol are those of the step's start, so a node whose air
  grows in the step moves a little more or less than its rates say.
- Mass that crosses is lifted between the nodes' mean grounds by the heat of the node it enters. Air moves as whole
  columns.

**What a cell sees** (`scratch::tables`, `air::lerp`, `flow/air/corners.rs`, `World::near_ground`): each square of
the map reads its air node and the three next to it on its side of the node's centre, bilinearly; a cell reads what its
squares read, by area (up to 3 x 3 nodes, `SEES`), so each node's air is read once in all. It reads so the air's
temperature, vapour, drop with height, the light its air and cloud let through, the
heat radiation it sends down and absorbs, and the height its vapour fills. Nothing steps at a node's border. What a
cell gives and takes is booked with its own node.

**The map's stretch** (`air::stretch`, `Stretch`, `World::stretch`): the air over a small map behaves as the air over
the band of latitudes its rows stand for, while the ground keeps its true metres. Only the air's sideways laws read it:
every horizontal length counts `stretch` times longer, so a column holds `stretch`² times its gas, and a rate between two
stretched columns moves the map's column by its share (`Stretch::per_column`). So the eddies' and the overturning's
rates fall as 1 / `stretch`², pressure's evening as 1 / `stretch`, and the blocks' side in nodes divides by `stretch`
(and with it a body's mixing under each block, 1.2). The exchanges up and down, the rain's drift and the ground do not
read it. `stretch` is the band's length on the planet (`Config::radius_m` × the band in radians) over the map's south
to north for a world in the planet's air; alone, and on a globe, 1.

**Alone or in the planet's air** (`World::planet`, `air::planet`, `air::edge`). A world made without a band or continental
weather (`ew run` with no `--band`) is alone: its air is closed at the map's edges, and it makes its own climate. A world made with a band
(`ew run --band S,N`, the page's band choices) holds the planet's table (`flow::Planet`); where its band is longer than
its own span (`stretch` over 1) its edges are open (`World::edges_open`). The table's presence is the state.

- **The table** is a strip of the planet from pole to pole run by these laws (`worldgen::planet`): `COLUMNS` air blocks
  round, rows of 5°, all sea, for `YEARS` years; its last year's air per row and month. It reads only chemistry 0, the
  default laws and its own seed, so one table serves every island. The build holds it (`worldgen/src/planet.bin`,
  written by `ew planet`); a test runs the strip again and holds the table to it bit for bit, so a change of the laws
  that moves it fails until the table is written again. It is saved with the world.
- **Continental weather** (`worldgen::planet::continental`) is an idealised opt-in regime. It gives the island the
  planet's table even without an explicit band. At each latitude and season it blends the ocean source with air that
  crossed distant high ground: the share of each gas is limited by its saturation pressure at the colder high ground
  and the pressure there, then the shares are normalised. The air descends and warms by the difference between the dry
  and moist lapse rates over that height. The blend is full in the subtropics and tapers smoothly to none toward the
  equator and middle latitudes. The regime also uses weaker eddies, a narrower spread of moisture and a shorter rain
  conversion time throughout the map; these settings are tuned. Air, latent heat and sensible heat cross through the
  normal boundary links. This is a prescribed source, not a simulation of rain loss across the island's own ridge.
- **Beyond each edge node** lies a column of that air at its latitude and time of year (`Planet::at`), over sea at 0 m,
  linked as two nodes are (`wind::push`, with the stretch); across the east and west edges the turned overturning is its
  mean wind along the row; its pressure is the planet's, so no evening crosses. Each day each link is one implicit step
  with the column held. What crosses comes from and goes to the outside node with its heat and latent heat, paying its
  lift from 0 m (`potential::Lifts`); the heat is counted per edge (`Counters::edges`).
- **The planet's low liquid**: where the edges are open, the open low ground at the map's edge stands at 0 m (1.2,
  `runoff::stand`), so what the island's air gains or loses as vapour across the edges comes back as liquid. Lakes,
  closed basins and a world alone are not joined.

**The weather** (`air::weather`). The 15-day air step cannot hold the weather systems of the middle latitudes; without
them each year repeats the last. They enter as one random field of spread one: how far and how fast the eddies move the
air north or south (`Weather`).

- On a lattice of points `eddy_size` apart on the planet (map metres times the stretch), each point draws a unit normal
  each day, keyed by the seed, the day and the point (`rng::Purpose::Weather`): no state, the same on any count of
  threads. The fast part sums past draws weighted by e^(−age / `eddy_time`) over `weather::FOLDS` e-folds (a red noise).
  The slow part is what a top layer of `h_mix` sums of the same weather and lets go over its heat per K over `top_damp`,
  at sqrt(`eddy_time` / τ) of the fast part's spread (Hasselmann 1976; Frankignoul and Hasselmann 1977). A point reads
  the four lattice points about it, weights over their root sum of squares, so its spread is one everywhere.
- **The wind of the day** (`Weather::wind`): the optional observer reads the weather at the map's middle,
  once for the whole map. It reports the speed toward the south the field times `eddy_speed` with its sign turned (the field is the speed toward the
  north), and toward the east a second field of the same kind (`rng::Purpose::WeatherEast`), the fast part alone, times
  `eddy_speed`: the slow part is a liquid's memory of heat moved across the mean isotherms, which an east-west
  displacement does not move. `eddy_speed` holds for each horizontal part (the eddies taken as isotropic; the east-west
  value is not checked against a measurement). A day's value reads only its own draws, so it is the same on any count of
  threads. Without weather the observer records zero eddy speed.
- Its displacement is the eddies' mixing length sqrt(`mix` × `eddy_time`) (Taylor 1922), its speed `eddy_speed`; soft
  weather (`worldgen::terrain::soft_weather`, `--weather soft`) takes sqrt(`mix` / `eddy_time`). Their ratio, about a
  day, is the eddy's 1 / ω (a wave of about 6 days).
- **Across the open edges** each column beyond is read each day at its latitude less the displacement
  (`Edges::weather`); past a pole, the other meridian's air (`Planet::at`); across the equator, the other half's season.
- **The air it lifts** (`Weather::lift`): air an eddy moves along the warmth's gradient slides along surfaces of equal
  warmth (the baroclinic eddy; Holton 2004, 8.4), so it rises at its speed times their slope: the gradient the node
  feels (`rise::felt`) over how fast the warmth rises with height (`wind::End::rise`).
- **The lifted air draws the low air in** (`air::draw`), which feeds a weather system's rain (P − E = −∇·(q v); Holton
  2004, 3.5; Trenberth 1999). Each day the lifts are summed per block, and the flow on each link between blocks is the
  difference of a potential whose convergence at each block is its lift (the divergent wind; Lynch 1989): a Poisson
  problem, solved by conjugate gradients (`draw::RESIDUAL`). Each group of blocks sinks as much as it lifts. It does not
  cross the open edges (the columns beyond are a held table, and a system closes within the map's air). The flow is
  added to the overturning's (`Pushes::drawn`) and moves as it does, in the same implicit step, its halves carrying the
  static energy's rise (`wind::halves_heat`). `mix` stays whole beside it: the drawn flow's sign is random, so it is no
  part of the eddies' net flux.
- None on a globe (its edges read the strip's last year as the climate) and none on a world alone in one block.
  **Known limits:** inside a block the flow does nothing. Each half carries its sender's air, so the flow also mixes heat
  down the gradient whatever its sign. Rain inside a day is as smooth as the lift. The east-west field supplies one surface
  wind for the island. It has no displacement at the boundaries and lifts no node’s air. The slow part acts on every world, over land too.

### 1.7 Each law takes one step
An explicit step is safe while `dt Σ g / cap` of each node stays within 1/2 (no pattern changes sign in a step;
`solve::sweep`, Patankar 1980). For a diffusion of D m²/s on a cell of side Δ with four borders that is 4 D dt / Δ² ≤
1/2, so a step `dt` is safe down to Δ = √(8 D dt). With the defaults (month 2.59e6 s, year 3.11e7 s):

| Process | Step | D or rate | Safe down to |
|---|---|---|---|
| Pore flow, Darcy (`Pores::seep`) | month | conductivity × 1 m of loose ground / porosity: 9e-6 m²/s for a loam, 8e-5 for the most coarse | 14 m, 41 m |
| The bed's store, Darcy (`bed_seep`) | month | `bed_seep` × the depth it fills / `bed_porosity`: 4.5e-3 m²/s full | 305 m full (sub-stepped below, `deep::flow`) |
| Heat sideways (`land::conduct`) | year | k / (ρ c) of the active layer, about 1.1e-6 m²/s: rock spreads a 2 km cell's heat in about 70,000 years | 17 m |
| Creep (`creep`) | year | `creep` × softness × 1 m: 1.3e-9 m²/s for the softest solid | 0.6 m |
| Erosion and carrying (`carry`, `wear`) | month | the bed lowers `carry` ρ g Q per m of drop a step: at the largest rivers, under half the drop to the next cell | metres |
| Runoff (`flow::runoff`) | month | one pass down the samples' ways: liquid crosses the map in one step | any size |
| The bodies' levelling (`runoff`, `basin`) | month | one level, found exactly | any size |
| The air's exchange with a cell (`air::cells`) | 15 days | implicit in the cell; the air's days run on the blocks | any size |
| Eddies and overturning (`wind`) | day | implicit along lines (`solve::line`) | any size |

The drain to the channels inside a cell (`hill`), the sink into the store and what comes up are exact for any step in
the cell itself. The cells as built are kilometres wide (hundreds of km on a globe), far above every limit of the table,
so each law takes one step.


## 2. Change: substances react inside nodes, faster when hot
Files: `core/src/change/` (the reactor and its step), `core/src/chem/` (the chemistry), `worldgen/src/chem0.toml`
(chemistry 0). Light-driven reactions never run here (`Reactor::lit`): only the cover catches light (3).

### 2.1 The rate law
```
rate    = catalyst · k · exp(−Ea / T) · contact · Π over inputs (share of its phase ^ order) · Π over inhibitors 1 / (1 + c / Ki)
lim     = the least, over the inputs, of (amount / count)      (the scarce input)
contact = what lim would be if each input were all of its phase
extent  = lim · (1 − (1 + p·z)^(−1/p)),   z = rate / lim · time   (1 − exp(−z) when p = 0)
p       = (order of the scarce input − 1) · (1 − its share)   for a gas or liquid; 0 for a solid
```
- **Share, order, extent.** A solid is a phase of its own, so a solid reacting with the air goes like a surface. The
  order is the count, or `Reaction::ord`. The extent is the exact integral of dx/dt = −k x^(1+p) (`kernel::gone`),
  never past the scarce input.
- **Heat**: −ΔH to the node (`Chemistry::dh`). Formation enthalpies are of the solid; a liquid holds its fusion heat
  more, a gas its vaporisation heat too (`Chemistry::dh_at`).
- **The open world** (`Reaction::open`, `change::open_catalyst`): the decomposers' catalyst works as far as the node is
  moist, 1 + (`open` − 1) × d / (d + `wet_depth`), d its liquid's depth in pores and standing (`FlowView::moist`,
  `Physics::wetness`). An air node is not moist. Such a reaction that takes a gas runs only in the node's share whose
  pores hold gas (`Reactor::aired`, 2.3).
- **Sheltered matter**: a reaction that takes a substance held on mineral faces (`Substance::bound`, 14) runs at
  1 − `Texture::shelters` of its rate (4).
- **Inhibitors** (`Reaction::inhibit`, the chemistry's `[[inhibit]]` list): the rate is divided by 1 + c / Ki for each,
  c the inhibitor's mol per kg of all the node's matter (`Reaction::inhibited`; non-competitive inhibition, Segel 1975).
  No rule names a body or a food. The takers' gut reads the same factor when it splits walls (3b); a taker's burning
  (`fauna::gut::burn`) and the cover's upkeep do not.
- `change::rate` is the one rate, also of `Reactor::balance`.
- **Frozen**: a reaction whose open-world catalyst in the node is at most 1 and that would use under `NEGLIGIBLE` of an
  input in a year at T is skipped (`frozen_below`), a speed tolerance.
- **Sub-steps** (`Reactor::react`): the step is halved while the reactions' heat would move the node more than
  `MAX_DT_K`; a reaction that takes heat takes at most `MOST_HEAT` of the node's heat in a sub-step.
- **Books**: `Reactor::made` sums cancelling terms exactly (`math::add_times`); debug builds check each row keeps its
  elements (`Chemistry::keeps_elements`).

### 2.2 Where it runs
`change::step`, each month after life's month (`schedule.rs`), over ground nodes and then air nodes.
- A due node reacts for all the time since it last did, at Flow's last temperature; a ground node's fusion heat on a
  plateau is set aside first (`FlowView::fused`).
- **Sleep** (`clock::Sleep`): then it sleeps until its starting rates would use `CALM` of an input (reactions on a
  `TRACE` of their phase not counted) or warm it `CALM_K` (`Reactor::rest`), at most `sleep_days`. A gain of more than
  `wake_share` of an amount wakes it: it first reacts the time it slept on what it held, then the step. After the law's
  first run node i sleeps at most (1 + i mod m) / m of `sleep_days`, m the steps in it (`change::first_sleep`).
- **Rows** (`change/rows.rs`): the ground nodes under one air node are one task; each node fills a row (changes, gas
  given or taken with its heat and lift, sleep). `Rows::book` (`change/booking.rs`) books them after the parallel call,
  one task per store array (`store::book_by_array`), in row order, so threads do not change the result.
- **Gas of a ground node**: it reacts with its own gas and its cell's share of its air node. What it gives or takes is
  what its reactions made less what it kept, so it never gives more than it holds. Gas given goes to the cell's aside
  node with its heat and latent heat, and the air's next step lifts it (1.4). Gas taken comes down from the air node
  with its heat at the air's temperature; the air gets back its lift. A node gives no more heat than it holds (every gas
  given cut by one share). `Rows::fall` books the potential energy its stack gains.

### 2.3 What gas a ground node touches
- **Open ground**: its own gas and its cell's share of the air.
- **Under standing liquid**: only the gas dissolved there, renewed through the liquid's film in τ = depth / `dissolve`
  (`Reactor::film`, `through_film`). A gas it takes is held at Henry's share (`Chemistry::henry`) × (1 + made·τ/eq) /
  (1 + used·τ/eq). Dead matter under liquid rots as fast as the film brings the oxidising gas.
- **In full pores** (no liquid standing): the decomposers' rot of a gas runs only in 1 − `inside::airless` of the node
  (the land's saturated share, and of the drier rest what it holds over field capacity, filling pores from the bottom
  up; `inside::aired`). Roots in full pores follow the same rule (3). So wet ground keeps its dead matter and builds
  organic ground, as peat builds (Clymo 1984).

### 2.4 Phases and the freezing law
- Phase by melting and boiling points (`Chemistry::phase`, `phase_in`).
- **Freezing point in a mixture** (`Chemistry::melt_in`, `t_melt`): 1/T = 1/Tm − R ln(x) / Lf, x the solvent's mole
  share among itself and its solutes. Only the solvent (the most abundant liquid) is lowered; its solutes are what
  melts below it (11, 12, 6); ice and liquid count together; gases do not count. The same law sets the ground's plateaus
  (`World::thaw`) and Change's phases (`Reactor::phases`).
- **Latent heat**: a gas in the air holds its melting and boiling heat (`chem::Heat::latent_gas`); moving liquid
  carries its fusion heat (`Heat::carried`).
- **Densest temperature** (`Chemistry::dense_in`; overturning, 1.1): the pure liquid's (`Substance::dense`) lowered in
  proportion to dissolved mass per mass of liquid (Despretz's law, `Substance::dense_drop`), no lower than its melting
  point there. Chemistry 0's sea is nearly fresh, so it freezes at its top as a lake does.

### 2.5 Pairs at balance and the sea's carbon
`change::reversible` finds the pairs of reactions where one undoes the other; `Reactor::balance` bisects for the
amount at which a pair runs at equal rates. In chemistry 0, 8 makes the dissolved salt 11 from lime, the carbon gas and
the liquid; 9 turns it back. Every cell that holds liquid starts at that balance with its air (`worldgen::terrain`), so
the liquid stores carbon gas and gives it back when the air thins, with no rule for the sea.

### 2.6 Chemistry 0 in short
One fixed chemistry (handover 6.0): 11 elements, 25 substances, 24 reactions (`worldgen/src/chem0.toml`). `core` and
`worldgen` know numbers only; Earth names are in `library/chem0.toml`, which the core never reads.
`Chemistry::validate` checks that every reaction and conversion keeps elements and mass.

| Number | Role (≈ Earth name, for reading only) |
|---|---|
| 0 | the key liquid (≈ water) |
| 1–4 | air gases: inert, oxidising, carbon gas, methane-like (≈ N2, O2, CO2, CH4) |
| 5 | the fuel, the light reaction's product (≈ sugar) |
| 6 | fat-like store |
| 7, 8, 9 | rock: sand, common rock, lime (≈ SiO2, CaSiO3, CaCO3) |
| 10 | body matter: C120 H198 N6 O107 Ca (≈ tissue) |
| 11 | rock salt, lives dissolved (≈ Ca(HCO3)2) |
| 12 | nitrogen mineral, lives dissolved |
| 13 | the frame or walls (≈ cellulose) |
| 14 | slow organic matter, `bound`: C59 H78 N6 O42 (≈ humus) |
| 15–18 | free elements 6 and 7 and their oxides (≈ iron, Fe2O3, copper, CuO) |
| 19 | element 1 alone (≈ charcoal, coal) |
| 20 | a crystal nothing dissolves (≈ NaCl) |
| 21, 22 | a clay and the clay baked dry (≈ kaolinite, metakaolin) |
| 23 | of the fuel alone; slows reaction 13 (≈ a tannin unit) |
| 24 | of the fuel and 12; slows reactions 1, 2, 7 (≈ amygdalin) |

| Reaction | What it does |
|---|---|
| 0 | light to fuel (the cover runs it) |
| 1 | burning the fuel; in the open world its fast rot |
| 2, 3 | burning and making fat |
| 4 | burning methane |
| 5 | rotting to methane |
| 6 | weathering of rock 8 with the carbon gas into lime and sand |
| 7 | burning or rotting body matter; gives back 12 and 11 |
| 8, 9 | the lime–salt pair (2.5) |
| 10 | fixing nitrogen into 12, paid by burning fuel (`Chemistry::fixing`) |
| 11 | 12 breaking down when hot, its nitrogen to the air |
| 12 | rot of the frame, by the decomposers only |
| 13 | splitting the frame into fuel (needs a gut's catalyst) |
| 14 | body matter to the slow matter 14, beside 7 at a quarter of its rate; gives back 11 |
| 15 | 14 rotting, 25 times slower than 7; gives back 12 |
| 16–21 | fast only in a flame's or kiln's heat: charring the frame to 19; burning 19; 19 freeing elements 6 and 7 from their oxides; baking the clay; element 6 rusting slowly back |
| 22, 23 | rot of 23 and 24 at the free fuel's pace; 23 gives back 12 |

**Conversions** (`Chemistry::build`, `builds`; life only, no rate, paid by work): body matter of 118 fuel + 3 of 12 +
1 of 11; the frame of 6 fuel; 23 of 15 fuel; two of 24 of 43 fuel and one 12. `Chemistry::minerals` are growth's inputs
no reaction burns (12, 11); `Chemistry::materials` the solids life builds besides matter (13, 23, 24);
`Chemistry::curb` the solid that slows a reaction. Nothing adds carbon gas from below: the air's settles where the
light reaction takes it up as fast as rot and burning give it back.

## 3. Life: the cover, light-eaters as a field
`core/src/cover/`. A cell's cover is a node of the store (`Class::Life`), kept with its takers in `life::Cell`; the
chunk of the cell is its one writer and its law books its own side. **Life's month** (`life::month`) runs after Flow's
air and liquid steps and before Change: per chunk the cover's month (`cover::step`), then the holdings' rot and the takers' (3b); then the
flames (3c); then seeds land (`cover::landed`) and young takers land (`fauna::deliver`). All moves go through the cell's
view (`store::Moves`) and `life::book`, with their heat; at the month's end the cover's heat comes to its ground's
temperature.

**What a cell holds** (`Cover`): slots in arrays of `cover::SLOTS` (16). A cell of one patch uses its first
`Config::variety`; a cell of more patches uses all, each patch at most `variety`. Per slot: the mol of five parts
(`life::Parts`, from the chemistry's roles: fuel 5, body matter 10, walls 13, and the curbs 23 and 24,
`Chemistry::curb`); 13 genes (`cover::LIGHT`, `LEAF`, `LMA`, `WALLS`, `STORE`, `FROST`, `MOIST`, `SEED`, `REPAIR`, `FIX`,
`GAS`, `SPLIT_CURBS`, `BURN_CURBS`; units `cover::GENES`, steps and ranges `cover::RANGE`); its starting kind (`root`);
its plants by size group; its line and footing; `net`, `full`, `patch`, `fell`, `in_leaf`. Per cell: seeds lying (`Lying`), cured
leaves (`cured`), patches (`Patch`), `idle`, heat `e`.
- **Masses.** Living cover = body matter / (1 − `WET_TISSUE`) (`Cover::living`). Built cover = body matter + walls
  (`cover::built_kg`); a plant's mass, crown and room go by it. The walls are the leaves' and the stems': a leaf is
  `leaf_walls` of its dry mass wall, so a kg of body matter holds `leaf_walls` / (1 − `leaf_walls`) kg of walls
  (`cover::leaf_per_matter`), no more than all the slot's walls (`Cover::leaf_walls`); the rest are its stems and
  branches (`Cover::walls`), which set its height and conduct its liquid. The leaves' walls are no more state than that:
  they come and go with the body matter. Soft tissue = body matter with the curbs it
  holds (`life::SOFT`, `cover::soft_in`): they leave with it (shed, burnt, seeds), pay no upkeep, do not wear, and are
  no part of built or living cover. Walls pay no upkeep and do not wear, so capacity, capture area, upkeep, wear and
  fixing go by living cover (Ryan 1990). The cover's own burning does not read its curbs (Poulton 1990).
- **A leaf of its own** (`Cover::in_leaf`, `Cover::lit`). A slot's living cover is its rest (living stem tissue, fine
  roots' living tissue) and its leaves, two genes: `LEAF`, the share φ of its living cover that its leaves are in full
  leaf (0.05 to 0.9), and `LMA`, their dry mass per m² of leaf (log10 kg/m²; Wright and others 2004). In full leaf its
  capture area is φ L (1 − `WET_TISSUE`) / LMA for its living cover L (`cover::leaf_area` per kg: derived, no gene). The
  slot holds the share s of its full leaves, `in_leaf`, 1 in full leaf and 0 bare: its capture area is
  `leaf_area` × s L / (1 − φ (1 − s)) (`Cover::leaf`), which is `leaf_area`
  L in full leaf. Its leaves weigh φ s L / (1 − φ (1 − s)) kg (`Cover::leaf_mass`). Slots that join hold the mean of their s by the mass their leaves would have in full leaf
  (`joined_in_leaf`); seeds and new slots start in full leaf.
- **Genes.** The fixing and curb genes are off at or below a level (`cover::OFF`, `cover::on`), and off genes are alike.
  `cover::distance` is the largest gap of a gene over its unit (`cover::UNIT`: its step, a decade for the curbs);
  `cover::niche_distance` the same over `cover::NICHE` (all but the curbs). `cover::mix` means genes by mass; between
  two starting kinds the curb genes stay the heavier's.

**Where a slot stands** (`cover::ground`, `soak::footing`, `flow::shore`). A cell's ground is all of it, land and
ground under standing liquid, by height from the terrain's samples and the levels of its parts at the month's start
(`contract::levels`); before levels exist, its land (`contract::land`). A slot holds the ground above its line
(`Cover::line`, m over the cell's lowest ground). Plants do not move: a rising level stands them in deeper liquid.
- A slot founded by seeds takes at its first month (`cover::UNSET` till then) the line of all the ground its kind may
  hold (`Shore::found`: the highest level of its liquid parts less its roots' reach); with no ground above its line it
  holds the cell's highest (`Shore::holding`).
- `Cover::stands`: share of the cell's ground above its line; `Cover::rooted`: share whose loose ground holds its roots;
  `Cover::on` their product; `Cover::holds` that times its patch's share. Shares are nested over slots
  (`canopy::rings`).
- Roots work on land as its liquid lets them and under the liquid as far as their gas spaces reach (`soak::working`):
  swamp kinds stand out into the liquid (Kozlowski 1997).
- **Plants under the liquid past their roots' reach** (`Cover::airless`, `upkeep::airless`) gain nothing and pay
  upkeep at the yield of fuel without the oxidising gas (`units::FERMENT_YIELD`; booked burnt). `Cover::drained` sums
  the share of their store burnt (newcomers there come with all of theirs); at 1 they die as whole plants (`DROWNED`)
  and the line rises to where none stands so. Their burning slows with the cold, so cold floods kill slower (Kozlowski
  1997; Glenz and others 2006).
- **Ground below its line is taken by seedlings only**: those that join their stand below its line where their roots
  get the gas take ground at self-thinning density and the line falls to hold it (`soak::lowered`, `seed::lines`).

**Plants by size** (`cover/groups.rs`). A slot keeps one pool of matter and up to `GROUPS` size groups.
Each group has a count (`Cover::plants`), a fraction of the stems (`Cover::stem_share`), a fraction of all other
built tissue (`Cover::other_share`) and a standard deviation of individual mass relative to its mean
(`Cover::spread`). The second fraction sets the group's share of capture area. The group's target stem mass
per kg of body matter is 10^`WALLS` × m / (m + `wall_kg`) for a plant of mass m
(`stand::walled`, Poorter and others 2012). This target guides new growth. Losing foliage leaves existing stems
with the same plants.
- Each `seed_kg` of established built cover starts one plant. A new cohort of equal seedlings starts with zero
  spread. A stand placed by mass (`seed::place`) starts with at most the count that fits at that mass
  (`stand::founded`). Kinds placed together (`seed::place_mixed`) each keep their dose and footing. Their mean plant
  mass is the larger of `seed_kg` and D³ / `thin_kg`², where D is the sum of their built kg per m² after taking out
  each kind's fuel. This mass sets both their plant counts and their initial stem walls. Where only the mean is
  known, mass in excess of seed mass follows an exponential distribution. Placing a copy of a grown stand copies
  its size distribution.
- Groups with equal total and stem mass per plant to rounding tolerance become one. When there are too many,
  keep the tallest and heaviest groups and fuse the closest pair of the remaining groups (`groups::fit`, Moorcroft,
  Hurtt and Pacala 2001). The distance is the larger of the relative difference in total mass and the relative
  difference in stem mass weighted by the larger stem share. A merger pools the variances within and between groups
  by count. Relative spread is limited to one, so the inferred smallest mass cannot be negative.
- Proportional losses and growth in uniform light preserve relative spread. Where light falls through a crown,
  take the gain per kg of the smallest plant within each group to be the group's mean gain per kg times the
  gain at the crown base relative to the mean gain (b), both limited by leaf capacity. Growth from reserves
  alone has b = 1. If new growth accounts for a fraction
  f of the final mass, the lower cutoff relative to the mean changes from 1 − s to (1 − s)(1 − f + f b).
  This approximates differences within a group by the gain gradient of its crown. It changes neither the mass
  built nor its cost. Dividing a patch preserves each group's distribution.
- Each group owns a share of the slot's stem tissue and a share of its other built cover. Fresh fuel follows the
  group that made it, and reserves and upkeep follow built mass. Deduct the full reserve before sharing growth.
  Groups share mixed growth by their positive fuel balances and give each group the stem fraction set by its size before growth. The non-stem shares guide leaf
  loss and replacement. Growth from fuel spent on stems alone fills each group's deficit first,
  then follows the contributing groups' marginal stem allocation. Reserve-only growth preserves relative spread.
  Whole-plant deaths remove both tissues together with the same fraction of reserves and fresh fuel. Dividing or joining patches preserves their ownership.

**Height and crown** (`stand::height`, `stand::stem`): stems make a stem of `stem_form` and `stem_solid`, as tall as
`tall` × width^(2/3), the buckling limit (McMahon 1973). The group with the most stem mass per plant sets the slot's height (`Cover::height`). The
crown (`Cover::crown`) runs down from the top the depth its capture area fills at `crown_density` over the ground its
plants hold, no lower than the ground. Conducting walls (`stand::sapwood`): the pipe model, `huber` × capture area of
cross-section as tall as each group (`Cover::lift`; Shinozaki and others 1964), at most its walls.

**Self-thinning** (`stand::thin`, after establishment and after building). A plant of mass m occupies
(m / `thin_kg`)^(2/3) m² in a closed stand (Yoda and others 1963). Each size group's count times this area at
its mean mass gives its demand for growing space. Crown depth for packing is its full-leaf capture area per
unit of that footprint over `crown_density`. The frame holds its space through leaf fall. The leaves actually
present determine light interception.

Groups in the same patch take growing space in order of crown height. A group's footprint must fit in every
horizontal band through its crown. The upper band is the most crowded by the taller crowns already fitted.
At each nested standing area the total footprint of plants confined to it must fit there. Plants that can use
more ground can grow outside that area. Groups at the same height take room in proportion to demand until a
shared area fills. A group can keep taking room in areas that still have space. Tops equal to rounding share
the highest plane in their tier. A lower group can live in a separate layer even within the same slot
(Weiner 1990, Purves and others 2008). Loose ground that holds roots limits establishment, light capture and
access to liquid. A patch whose total demand fits even its smallest standing area needs no crown comparison.

A group of mean mass m and relative spread s has a lower cutoff m (1 − s) and an exponential tail of scale
s m (`Group::survivors`). Cutting off another z standard deviations leaves exp(−z) of the plants, with mean
m (1 + s z) and relative spread s / (1 + s z). The survivors occupy exp(−z) (1 + s z)^(2/3) of the former
footprint. The group retains its raised cutoff, so subdividing a given footprint reduction without growth
removes the same plants and mass. When s is zero the same fraction of plants and mass dies. The dead leave
their shares of soft tissue, walls, reserves, minerals and heat to the ground through the monthly books.
Four groups still approximate a continuous size distribution. Packing uses each group's crown at the start
of a thinning pass. The survivors' mean size sets their crown for the next pass. The sum of separate layers'
footprints can exceed the area of their patch.

**The month of a cell's cover** (`grow::live`): its plants follow the wet strips (`Cover::follow_wet`); each slot finds
its footing. Seeds wear, freeze, wake and establish (`lying::month`). A newly occupied or replaced slot gets
its own footing immediately. The stand thins. Each slot checks its rooted share when the depth it needs
moves by more than one bin. Light passes down the crowns (`canopy::shade`) and the light reaction runs
(`grow::light`). In order from the best lit, each slot sheds, pays upkeep and loses plants (`season::pay`).
After growth (`grow::grow`), shares of the plants on strips change with their gains. The stand thins again,
alike slots merge, empty slots go to the remains, and cured leaves and dead walls fall (`grow::fall`).
The monthly books then close (`life::book`).

**Light** (`canopy::shade`). Flow records the light incident on the plant ground since the last month (`World::light`,
1.4). Each group's leaves hang
at its own height. Its crown occupies at least the footprint set by the self-thinning law. A short crown spreads over
more rooted ground if its leaves need the space to fit within its height at `crown_density`. The ground the group's
roots hold limits its spread. Crowns of equivalent shape on the same ground fill their footprint together.

The ground of a patch forms nested rings of the area its groups' roots hold. A crown with optical depth d covering
fraction f of its rooted ground transmits (1 − f) + f exp(−d) of the light entering its ring. The negative logarithm
of this transmission is its equivalent optical depth across the ring. The light passes through these depths down the
crowns. At each height the crowns share the light intercepted there in proportion to their depths. Light at the base
of the crown includes the shade under its own leaves. Flow and the seedling forecast use the same optical depths to
find the light transmitted through adult crowns. A change in the crowns after Flow can change who absorbs the light.
If the current crowns would absorb more than Flow booked to the original crowns and reachable ground together,
Cover reduces their incident light by the same share across the cell. Light left unused by the reaction warms the ground.

**Roots** (`Cover::root_need`, `stand::need`, `stand::rooted`): a slot needs `root_per_height` times its height
weighted by each group's full-leaf share, with a minimum of `root_least` (Schenk and Jackson 2002). Full-leaf
shares follow the groups' living tissue through leaf fall. The depth guides both where roots can take hold and
where they can work. A point holds roots from `rooted_from` of that need (none) to the need (all), smoothly
between. Each cell keeps its area in `stand::BINS` log bins of loose depth (`World::loose_bins`,
`cover::loose_bins`), and a kind holds their mean (`stand::rooted_share`).

**Drought** (`soak::soak`, `Pores::available`, `cover::activity`): w = (θ − wilt) / (field − wilt) within 0 and 1 (4),
θ the share of its pores filled by unfrozen key liquid (Flow's one store over the loose depth, standing liquid included;
frozen ground w = 0). Activity = min(1, w / 10^`MOIST`): full until about half is drawn (FAO-56's depletion
fraction), then linear to none at the wilting point (Ks; Allen and others 1998). A dry-ground kind stays active longer
and pays: its capacity per kg is 10^`MOIST` times its light gene's.

**Roots in full pores** (`soak::working`, `aired`, `breath`). Up to field capacity every root breathes; what is held
over it fills pores from the bottom up (`Pores::full`); the saturated strips are full. A root below that table gets the
oxidising gas only down its gas spaces, φ = `GAS`: L = (2 D C φ / ((1 − φ) M))^½ (Armstrong 1979), D the gas's
diffusivity (`units::GAS_DIFFUSIVITY`, Graham's law), C its concentration near the ground (`World::near_ground` / RT),
M what a m³ of root burns of it a second (`c_basal` at the burning's pace, `rho_body`), less the depth of standing
liquid. The share of roots above the table or within L below it works (Feddes, Kowalik and Zaradny 1978). Only working
roots draw liquid, so the light reaction is times that share (a flooded plant's pores close; Kozlowski 1997); activity,
by which it wears, is drought's alone.

**Wet strips** (`Cover::strip`, `soak::gains`, `strips_share`, `strips_moved`). Plants on land stand on the saturated
strips (`inside::wet_ground`; pores full, all available) or the drier rest (`inside::rest`); roots and activity run as
the mean by plants there. Seeds take hold on each as a plant gains there; what a slot stored goes to each by gain, so
plants die back where roots fail. Ground that turns saturated or drains takes its plants. A slot's strip share is at
most the strips' share of the land.

**The light reaction** (reaction 0, `grow::light`) sits in the leaf: the gene `LIGHT` is the capacity of a kg of dry leaf of leaf
mass per area `lma_ref`, and per kg it falls as (`LMA` / `lma_ref`)^−`leaf_capacity_exp` (Reich and others 1997; Wright and
others 2004), so a thin leaf is stronger per kg and a kg of living cover holds the share φ of it (`cover::capacity`; the
upkeep of the capacity follows it onto the leaves). It stores `light_yield` of the light caught, at most `cover::capacity` ×
10^`MOIST` mol per kg of living cover per s × its pace (k e^(−Ea/T) over its value at `t_cat`) × activity, all times
(x − `gas_floor`) / (x + 2 `gas_floor`) over its value at `gas_ref`, x the air's share of its gas (`Physics::gas_factor`;
Farquhar, von Caemmerer and Berry 1980): the cover cannot strip the air below the floor. All slots are cut together to
the liquid their roots reach (`canopy::drawn`: each ring's liquid is its slots', shared by what each would draw) and to
the gas of the cell's share of its air node (`life::Books::room`). The light its aside node set aside (`Cover::keep`,
1.4) pays first; the rest comes from its ground, which that light warmed.

**Liquid for gas** (`around::thirst`, `around::pores`): per mol of gas in, its pores lose r = (D_v / D_g)(p_sat − p_v)
/ (`drawdown` p_g) mol of the key liquid (Cowan and Farquhar 1977; Farquhar and Sharkey 1982), p_sat at the ground's
temperature, p_v and p_g near the ground (`World::near_ground`, 1.5), D_v / D_g by Graham's law. The cover does not move
that vapour itself: it opens its pores as wide as its roots' liquid pays for and leaves the film (`Cover::film`) and the
share of the ground's liquid its roots reach (`Cover::reach`) to the ground's evaporation (`World::second_film`, 1.5).
A slot whose fine roots would cost all a leaf gains (`upkeep::root_share` ≥ 1) keeps its pores shut that month.

**Upkeep** (`upkeep::upkeep`, `upkeep_rates`), paid every month by burning fuel (reaction 1) at the burning's pace at T
over `t_cat`: living tissue keeps its liquid, so it breathes in a dry month too (Flexas and others 2006; Atkin and
Macherel 2009). A day:
- per kg of living cover, `c_basal`; per kg of the living cover its leaves stand for (`Cover::lit`), `c_capacity` × what
  its capacity could store in a day, dearer by 1 + (key liquid's melting point − `FROST`) / `c_firm`; times the repair
  factor 1 − `c_repair` + `c_repair` 2^`REPAIR` (`Physics::repair`). A bare slot's rest pays its basal upkeep;
- `c_leaf` per m² of capture area, times the repair factor;
- leaves built anew: the mass of its leaves (`Cover::leaf_mass`) renewed as often a year as they live, 1 / `cover::leaf_life`
  = 1 / (`leaf_life` × (`LMA` / `lma_ref`)^`leaf_life_slope`) years (Kikuzawa 1991; Wright and others 2004), at
  `Parts::living_cost`, as the fine roots are (`upkeep::built_anew`). A leaf's thickness sets both its cost and its life: a
  thick leaf holds less area per kg, lasts longer and costs more to build; a bare slot pays none. This keep is in the
  leaves' keep of "Season and shedding" (`keep_per_kg`);
- `c_sapwood` per kg of conducting walls;
- fine roots: as many kg as the month's drawn liquid needs at `root_uptake` × (1 − φ) (`upkeep::uptake`; minerals come
  by mass flow, Barber 1995), breathing `c_basal` a kg, renewed `root_turnover` a year at `Parts::living_cost` (`upkeep::built_anew`; Gill
  and Jackson 2000). Gas spaces tighten roots against liquid as against gas loss (Colmer 2003; Garthwaite and others
  2008), so they cost more fine roots.
It burns no more than its fuel and the air's share offers; the budget splits what it paid over the seven parts.

**Deaths** (`upkeep::upkeep`) act in order on what the previous cause left. The drowned die first (`DROWNED`), then the
share whose upkeep went unpaid (`SPENT`), then the share 1 − e^(−wear) (`AGE`). Wear uses the basal upkeep of living
cover less foliage, plus the upkeep of conducting walls. Divide that work by their combined mass × `e_life` ×
10^`REPAIR` and multiply by max(activity, `dormant`). This gives background mortality. Short-lived organs have their own
upkeep and renewal over the plant's life (Lanner 2002).

Finally, the share that freezes (`PHASE`, `cover::frozen`) is min(1, (`FROST` − T_night) / `frost_k`)
(`Physics::frozen_below`). T_night is the month's coldest night (`Physics::coldest_night`), T less `night_depth` −
`night_slope` x − `night_curve` x², with x = T − the key liquid's melting point. The drop stays at its deepest (26 K)
below x = −26 K and at zero where it would pass zero. The
mean hides the nights and cold spells, which lie 10 to 26 K below it, deeper in a colder month (Prentice and others
1992). A plant hardens as its season cools as far as its kind allows, so its range ends where the year's coldest night
passes its gene (Levitt 1980; Sakai and Larcher 1987; Woodward 1987). Hardiness is paid every month (`c_firm`). The
leaves freeze at their own limit (`cover::leaf_limit`), never below their plants' (`FROST`): a thin leaf has no
hardiness of its own and freezes `leaf_thin_k` below the key liquid's melting point, a thick leaf hardens with its
plant's stems and buds (Sakai and Larcher 1987; Larcher 2003). With h = clamp((`LMA` − log10 `lma_thin`) / (log10
`lma_hard` − log10 `lma_thin`), 0, 1) the limit is `FROST` + (1 − h) × max(0, melt − `leaf_thin_k` − `FROST`). The
leaves' frozen share (`cover::frozen` at that limit) is lost each month; the plants that die take their leaves with
them (above), so of the leaves of the plants that stay the share (leaf share − plant share) / (1 − plant share) dies
and drops as in "Season and shedding", counted as frozen (`PHASE`); stems, fuel and plants stay. Dead plants no taller than
`surface_m` stand as cured leaves (3c), their fuel to the ground. Each canopy group dead of all but wear adds its fallen
crowns to `Cover::fell`.

**Season and shedding** (`season::pay`, `kept`, `floor`). Each slot reads the leaf-weighted light at the tops and
bases of its groups’ crowns. It evaluates photosynthetic capacity at both levels. Between them the compensation
point follows e^(−z), with `Slot::layer` the logarithm of the ratio of top to base light.
- **In season**: its top leaves' gain, less their fine roots' share, beats a kg of leaf's month of keep with the walls
  that feed it (`upkeep::keep_per_kg`) and the share of the leaves' building that the month's coldest night freezes
  (the leaves' frozen share × their share of a kg × `Parts::living_cost`: a kg built into a frost loses its building).
  A slot whose nights kill its leaves is out of season and builds none until a leaf pays.
- **Full** (`Cover::full`): one more kg at its layer's bottom would not pay. It sheds the layers that do not pay (Monsi
  and Saeki 1953; Hirose 2005) and builds no more living cover.
- **Out of season**: no leaf pays until the season comes back, after `Cover::idle` × months a year. The cell remembers
  water limitation with a one-year time scale. A month contributes the built-mass-weighted loss of root activity,
  counting fully dry months as one and partially active months proportionally. Bare ground counts months with no
  available moisture. Before
  the month's upkeep it keeps the share of its leaves whose loss over those months is less than building them anew
  (`Parts::living_cost` of the leaves' mass; Kikuzawa 1991), no more than its fuel keeps through them after its rest's
  upkeep; the rest of its leaves it drops (`s` falls by that share). The leaves' keep is what a kg of living cover
  costs less the basal upkeep of its rest, which it pays either way. With no gain its leaves are alike: all or none.
- Shed soft tissue and leaf walls (`Cover::leaf_walls`) follow each size group's share of soft tissue. The share of
  groups no taller than `surface_m` stands cured (`season::shed_to`). The rest goes to the remains. Stems, fuel and
  plants stay. A bare slot's rest stays and pays
  its basal upkeep from its store, builds nothing and exudes nothing; once a leaf would pay again (known from its
  leaf genes) it can spend the fuel left after the month's upkeep to replace leaves up to full leaf
  (`build::LeafPlan`), then replenishes its reserve before it can grow stems, build seeds or expand.
- **Order in a month**: season test, then the out-of-season drop, then the leaves the night freezes (of what is left,
  so a leaf is lost once), then the upkeep, in which the plants that freeze die whole. The share of its leaves a slot
  lost to the cold and the season (capture area; `Ran::fell`) is the table word `fell` of the page's kinds.
- One idea with two causes: a slot sheds living cover when it does not pay, and the leaf's share of it is what it
  drops out of season (`s` falls, the rest stays), while a layer in its own shade in season is shed from the whole
  living cover alike and `s` stays (the stand prunes itself).
- `Cover::net`: stored less upkeep per kg, a running mean over a year.

**Growth** (`grow::grow`, `build::Costs`, `build::build`, `build::frame`), in season only:
- The full reserve is 10^`STORE` kg of fuel per kg of current built cover, converted to moles for the fuel account.
  It follows surviving tissue after loss and rises again as the stand rebuilds. Replacement leaves can draw on
  this reserve. Ordinary growth pays `c_copy` a kg by burning fuel and funds the reserve for any new tissue, whether
  it stays in the stand or leaves as seed.
- **Minerals** (`grow::shares`, `build::wants`): each patch's slots share its share of the ground's. Requests include
  leaf replacement and the ordinary growth the fuel left over could support while holding the new reserve. Where
  the ground holds enough, share by what each slot would take. Where short, share by fine roots (Casper and Jackson
  1997), up to each slot's request.
- **A kg** (`cover::built_shares`): matter, and walls at `leaf_per_matter` for its leaves plus 10^`WALLS` ×
  `stand::walled` per kg of matter for its stems, and of soft tissue the shares 10^`SPLIT_CURBS`, 10^`BURN_CURBS`
  as 23 and 24 (none where off). For each group, divide its fuel by the cost of a kg of body matter with its leaf
  walls and soft parts plus the cost of the stems it builds with that kg. Both costs include the new reserve, their conversions
  and building work. The slot runs one set of reactions using the stem ratio weighted by the body each group can
  build. Each group receives its share of the body and the stems its own body calls for.
- **A fixer** (`FIX` on) makes the mineral its growth lacks by reaction 10, at most 10^`FIX` mol per kg living per s at
  the reaction's pace and its activity, paid in fuel.
- **Stems alone** (`build::frame`, `frame_deficit`) grow from fuel above the full reserve. Each group pays its own
  deficit from its share of that fuel. With leaves present, its remaining fuel supports additional stems according
  to its non-seed share and ordinary stem fraction. The gas available for building work can reduce each group's
  request by the same fraction. When additional foliage would pay, the frame uses what remains after mineral-limited
  growth. In a full canopy it precedes seed production.
- **Exudation**: in season the fuel over its full reserve it could not use goes to its ground (Jones, Hodge and Kuzyakov
  2004), where the open world rots it.

**Seeds.**
- **Made** (`build::build`): the share `SEED` of normal growth. In a full canopy the fuel left after stem growth
  goes to seed tissue. Seeds carry soft tissue with its leaf walls, up to the amount just built. Each seed carries fuel at its `STORE` gene,
  so a fuel shortage makes fewer seeds, and one generation's mutation applies
  (`life::kin::mutate`: noise × step × `mut_size`).
- **Dispersal** (`life::lot`, `seed::send`): `seed::LOTS` lots, each from a point drawn evenly over its cell, moved by an
  isotropic Gaussian of `kernel_near` or (chance `kernel_far_share`) `kernel_far` (Clark et al. 1999); what lands in its
  cell or off the map stays. Draws are keyed by the cell and the genes to 1/`KEY_STEPS` of a step
  (`rng::Purpose::Cover`), not by slot index.
- **Landing** (`seed::land`): after every cell's month, cell by cell in order; their potential energy is booked once
  per cell and way (`store::life_sent`). They **lie** (`Lying`) in up to `GROUND_LOTS` lots at the cover's temperature,
  in the cover's node: a seed joins the most alike lot of its kind within `APART` × `alike` (`life::kin::kin`), else an
  empty lot, else the two nearest lots by niche join.
- **Lying** (`lying::month`, first in the cover's month): of each lot the share its wear gives dies (upkeep at full
  activity × `dormant` over `e_life` × 10^`REPAIR`) and the share frozen below its frost gene at the ground's mean
  temperature (in the ground the nights are evened out). Of the rest min(1, a ×
  pace × working roots) **wakes**: a = (w / 10^`MOIST`)^`dormancy` (`Physics::activity`; full under the liquid), pace
  over its value at `t_cat`, working roots those of its first roots on its kind's ground (Bewley 1997). Seeds under the
  liquid past their reach wait.
- **Establishment** (`lying::establishment`). Before any new plant joins a stand, all waking lots face the
  same adult canopy. Each patch divides its ground into nested rings of suitable rooting area. On each ring
  existing plants reserve their footprints on the ground their roots hold, including after leaf fall.
  The sum of their demands over the ring leaves the space for waking plants at the footprint of a
  seedling. This pools space within a ring, just as liquid is pooled there. The light under the adult leaves follows
  Beer's law and falls further through the seedlings' leaves. The forecast limits gain by light, capacity,
  working roots and available liquid. Only the share of a lot standing in liquid draws from the pond.
  The forecast compares the gain after root costs plus the seed's reserve to
  the cost of keeping it alive for the month. The supported fraction can join standing cover. This forecast
  spends nothing. The month's actual reactions book the exchanges of the admitted plants once.
  Failed sprouts pass to the remains. A viable packet refused a slot stays in the seed bank.
- **Lodging** (`seed::admit`). In each patch the established share joins its kind's slots within `APART`
  × `alike` in every gene, shared by their built cover. Otherwise it founds a slot where one is free.
  To make room, the law compares two resident niches with the option of fitting the arrival to a resident niche
  in its patch. The cost of representing two niches by their mean is the sum of squared differences in niche gene
  units times the product of their built masses over their sum. A small packet thus has little weight in the choice.
  The resident pair with the lowest cost joins if its cost is strictly lower than every fit for the arrival.
  Equal resident costs use slot order. If the patch is full, the pair must be in that patch. If only the cell is
  full, the pair can be in any one patch. A viable packet that finds no room stays in the seed bank. Upkeep and
  competition determine the deaths of standing plants. A deliberate placement (`seed::lodge`) can replace the
  patch's slot with the greatest running deficit, or join two resident niches to make room.
- A slot is bookkeeping: every law acts on the stand, so a slot cut into alike slots ends each month as the uncut one
  (`core/tests/stand/`). Selection is between slots and cells (`core/tests/cover/`).

**Patches** (`cover/patches.rs`). A cell's ground falls into up to `PATCHES` patches, each a share (`Patch::share`,
summing to 1) and an age; each slot stands in one (`Cover::patch`). A patch is a stand of its own (Watt 1947; Shugart
1984): its plants hold, shade, crowd, fill crowns and merge within it alone. Soil, liquid, minerals and air stay the
cell's, each patch drawing its share; light caught is found per patch (1.4); seeds lying are one pool. The laws know no
place of a patch; for pictures a patch past the first takes its share of the cell's land samples (the cover lives on
the land: no liquid stands over them, `flow::dry_at`; `inside::patch_ground`) on the ground the edit that made it
touched (`Patch::foot`): those nearest the centre of its brush (`Footprint::Near`,
which may lie outside the cell, so the patch is the part of the cell the brush covered: a clearing, a burial under an
impact's blanket, a blast), or of a flood's dead (`Footprint::Flood`: its middle, the level of its surface there, the way that surface rose over
the ground, and its reach) first those under its surface within its reach, the deepest under it first (ties: the
nearest first), then where its share is larger the nearest of the rest: the flood stood deepest, longest and with the
most force where its surface lay furthest over the ground, so the dead lie there, on the deep ground of the cells about
it alike (across a cell's edge), and a hill it left dry lives. A surge's surface is level (the open liquid's level run
up the land: the deepest ground is the lowest); a deluge's sheet ran down the land and stood higher up it, so its
surface is the straight slope through the levels it stood to over the samples it drowned (`inside::flood_foot`, by the land each
drowned, least squares): the lowest ground a hand's breadth under the sheet's thin downstream end is not where it stood
deepest; else those
nearest its sample (`Patch::at`). Where a patch joins another, the larger keeps its ground. **Known limit:** a cell
under two brushes of one stroke takes the part nearest one of their centres.
- **Once a year** (`patches::year`): patches age; alike ones fuse, the younger into the older (same starting kinds hold
  them, `HOLDS`; mean height by stem cross-section within `ALIKE_HEIGHT`; built cover per m² within
  `ALIKE_COVER`). Lorey's mean height weights each group by count times stem diameter squared. The
  equivalent weight count times height cubed avoids finding the diameter again. Slots meet their kind,
  a patch over `variety` slots folds (`patches::fold`); then gaps open.
- **Events** (`patches::hit`, `open_event`, `carve`, `settle`) are for a share of a stand hit at once, never one plant.
  An event that hits and leaves at least `EVENT_LEAST` of a patch makes what it hit a new patch of age 0 about a drawn
  sample (`patches::point`); one that leaves less hits it whole. Room is made first (`seed::room`); with all `PATCHES`
  in use the new patch joins the one most alike to bare ground (`patches::open`).
- **Gaps** (`cover/gaps.rs`): before event mortality, each patch estimates the canopy base as the mean of tall groups'
  crown bases, weighted by stem cross-section. Each group's crown depth uses its full-leaf area per expected footprint
  in a closed stand. Groups taller than `surface_m` that reach that base add the footprint of the plants they lose to
  `Cover::fell`. At year's end the patch sums its fallen crown area. Where that share is an event's part, it becomes a
  gap (`rng::Purpose::Gap`), taking its share of the plants below the canopy (`Cover::part`). A slot that empties passes
  its fallen crown area to a survivor in its patch, if any. Fallen crowns are forgotten each year.

**Edits of the cover** (`World::edit`, `edit::Act`; handover 11): an edit runs the month-start passes, then acts on the
cell under its place (`World::cell_under`).
- `Clear` (`World::clear`): the share s becomes a new patch of age 0 on the part of the cell nearest the centre of its brush (`about`), every
  patch giving s; s of every slot's amounts and plants goes to the ground with its heat (`Cover::cut`, booked as
  deaths); seeds lying, cured leaves and dead walls stay.
- `Flatten` (`World::flatten`): a clearing as a blast from a place makes it (the page's Meteor shower, wasm `wreck`: under
  each impact's blanket, `edit::BLANKET_RADII`, the plants are buried and cleared, `Clear`; past it, out to its blast's
  reach, `edit_blast_radii` (3) radii of its crater, felled; its heat reaches as far): of the walls of the plants taller than `surface_m` the share `edit_stand` lies dead on the new
  patch (`Patch::snag`, booked as a flood's standing dead are), the rest as remains; seeds lying stay. The patch keeps
  how its dead walls lie (`Patch::lie`): the mean by amount of a unit vector foot to top along each trunk, felled
  pointing away from the blast (as at Tunguska: Florenskiy 1963), none for one standing; dead walls that move between
  patches carry it, so its length is the share lying. Lying trunks rot to remains as the standing dead fall
  (`grow::fall`); **known limit:** the flames burn them as standing dead.
- `Split` (`World::split`): a control; s of the first patch becomes an alike patch, nothing dying (`core/tests/stand/`).
- `Plant` (`cover::place`): seedlings of a kind in the newest patch, as seeds lodge.
- `Grown` (`cover::place_grown`, `cover::grown`): the world's grown stand of a kind (its slot with the most built cover
  per m² of its ground), amounts and plants per m², from the outside node; as `Plant` where none stands.
- `Strike` and `Heat` are the flames' (3c); the ground's edits are in 0.
`ew run` edits at a year's start (`--clear`, `--split`, `--plant`); the page between months (wasm `brush`).

**Books and budget** (`cover/budget.rs`): what its parts and seeds hold as fuel (`Parts::content`) changes only by
flows booked where they move (`cover::BUDGET`, `Counters::cover_budget`): stored, seven upkeep parts, building, shed,
died, exuded, seeds, seeds died, takers, placed, rounded, burnt. What rounding leaves below zero is set to zero and
counted (`Counters::rounded`); more fails a debug assertion. For the tape only, read by no law: `Counters::seeds`,
`cover_lost`, `grown_last`, `ran_month` (`cover::Ran`).

**To the rest** (the contract, 0): it takes liquid and minerals from its ground and gases from the air, gives gases
to its aside node and its dead to its ground, each with its heat. Takers take a size group's soft part or frame, the seeds
lying or the holdings (3b) (`contract::take`, `contract::Layer`), each part in proportion. They use the stocks shown at the start of their take and each size group keeps its remaining tissue; work pressed on a cell breaks it
(`contract::press`). What stands on its cell (`Cover::stand`, `contract::Stand`: mass, capture area, absorbed and kept
light) shades (1.4) and holds the ground (1.3).

**Known limit**: a leafless plant keeps its whole rest alive from its store; a real one lets part of it go dormant.

## 3b. Life: the takers, as a field
`core/src/fauna/`. A cell holds up to `fauna::FS` slots (`Fauna`, `life::Cell::fauna`), each one kind in two groups,
adults and young: per group a real count of members (whole below `N_WHOLE`) and three amounts in mol: its store (fuel,
5), its body and its prenatal matter (both body matter, 10; `fauna::STORE`, `BODY`, `PRENATAL`); per slot its heat, its balance (`Fauna::net`), 15 genes (`fauna::MASS`, `CHILD`, `YOUNG`, `ENZYME`,
`REACH`, `KEEP`, `COAT`, `REPAIR`, `ROAM`, `FORAGE`, `CROWD`, `WARM`, `FAITH`, `STRENGTH`, `FEAR`; `fauna::RANGE`) and its starting kind. Living mass is the body's matter / (1 −
`WET_TISSUE`); that liquid is not booked. The prenatal matter is paid for and not yet born: it is no part of a member's
living mass (`Members::living`). They are part of the cell's life node (one writer: the chunk), reach the land
only through the contract (0; `cli/tests/sides.rs`) and book as the life (`life::Books`, `life::book`). They live on
its land (`contract::land`); where it goes under they find nothing and starve.

**What the page shows of a body comes from one place in the core, `fauna/show.rs` (the stride and top sprint of a member, what each slot did in its month); no law reads it.**

**One month** (`fauna::step`), right after the cover's on the same cell, group by group (a young member is a body of
its own mass):
- **Body and pace** (`body::body`): a member stands at its `KEEP` gene where its ground (`contract::place`) is colder,
  else at the ground's temperature. Upkeep, gut and growth run at its burning's pace there over that at `t_cat`
  (Gillooly et al. 2001); work (walking, chewing, clipping) at the pace over that at `WORK_T`, at most 1, the
  temperature its rates were measured at (Bennett 1980, 1990).
- **Tissue** (`body::tissue`): a body burns the share of a mammal's tissue burning that its `KEEP` gene gives: `c_ecto`
  where it keeps no more than `t_cat`, 1 where it keeps `WORK_T` or more, between them by the heat it keeps above `t_cat`.
  Mammal tissue burns about 4 times a reptile's at the same temperature (leakier membranes, more mitochondria; Else and
  Hulbert 1981), and the whole animal 5 to 10 times (Bennett and Ruben 1979), so the cold-bodied line stands at about a
  quarter of Kleiber's at the same pace (from memory). The share scales the rest, the field activity and the lifetime
  energy per kg (`e_life`) alike: tissue that burns a quarter as fast wears out after a quarter of the energy, so what a
  body's wear sets is its pace (its temperature), the same for every body.
- **Upkeep at rest**: (`c_basal` + `c_muscle` + `c_strength` max(`STRENGTH`, 0)) m^`upkeep_exp` a day × tissue × pace × repair
  factor (Kleiber 1932; Elia 1992), plus `c_capacity` of the fuel its gut's capacity (`ENZYME`) could free. Strength is paid by
  every member that holds it, whether or not it kills.
- **Field activity** (`body::field_activity`): a free-living body burns the field metabolic rate of mammals,
  `c_field` m^`field_exp` a day at `WORK_T` (Nagy, Girard and Brown 1999), at its work's pace
  (the pace at its body's temperature over that at `WORK_T`, at most 1): 2.4 to 2.9 times Kleiber's rest; in its tissue's
  share, so a body that keeps no heat burns the cold-bodied line (free-living reptiles burn about a quarter of a mammal's
  rate at the same temperature, Nagy 2005, from memory). Its rest is not
  all of it: its locomotion, standing, vigilance, quarrels and keeping warm add the rest. The model walks its hops and its
  way to liquid by their own law; this term is the line less the heat of digesting (`feeding_heat` of the rate) less
  Kleiber's rest at its pace, in its tissue's share, less the mean power of the walk of its searching (`walking` ×
  `busy` × `move_work`: the line holds that locomotion, so it is booked once), none below zero. It adds to the body's heat
  balance with its rest, its digesting and its walk (`Body::made`), so the heat its coat loses is met by it first. A
  gut's capacity and the repair gene come on top of it, so their cost is paid. A body that keeps no heat has a line a
  fraction of a mammal's: its walk is the same work a metre, so the walk takes the whole of its field term and the rest
  of its walk is a cost on top of the line.
- **The weight of the unborn** (`body::body`): a member carries the living mass of its group's prenatal matter over its
  members, and its field activity and the work of every metre it walks (`Body::per_m`) are larger by that mass over its
  own.
- **The walk while it searches** (`body::day_range`, `Body::walking`): a member walks `c_day_range` m^`day_range_exp`
  m a day (the day range of herbivorous mammals, Garland 1983; Carbone et al. 2005) over its working time `busy`, at
  the share of its work its body keeps. The ground it clips is the bites' (the take, below); a body eats at feeding
  stations and steps on, so the walk is longer than the strip its bites clip.
- **Digesting heats** (`gut::Gut::digestible`, `Body::fed`): once the bite is known, digesting it heats the body by the
  share `feeding_heat` of the energy it digests (the fuel and body matter it took that is open (`Gut::shut`) and the fuel its splitting of walls
  makes; Blaxter 1989; ARC 1980). That heat adds to its rest and walk in its heat balance: it is burnt by the order of
  digestion below, a body held warm that makes more than its coat loses sheds the rest as vapour, and it wears the body
  as any burning does.
- **Reach** (`take::layers`, `take::reachable`, `contract::slots`): each size group of cover as its soft part (its soft tissue,
  its fuel and the walls of its leaves, so it breaks at the walls' stress) and its frame (its stems), standing in the crown fitted by the light law (`cover::canopy`), and the seeds and the holdings lying. A member of length L = (m / `rho_body`)^(1/3) searches
  ± `fauna::BAND` decades about `REACH`, no higher than `reach_len` L, no lower than `bite_floor` L over the snow
  (`contract::reached`); seeds and holdings only where its floor and band reach under `contract::GROUND_M`.
- **A jaw cuts** (`contract::cut`) a stem of width d where `jaw` m^`jaw_exp` N is the frame's stress for a cut
  (`Substance::shear`) over `stem_solid` π d² / 4. A stand holds (d / D)^`thin_exp` of its frame in stems thinner than d
  (Shinozaki and others 1964; West, Brown and Enquist 1999), D its size group's main stem (`Sizes::stem`).
- **The take** (`take::scheme`; Holling's disk law, Holling 1959): it walks at v = √(`walk_froude` g h), h = `stand_lengths` L its hip
  height (Alexander and Jayes 1983), a bite clips A = (`bite_breadth` m^`bite_exp`)² (Illius and Gordon 1987; Gordon, Illius and Milne 1996)
  in `bite_time` (Shipley et al. 1994), so it clips a = 1 / (1 / (v L) + `bite_time` / A) m²/s for `busy` of the day
  (T), and chews with P = `chew` m^`upkeep_exp`. A layer of D kg/m², w reached, b J to break a kg (`Shown::breaking`,
  `life::breaking`), gives I = T a w D / (1 + a Σ w D b / P) kg a day, the sum over the layers of its diet.
- **The diet** (`take::diet`; the prey model, MacArthur and Pianka 1966; Charnov 1976; Stephens and Krebs 1986): of the
  layers a member reaches, each holds e J a kg that it digests (gross, as the heat of digesting, `feeding_heat`, is the
  same share of every layer's): its fuel and body matter (`Reach::energy`) and the fuel its walls make (`Reach::walls`,
  `Reach::per_wall`) by the share d that its gut splits, and takes h = b / P s to break a kg (of prey, plus the time of a kill a kg, below). The fuel and body matter of
  a layer that holds walls (its leaves) sit inside cells: they count by the share `gut::freed` (`Physics::chewed` of the
  cells, which chewing breaks, and of the rest the share d / `Physics::split_open`, at most 1, whose walls are split); those of prey, with no walls, count in full. A gut splits walls at most
  as fast as its capacity, `Body::gut` mol a s, so d = min(1, capacity / the walls a s a member would take of a diet
  that counts walls in full): a layer rich in walls does not rank high, and does not set a high rate that shuts out the
  soft layers, for a gut that cannot split them. The layers are ranked by profit e / h and taken from the best down while
  a layer's profit is more than the rate of those taken before it, Σ a w D e / (1 + Σ a w D h) J a s (Holling's disk
  law); a layer out of the diet is met and chewed by no one. The diet is chosen at every step, so as the layers that pay
  run low the diet widens within the month: a member leaves the frame (b ≈ 80 kJ a kg, against 3 to 10 for leaves) while
  leaves are plentiful, and takes it once they are not. In `take::SUBSTEPS` steps each layer falls by S
  (1 − e^(−k Δ)), k = Σ n I / S, at midpoint rates: never overdrawn, shared by rate. Then one bite of each layer for all
  (`take::bite`, `contract::take`).
- **Two needs** (`fauna::Use`, `take::diet`; animals regulate their intake of each: Raubenheimer and Simpson 1993, from
  memory): a body needs energy to burn and store, and body matter to build with, both counted in J as burning them frees
  it, and its gut takes up no more than G J of all it digests in a day, used or not (`Body::intake`; Kirkwood 1983).
  What it takes counts only as far as it can use it: body matter fills the need for matter first and counts for energy
  over it; fuel and split walls count for energy alone. A day has up to two diets, the diet above, by all the energy, and
  a diet ranked by body matter alone (the same zero-one rule, a layer's matter for its energy, a layer with none not
  taken), and their times are solved as one (`Use::day`). With E the need of energy and B of matter: the first diet alone
  where it meets both (`Use::filled_in`); else the two times that meet both exactly, nothing wasted, where the working
  time and G allow them; else the energy need first, then the most matter that time and G allow, past the energy need
  where the diets are that poor in matter. Where the first diet finds nothing and energy is lacking, the time left goes on
  it, searching. The fall of the layers, the searching, the walls and the time out are the sums of the two; the share of
  the walls the gut splits is one for the whole day.
- **Prey and the kill** (`take::layers`, `take::visible`, `kill::kills`): where a cell holds a taker of `STRENGTH` over 0,
  each group of its takers is one more layer beside the cover's: its stock the members' body matter (their prenatal
  matter with it) and store, its
  energy that of fuel and body matter, its break that of body matter as living tissue (`life::breaking`). A member
  subdues a prey member of up to max(`STRENGTH`, 0) m kg (a `STRENGTH` at or below 0 is none; its range runs to -1, so its mutation walks unbiased about a plant-eater's start of -0.5 instead of creeping up from a floor at 0; Carbone and others 1999), none of its own starting kind, and meets it
  over c_hunt m^`hunt_exp` m² a s at its pace of work (Pawar, Dell and Savage 2012): a strip 2 d wide at its speed v, so it
  sees d = half that area a s over v, m, in the open. Prey get away: of those a hunter meets it takes the share `catch`, the
  same for every kind (hunters mostly fail: wolves make 0.21 kills per encounter with prey), so it takes what
  it meets over c_hunt m^`hunt_exp` × `catch` m² a s (`Body::hunt`), and one that got away can be met again. The cover hides prey: a line of sight of length x through capture area
  a per m³ stays clear with the chance e^(−a x) (Beer's law, the cover's own light law, `cover::canopy`), a the capture
  area of the cover between the ground (over the snow) and the height of a member, its length (m / `rho_body`)^(1/3), over
  that height (`contract::leafage`, each size group's capture area spread over its crown, `contract::reached`). The width a hunter
  detects at is the integral of that over its sight, (1 − e^(−a d)) / a, of d in the open: its search of the layer is cut by
  that share over d. On bare ground nothing changes; in dense low cover a small prey is hard to find and one standing above
  it is not. A walk senses the same cut. Prey are found only while they are out: a layer of prey is met at that rate over the
  share of their working time its members are out, searching and handling (`take::scheme`, `Rate::out`: the share of
  its day an eater eats, so a member that is filled in a part of its day is out that part; the one the
  step before, all of it at the first), a resting member in its shelter being hard to find and the risk of a prey growing
  with its activity (Lima and Dill 1990; Werner and Anholt 1993); hunters and prey work in the same part of the day. A
  prey that needs little food is hard to find; one that must search the whole of its working time is as open as before.
  Each member taken costs the hunter a handling time besides the time to break it: h = `c_kill` M_taker^`kill_exp_taker`
  M_prey^`kill_exp_prey` s (chase, subdue and eat; the allometry of handling time over functional responses, Rall et al.
  2012; Pawar, Dell and Savage 2012), which is h / M_prey s more a kg in the handling of the layer (`take::kill_time`, `Eater::kill`),
  in the diet's ranking and in the disk law alike: a hunter kills at most 1 / h members a s, and a small member costs nearly the
  time of a large one, so a kg of small prey pays less and the diet drops it where larger prey are met often enough (Carbone et al.
  1999). A taker that has no mass takes no time.
  The scheme's share f of a group's stock is f of its members: a kill takes whole
  members (a binomial draw below `N_WHOLE`), each with its share of the group's amounts and heat, given to the eaters as
  what they took; the dead are counted as `TAKEN` and the books are kept on the same node. The dead's share of what the
  group took in the month, with its walls, goes to the cell's remains and its heat to the ground, as the group's leavings
  do (a month's food is far over what a belly holds, and hunters leave the gut); they were alive part of the month and
  burnt some of it, and none of that burning is booked.
- **Satiety** (`satiety::usable`, `take::scheme`; chemostatic regulation: Conrad 1964; Mertens 1987; Illius and Gordon
  1991): a member digests no more in a day than its body can use and its gut takes up (`Use`, over the month). Its need
  of body matter is what the tissue it can build at the most holds (`grow::tissue`: a young member its cap of growth less
  the share it holds back near its adult size, an adult the share of its cap that bears newborns). Its need of energy is
  the rest: what it burns at full work (`Body::heat`: its rest, its walk over its working time and the heat of its coat),
  what building that tissue costs beyond its matter (the work, `c_copy`, and of an unborn its burning before birth) and
  the room left in its store under `store_most`. The heat of digesting, `feeding_heat`, is on top of both. The most its
  gut takes up, G = `Rates::intake` × `c_intake` m^`intake_exp` a day (the most mammals and birds are seen to digest:
  Kirkwood 1983), runs as its field rate does, at its tissue's burning (`fauna::tissue`) and its pace of work, so a cold
  body's gut takes up less. An eater filled before its day ends eats and searches only that share of it. So the other
  eaters of a layer find what one leaves, a layer is taken only as far as it is eaten, and prey is killed only for what is
  eaten: a taker with a full store takes what it burns and builds, not what it meets (Holling 1959's satiation, a predator
  that stops when full).
- **Heat**: held above its ground it loses g (T_b − t), g = `meeh` m^(2/3) / (`r_air` + `COAT` `r_coat`) (Meeh 1879;
  Scholander et al. 1950). It makes its rest and its walk (`c_move` (m / `move_ref`)^`move_exp` J per kg and m; Taylor et
  al. 1982); where that is less than its loss it burns more, where more the excess leaves as vapour. At its ground's
  temperature all its heat goes to the ground.
- **Rest in the remains** (`fauna::shell`): outside `busy` it sits in the remains on its ground (`contract::remains`,
  shared alike by the cell's members, no more than it searches in a day), a spherical shell about its surface, radius r
  = √(A / 4π) to R³ = r³ + 3V / 4π, passing (1/r − 1/R) / (4π `litter_k`) K/W in series with its coat. It loses no less
  than it makes there.
- **Thirst** (`fauna::thirst`, `contract::liquid`): it drinks open liquid only (standing, run over the cell, and the soft
  solid at its fusion heat) and has the liquid of what it eats. Its need: the larger of `drink_least`
  m^`drink_exp` kg a day, the whole water flux of a free-living mammal with its evaporation in it (Nagy and Peterson 1988;
  it goes back to the cell unbooked), and the cooling vapour at its work (`Body::vapour`): the two are not added. Slots share by what they ask. A
  slot still short walks to the nearest cell whose open liquid holds its shortfall and back (`fauna::way`,
  `contract::to_liquid`), as often as `dry_most` allows, paying the walk. The liquid of what it eats comes with its
  work, and it does the most work at which its need is met (`thirst::work_one`). Where no work meets it, it does the work
  at which the lack is least (none, all, or where the vapour passes the least flux), and its members die by the share of
  the need unmet there (`LACK`). Vapour leaves the cell's liquid then
  the soft solid for its aside node with its latent heat (`contract::vapour`). Fetched liquid is taken from the far cell
  after every chunk ran and given to the cell it was carried to (`contract::fetched`); the potential energy of the world's
  matter changes by what each stack gains or loses, booked once for each cell from its net mol (`flow::gain`).
- **Digestion** (`gut::digest`): the gut splits walls into fuel (reaction 13, which takes the key liquid) up to
  capacity × living mass × pace, slowed by what it took that slows the splitting (23 in chemistry 0;
  `Reaction::inhibited`, per kg of what it took). The burnings of the month give the key liquid as they go, so the
  splitting uses what the ground holds molten and what that burning gives, and the ground is lessened by the rest
  alone. The splitting makes the fuel the burning needs and the burning gives the liquid the splitting takes: where the
  ground is short of it, the gut splits the most walls whose liquid, less what is then really burnt (of the fuel there
  is, with the gas the air offers), the ground holds (`gut::wet_split`). So a gut on frozen ground splits walls, and the
  ground is never overdrawn. It burns first the fuel it took and split, then body matter it took
  (reaction 7, minerals to the ground), then its store, each within `Books::room`. Unburnt fuel goes to store; unsplit
  walls and other solids to the ground; unburnt matter to growth. The fuel and body matter that sat inside cells with walls
  (`take::bite`: a layer that holds walls) are the gut's only as far as
  chewing broke their cells (`Physics::chewed`) or the gut split their walls, the share s of the walls it took:
  `chewed` + (1 − `chewed`) min(1, s / `split_open`) (`Gut::shut`, `gut::freed`): a cell opens once its wall is breached, long
  before the wall is digested (cell solubles are nearly fully digestible where the walls are 40 to 60% digested in grazers,
  `split_open` 0.5; Van Soest 1994; Lucas 2004). The rest goes to the ground with the
  walls it did not split. A short gut with no splitting gets little of a leaf; a prey's body has no walls and is open to
  every gut. `Gut::digestible` reads the same, with the walls split up to the gut's capacity, so the heat of digesting
  follows.
- **Deaths** (`month::settle`, `month::die`), each on what the one before left: unpaid (`SPENT`); 1 − e^(−wear) (`AGE`),
  wear the energy its body spends at rest (`Body::rest`: Kleiber's law at its pace, its gut and its repair) per kg over
  `e_life` × 10^`REPAIR` (Rubner 1908), not what its work and walking burn beyond it; frozen (`Physics::frozen`, the key liquid's melting point
  lowered by `harden` (1 − min(1, pace)), `PHASE`); thirst (`LACK`). Below `N_WHOLE` the dead are a binomial draw and a
  count becomes whole by a draw that keeps its mean (`members::whole`). Their matter, prenatal matter and store go to the
  ground.
- **Growth and births** (`fauna::grow`). What a slot digests beyond its need builds young whatever its form: the pot's
  fuel is `YOUNG` of the fuel each store gained plus what each store holds over `store_most` of its living mass, and the
  matter to build is all the body matter the slot took and did not burn (body matter is no store). Building pays
  `c_copy` a kg of body matter built by burning the pot's fuel first, then body matter (`Gut::burn_matter`, the burning
  the gut runs for upkeep); the body is made of the matter left. A member builds at most Kleiber's rest over
  `Parts::living_cost` (`grow::cap`; West, Brown and Enquist 2001; Gillooly et al. 2002).
  - Young grow at their cap less the share they hold back as they near the adult's mass, 1 − (m / M)^(1/4): dm/dt =
    a m^(3/4)(1 − (m / M)^(1/4)) (`grow::growing`; West, Brown and Enquist 2001), so a young takes about two litter
    intervals to reach nine tenths of the adult's mass (about 0.8, 1.7 and 2.7 years for 3, 60 and 400 kg, real first
    births at about 0.7, 1.7 and 3 years, from memory).
  - Young mature by their group's mean mass. The thresholds of its members are taken as even over the band `maturity`,
    shares of M: when the mean rises from m0 to m in a month, of the young still there the share (m − s) / (f − s)
    matures, s the larger of m0 and the band's lower mass, f its upper mass; none while m is at or below s, all once m
    is at f or above (`grow::maturity_share`). The upper mass lies under M, which the growth law only nears, so a lone
    young matures too. Those that mature join the adults with their share of the young's amounts. Adults do not grow.
  - Adults bear newborns of `CHILD` of their mass: young that feed themselves, so `CHILD` is the share of the adult's
    mass real young are weaned at, 17 to 40% (its range; from memory), and the mother pays for all their growth from
    nothing, gestation and suckling together. An unborn grows by dm/dt = a m^(3/4)(1 − u), u = (m / M)^(1/4), its
    mother paying all its burning, 4 E_m ∫₀^u_c u³ / (1 − u) du / u_c⁴ per kg of newborn (`grow::unborn`), u_c =
    `CHILD`^(1/4); she bears at most u_c / (4 (−ln(1 − u_c))) of her cap (`grow::bearing`), and only half of a kind's adults
    bear (`grow::MOTHERS`, a sex ratio of 1 : 1; Fisher 1930), so an adult's mean is half of that. Of a hunter kind only the adults that hold a home
    range bear (the ranges of hunters below). At a quarter of her
    mass a litter is of about 3 and takes about a year (60 kg), so a mother bears about 0.6 of her mass a year, and a
    kind from few members on rich ground grows within a factor of three of the line of the most a kind increases,
    M^-0.26 a year (Fenchel 1974; Hennemann 1983; the coefficient from memory; `core/tests/fauna/`).
  - What the adults build for their unborn is their group's prenatal matter, paid for before any young is born. Only
    whole newborns leave it: as many as it holds bodies of `CHILD` of the adult's mass (`grow::viable_births`), and the
    rest stays with the adults for the months after. It goes with its members: a share of the group that dies leaves that
    share to the ground, a kill gives it to the eaters with the rest of the prey, members that walk and the parts of a
    cell cut in finer cells take their share of it, and a group of no members gives it to the ground (`Fauna::tidy`).
  - A young that feeds itself at weaning carries fat (Pond 1978; from memory): for each newborn the store its mother
    holds per kg of her living mass moves from her group's store to the young's, at most `store_most` of the newborn's
    mass (nothing booked outside). The newborns' packet holds of the young's store the share their body is of the young's
    body, and it travels with them (`lodge`).
  - Below `N_WHOLE` maturing is a binomial draw; a draw never makes matter. The pot's rest goes back to the stores up to
    their most. A slot of no members is empty.
  - **The store** takes the body matter that was neither burnt nor built, up to the room it has under `store_most` of
    its living mass, by the reverse of growth (`Chemistry::unbuild`, `Gut::store_matter`): a unit takes 1 of body matter
    and the 26 of the key liquid growth gave out from the cell's ground, and gives 118 of fuel; its 3 of the nitrogen
    mineral and 1 of the salt go to the ground. It costs the work of building, `c_copy` a kg of the matter, burnt from
    the fuel it made (the liquid and the gas the cell offers limit it). What the store cannot hold goes to the ground.
  - One keyed stream per slot and month (`rng::Purpose::Fauna`), in order: deaths of adults, of young, maturing, the
    young that leave home, the counts made whole, the cells its members walk to, mutation.
- **Leaving home** (`grow::grow`, `deliver::disperse`). A young that matures leaves home for good with a chance
  `leave_share`, the same for every kind, before the adults bear. It jumps from a point drawn evenly over its cell, in
  an even direction, a distance drawn from an exponential whose median is `leave_widths` times the width of its home
  range, √π 10^`ROAM` m, the side of a square as large as the disc of its month's wandering (the median dispersal
  distance of mammals is about that many widths: Bowman, Jaeger and Fahrig 2002). Where the point it comes to is off the
  map or on no land, or in its own cell, it stays in its cell. Under `N_WHOLE` maturing young each draws for itself;
  else the share `leave_share` of them leaves in 8 lots, each with its own jump (`leave_lots`, `leave_to`).
- **Movement** (`fauna::hop`, `fauna::sense`, `land::send`). Nothing is written for one behaviour: a slot walks by what it
  can sense, in weights its genes give, and pays for the walk. Integrated step selection (Fortin et al. 2005; Avgar et
  al. 2016): a member makes `HOPS` hops a month, each ending in its cell or one of its cell's neighbours. The members
  stand all over their cell, and their wandering is a spreading of q = σ² / 2 a hop, σ = 10^`ROAM` / √`HOPS` m the
  spread of a hop each way across the map. So with no taste the share r_k f of them crosses to neighbour k: r_k = q ·
  width / (distance between the centres × area of their cell) (none across a corner), f = (1 − e^(−R)) / R, R = Σ r of
  the one of the two cells that has the greater (`space::Level::spread`); the rest, at least e^(−R) of their own R, stays.
  As much crosses a border one way as the other, so with no taste an even crowd stays even on cells of any size. Taste
  weighs these shares: from cell a a member stays with the weight A_a e^(s_a) and steps to neighbour k with A_k e^(s_k),
  A the shares with no taste; the share toward a cell of no weight counts in A_a, as at a border that cannot be crossed.
  Where a cell is wide against a hop, the month's spread is 10^`ROAM` m each way whatever the size of the cells and the
  number of hops. A hop crosses one border at most, so of σ² it keeps the share (1 − e^(−R)) / R: on the land's 2 km
  squares the spread of the widest starting kind (10^3.46 m) is 0.79 of that. (`ROAM` is how
  far a member can range, not a drift of its home.) The worth of a cell is s = `FORAGE` ln (F +
  `FORAGE_LEAST`) + `CROWD` ln C + `WARM` T / `WARM_STEP` − `FEAR` ln (1 + D / `DANGER_REF`), plus `FAITH` times how full its store is (what the slots' stores hold over the most they store, 0 to 1,
  `satiety::fullness`) for the cell the member began the month in, at every hop (its memory of its range: a member's wanderings return to it, and it leaves for a cell only that
  much worthier than its own, Fagan et al. 2013; `FAITH` 0 is a walk with no range; a fed member keeps its range and an empty one
  weighs it as any cell, gives it up as the marginal value theorem says when the patch yields less than the land around, Charnov 1976): F the forage the slot's body reaches
  there, in the energy it digests of it, J a m² of land (`take::Fodder::reached`: its band, floor over the snow and jaw, the same
  as in its own cell, and the prey it could take, as far as it sees them through the cover; times what a kg gives it,
  `take::Fodder::digests`, the diet's own `gut::digested_per_kg` with the share of the layer's walls its gut splits,
  `gut::split_share`: leaves are little to a gut that splits no walls, prey are all of it; `FORAGE_LEAST` is counted in the
  energy of that mass of fuel burnt), C
  the takers' living mass a m² of land there; in a cell but the one the member began in, C also holds its own slot's
  (a member that walks takes its kind's crowding with it: how many would share the cell, not a rule of the ideal free
  distribution), T its ground's temperature, D the living mass a m² of land there of the groups that could take
  the member (the groups of takers and the adults of situated bodies with `STRENGTH` times their member mass at least
  its member mass, of another starting kind: the
  landscape of fear, Laundré and others 2010; `FEAR` 0 does not care). A cell
  with no land, or where the kind would find no room (`lodge::seat`), has no weight. The share of members in each cell
  is carried through the hops on the cells reached. A share under `SHARE_LEAST` stays, and so does a
  whole slot when `HOPS` times the most that can leave in the first hop, Σ_k A_k e^(s_k) / (A_a e^(s_a)), is under it
  (the chain is not run: with `FAITH` most slots stay). All is seen as the month started, in a table made once before the cells' month
  (`fauna::sense`: per cell the takers' mass, its groups that take prey with the heaviest prey a member of each subdues
  and its mass a m² (`Threat`), and the slots as the slot rule reads them, and the cover's layers as
  `take::Fodder` for the cells a slot that walks can reach in `HOPS` borders crossed; the ground's temperature, snow and land are
  read where they are), so a slot sees its neighbours though chunks cannot read each other's cells. The
  walk is work: `c_move` (m / `move_ref`)^`move_exp` J per kg and m over the distance each member hops in all, paid with the walk to the liquid
  (`Plan::way`, `burnt`), so unpaid work is `SPENT` deaths. The members then leave after growth: of each group, adults
  and young alike (the newborns of the month stay where they were born), a group under `N_WHOLE` members draws a cell for
  each member; a real count sends its share, in lots of at least `LOT_LEAST` members.
- **Ranges of hunters** (`fauna::range`, `Sense::occupied`). A member that takes prey (`STRENGTH` over 0: the same
  members `Threat` and `take::hunts` count; one that takes plants as well is a hunter too, for it takes prey) holds a
  range of ground whose prey pays for it, and others of its starting kind (`Fauna::root`: a slot that mutated is still
  its kind) are kept out of it, as territorial carnivores keep their own out (Brown 1969). A range is not a fixed area:
  it is smaller where prey is dense and larger where it is thin (Jetz et al. 2004). The adults of a kind in a cell
  hold ranges while their living mass is at most `prey_share` of the living mass of the prey they can take there
  (members no heavier than a hunter subdues, `STRENGTH` times its mass, of another starting kind: the prey `take`
  finds; Carbone and Gittleman 2002). The room the adults of a kind fill is Σ m / (`prey_share` P) over its slots (m
  the living mass of a slot's adults, P the prey it takes); where it is over 1 the share 1 / room of each slot's
  adults hold ranges and the rest are floaters. Young live in their mother's range and take none. A floater bears no
  young (the births above scale with the share of adults that hold a range), has no `FAITH` and finds no worth in a
  cell where its kind's ranges are all held, its own cell among them (a cell has room only where the room filled is
  under 1), so in the hop it leaves first, to a cell with room; with none it stays. Its walk is paid as any walk, and
  what leaves goes by `land::send`, so the books stay. Nothing kills a floater but the causes of the month. The room
  is seen as the month started, in the table of `fauna::sense`.
- **Lots leave** (`deliver::disperse`, `deliver::send`, `fauna::deliver`): a lot is members of one group of one slot going to a
  cell, with their amounts and heat. Young that leave home go as above, walkers by the movement above. Lots for another
  cell wait in the outbox and land after
  every chunk, cell by cell, by the slot rule (a slot in deficit they take dies), whole by [a keyed draw](human-layer/phase-0/README.md#counting-a-landing), young as young
  and adults as adults; with no land or room they die there (`contract::died_at`). Their potential energy is booked
  (`contract::travelled`).
- **Harm from outside** (`fauna::slay`, `fauna/harm.rs`): the one way members die other than by the month's causes. Of
  each group a share of its members die, whole members drawn below `N_WHOLE` by a keyed binomial (never rounded up), and
  so of each record's adults and young (3b, situated bodies). A harm that hits where it stands, whose members the page's
  walk names (`Act::Slay`, below), kills exactly `k` of one group with no draw, at most all it holds
  (`fauna::slay_named`). Each dead member goes with its share of the group's amounts and of its slot's heat (`Fauna::remove`, as a kill's); a slot left empty is
  emptied (`Fauna::tidy`). The caller books the dead to its ground by its own books: the store's for an edit
  (`contract::died_at`), the chunk's for the flames (3c). They are counted in `Counters::takers_died` by cause and
  recorded for the page (`Counters::taker_slain`: the record says where the bodies lie, `lies`, none where they lie in
  their cell). Impacts and blasts (`BROKEN`) and floods (`DROWNED`) are in the edits (0); flames (`FLAME`) in 3c.
- **A boot and a finger** (`Act::Slay`, `edit/slay.rs`): of the takers of the cell under its place, the `members` of one
  group die of the named `cause` (`CRUSHED` or `BROKEN`; `fauna::slay_named`; the page's walk knows which members stand under the tool, the core how many of the group
  live there). A boot crushes them where they stood (`CRUSHED`). A finger breaks them (`BROKEN`) and throws them: with
  `lies`, the place they land at, their remains and heat go on from their cell's ground to the ground of the cell under
  `lies` (`World::carry`, as a flood's wrack, both sides booked) and the record says where they lie.
- **Mutation and the slot rule** (`fauna::lodge`, `life::kin`): a month's newborns are one packet with the slot's genes
  after one mutation. It joins its kind's slot within `APART` × `alike` in every gene (means by living mass); else founds
  one: empty, else the one most in deficit (`Fauna::net` < 0; not its own, nor one whose newborns wait), whose members
  die as remains; else it stays in its parent slot unmutated. Slots alike in every gene merge (`lodge::merge_alike`);
  they never join because all are held (a mean of two kinds is good at neither).
- **Books**: each slot's heat ends at heat capacity × body temperature; the rest goes to the ground. Its mass lies at
  its cell's head (`flow::stack`); it stands on the cell as nothing (`contract::Stand` is the cover's).

**A flood** (`edit/caught.rs`; 0, the flood path, 3): a flood catches the members of a cell on the ground it runs
over. The core holds no place of a member inside its cell, so its members stand spread over its land by area
(`contract::land`): those on the samples dry when the course began.
- **Its height** (`fauna::height`): a member stands `stand_lengths` of its length L = (m / `rho_body`)^(1/3)
  (`fauna::length`); liquid deeper floats it, and it no longer stands. The young are members of their own mass:
  smaller, so caught by shallower liquid, and slower.
- **It flees** (`fauna::flight`, the speed it flees a flame at, 3c): it starts to run when the liquid first stands on
  its sample, at its gallop √(`run_froude` g h), h = `stand_lengths` L its hip height (Alexander and Jayes 1983), times the share of its work its body keeps
  at its temperature (`fauna::kept_work`), over the samples toward ground the liquid never stands deeper on than it
  stands. It is caught where the liquid rises over its height on a sample before it has crossed it. The latest it can
  leave each sample and still get away is a search back from the safe ground (a shortest path): from sample x over a
  step of d m to y, L(x) = max over y of min(T(x) − d / 2v, L(y) − d / v), T(x) when the liquid rose over its height
  on x. Its members got away where the liquid first stood on x no later than L(x). So a deluge, whose liquid rises
  over the valley floors for hours, lets almost all walk off; a surge's bore, deep within seconds of its arrival,
  catches all but those near its edge and the fastest.
- **Caught, it swims or drowns** (`fauna::swim`): a member swimming at the surface makes a wave as long as itself and
  cannot outrun it: its hull speed √(g L / 2π) (Prange and Schmidt-Nielsen 1970; Fish 1993). It drowns where the
  liquid ran faster over its sample, while it stood deeper than its height, than that: it is swept off and cannot make
  its way out. Elsewhere it swims out and lives: how long a member can swim is not known by a law of its mass, so no
  endurance limits it.
- **The shares** (`Ladder`, per cell, of the cell's land where members drowned): found for each rung of the ladder
  of depths (the members that stand that deep) and each pace (`PACES`: 1, 1/2, 1/4, 1/8 and none of the gallop). A
  group takes its share at its member's height and pace, linear in the pace and by the ln of the height between the
  two about it. The share of its members dies by `fauna::slay` (whole by a binomial draw below `N_WHOLE`), counted
  under `life::DROWNED` and told for the page with the place their bodies lie (`Counters::taker_slain`).
- **Its limits.** A member has no place inside its cell but its share of the land, and no shelter under the ground: none
  is caught in a burrow. It begins its flight when the liquid first wets its own ground, not when it sees or hears
  the flood come. It flees at the speed where a mammal changes from a trot to a gallop: for every size under its maximal
  aerobic speed (Garland 1983: 11 km/h × M^0.15, from memory), so a body can hold it over a long flight, and slower
  than a short sprint, which it never runs. It does not tire while it runs or floats: so a slow flood drowns almost no member that floats. A
  member's height, `stand_lengths` of its length, is one ratio for every size: a small body stands lower than that.

**Situated bodies** (`life::Situated`, `body::month`; only an edit or a test places any, `body::introduce`). A record of
members that stand at one place: its grown members held as sums, each young its own body and month of birth, one heat, one
set of genes and one care (c and d below) for all. Their bodies follow the laws above at their own rates (`fauna::Rates::situated`): their strength and gut cost no
upkeep of their own, they burn the share `situated_field` of the field line, their gut takes up the share
`situated_intake` of the intake line (2.5 times the resting rate: Thurber et al. 2019), they store up to
`situated_store` of their living mass and build at the share `situated_build` of the cap; their count is whole. In a month:

- **One pot.** What the record has of the month's take is shared by the energy a gut digests of it, by weights
  (`body::care`): an adult weighs 1 to its record and each young c (`care`, each record's own; 0 to 2); in a record with
  no adult all weigh 1. Each body that gets any is left with the same days of life over its weight, days being what it
  holds and gets over what it must burn; a body with more than that, or of weight 0, gets none. Each digests its part
  with its own gut and dies by what it could not pay, by wear and by frost. No body is food for another.
- **Gifts** (`body::care`; before anything is laid down or eaten). All records at one place (the same point) offer at
  the same moment, each on what it took. By the same weights a record counts every body at the place: its own adults 1,
  every young c whoever bore it, another record's adults d (0 to 1). Its offers are the one sharing of the energy its
  guts digest of its take over all of them, its own with what they have in store, the others with what they hold and
  what their own record's pot gives them; the energy of an offer is what the giver's guts would digest, whatever the
  taker's make of it. A body offered more than once gets what the largest offer holds, and each who offered gives it in
  the part of its offer over all offers to it: nobody is filled twice. What a record gives to the bodies of another over
  what it offered at all is the part of its take, with its heat and what of it is walled, that goes to that record; the
  rest stays with it. Nobody passes on what it gets, and the order of the records counts for nothing. Each record with no
  adult that is given something notes who gave it the most, for the landing (Part and join).
- **Growth.** The share `YOUNG` of the fuel each body's store gained is put by, with all the body matter the bodies took
  and did not burn; the young grow from them, each by the same part of what
  it could; each one grown stands from then as a record of its own, of one adult, at the place the record it grew up in ends
  the month, of the same line, with the record's c and d after one generation's change of each (`life::kin::mutate`,
  `mut_size`, step 0.05), and remembering what the record remembers; in the next month it chooses where to end it (Walk); the adults build their unborn and bear; what is left
  fills the stores of all by the same part of their room.
- **Place.** A record stands at a place on the map (`at`, squares); the cell under it holds it (`life::Cell`), as it holds
  its takers, so a cut of the cells, a save and every harm to a cell reach it. It covers and shades nothing. Its mass
  counts in the potential energy of the cell's life.
- **What a trip brings** (`outing::trip`; central place foraging, Orians and Pearson 1979, from memory). From a cell, a
  trip to another costs the walk there and back, t_w = 2 d / v, d the shortest way over land cells centre to centre (0
  for the cell itself); the time at work is t_e = min(the working time there is − t_w, the time that fills what one can
  use), and the trip is worth V = (e t_e − the walk's work) / (t_w + t_e), e what a second of work there brings an adult
  of the record that it can use (the mean of its adults as they are this month: how high they reach and what they can
  take go with their mass), of the stocks as the month finds them, by the takers' own scheme (`fauna::lone`, on each of
  the two diets). The walk weighs the stocks as the others leave them (Walk). There is none where the walk fills the
  time or brings nothing over its work.
- **The want** (`plan::goer`). What a record's adults set out to get in a day is what they can use (its need for the
  month, over its days and adults), times 1 + its lack (Lack): fuel, body matter and the gut's limit alike, since the
  limit is of what is eaten and what is over the need is not eaten but laid down (The pile of a place). Its pile counts
  toward this want as it counts toward the need. Where to end the month is weighed by the need alone (Walk), and so is
  what is laid down.
- **A day's outings** (`outing::day`). A day is one or two trips, each from where the record lives. The first goes to
  the best trip on the diet by all the energy, e its fuel and body matter, its time to fill that of `Use::filled_in`: it
  ends when the need of energy is filled, or both are, or the gut is full, or the day is over (`busy` of it, as a
  taker's: the most a body works, since it must sleep). Where that leaves body matter lacking, each cell, the first's
  own among them, is weighed for the diet by body matter beside it: the two times are those of `Use::day` with the walks
  taken from the working time (in its own cell one trip with both diets; where no time is left for the first, one trip
  to the second alone). Where no first trip pays, the cells are weighed so beside a first trip with no time, and the day
  is the trip for body matter alone. A second place is taken only for more than its walk costs. Of two such days the
  better fills more of the need of energy, then more of the need of matter, then brings more that can be used, over the
  walks' work, an hour away (of cells alike, the lower). The ways of a cell are found when first asked in the month and
  kept for all records (`body::tables`); what is found in a cell is weighed for each record by itself, for its own
  adults and the cells it can reach (`body::sight`).
- **A day with a larder** (`larder::fed`). The holding at a record's place, and the load it takes along on a walk, are
  its larder: of each sort (Holdings) the kg it may eat, what an adult's gut digests of a kg (its gut splits the walls as
  far as in the diet of a layer) and the time an adult chews a kg (the energy to break it over its chewing power). A sort
  it digests nothing of is no part of it. The day out is found first. Then the sorts come by falling energy digested a
  second of chewing: one is eaten only where that is more than the day out brings an hour away (what it brings over its
  walks' work, over its walks and work); as much as fills a need (`Use::filled_in`) and the time allows, and the day out
  is found again for what is left of the needs and of the time. So at most three days out are solved, and where none
  pays, all that fills a need is eaten. A day is offered an even part of what is left of the larder for the days left in
  the month. No sort comes first by rule: the zero-one rule of the diet (Charnov 1976) on larder and places alike.
- **Plan** (`body::reach`, `body::plan`; after the takers' `sense`, before the chunks; not saved). The days of all
  records are given out together, in steps (`body::trips`). In each step every record with days left finds its best day
  with its part of the larder on what is left of the cells (`body::left`: of each layer of each cell, the share of what
  the month found that the records have left), all on the same picture, each weighing it for its own adults in the cells
  within a day's walk (after a step it weighs again those that were taken from), and asks for what that day takes over a
  `fauna::take::SUBSTEPS`th of the month, or over the days it has left where those are fewer: the zero-one rule of the
  diet (Charnov 1976; of two cells alike, the lower). Of a layer asked for more than is left, each gets a part by what
  it asked (`fauna::share`), and all of it is taken. A record's step lasts the part of the days asked that it gets food
  for, the kg it gets over the kg it asks: its visits, what it eats of its larder, its body matter and its takes count
  for that part, and the days it did not use stay with it for the next step. Then what is left loses what was taken. It
  ends when no record has days left or none finds a day that pays. Days are given out to all together once, each from
  the cell it stands in, with its full working time and all of the pile at its place; what these plans eat of each sort
  of the pile is what it asks (The pile of a place). Then each decides on its walk (Walk). Whoever then has other hours
  or another larder than it planned with plans its days again, from the same cell, together with the others that do, on
  what the days of all the rest leave; the rest keep the days they have. So who plans again comes after the others at
  the food, and what it no longer takes, the rest do not get. One that walks plans with what the walk leaves of its
  working time and with its load as its larder; one that stays and may eat less of the pile than it asked, with what it
  may eat. The liquid the adults could have (the open liquid of their cell, what is in what they eat, what they can
  fetch) cuts their working time by the law of thirst: each time days are given out, whoever it then cuts plans again in
  the same way, with what is left of its time.
- **The worth of a place** (`body::walk`). Every place has one number: what a month there leaves an adult over all it
  burns, J; at 0 it just lives. By the books of a month it lived that is what its bodies digested less what they had to
  burn (`digested` − `due`: what they put by in their stores and kept of body matter for building, less what they drew
  from their stores and left unpaid), over the adults it had as the month began. By the plan (`walk::worth`): what a day
  from the cell digests and what its larder gives in that day (`larder::fed`), of the working time left after the walk
  there in the share of it the liquid there allows, over the month's days, less the heat of digesting it, the work of the
  days' walks, of the walk there of all its members, of the load it takes along and of the way to liquid, and less what
  an adult's share of the record burns besides in the month on that cell's ground with its adults out for the time that
  day is at work there. **Limit:** in the cold a body's heat of digesting can stand for what it would burn to keep warm,
  which the plan counts twice.
- **Walk** (`body::walk`, `body::others`). A record that has just grown up looks for another place (`walk::looks`),
  hungry or not: its number is not its line's, the number of the record that began it. Else only one that is short
  looks: one where it lived last month in the cell it stands in and that month left it less than nothing. Who has just
  come, or did not live last month there, lives a month there first, whatever it knows of the cell: it came for what it
  saw, and knows no more yet. Who does not look stays, weighs no cell but those of its own days and draws nothing. Who
  looks weighs where to end the month, whole: its own cell; a cell the takers' walk may look at from its own
  (`fauna::within`: `HOPS` steps of the spread its `ROAM` gene gives; on cells of 2 km, at most about 8 km off) with dry
  ground; and each place it remembers beyond those (Memory). It takes the best, of two alike the one seen before the one
  remembered, the lower cell before the higher. **It goes only for a gain it can tell:** where the best other place is
  worth more than staying by more than `misjudge` × what that place would bring, its worth and what an adult burns there
  in the month with no search, J; else it stays. Of many places judged a little wrong, the one that looks best is mostly
  the one most overrated. This holds for every record that looks, and for a remembered place as for one in sight. Who
  has just grown up weighs staying with what it can use widened by c L, L what the record of its line's number went
  short of last month by its own last month, in whatever cell it lived it: max(0, −worth × its adults), J, what they
  burned that no take paid (none without such a memory, or where it lived on the month). What it gathers for them is
  burned in their guts, so its gut's limit widens as much; c L is net of the heat of digesting, so to gather it is to
  digest c L / (1 − `feeding_heat`). So only what is lacking weighs, by c. A cell in sight is weighed by what is there
  now: the day is weighed for its own adults, in the cells within a day's walk of the places it looks at, on what the
  outings of all other records leave: of each layer of each cell, the share that the kg they take of it in the month
  leave, by the plans they made from where they stand. Where it stays its larder is its part of the pile, and where it
  walks what it takes along. **It misjudges the food:** what a second of work gets in each cell, as it chooses, is
  e^(`misjudge` z) of what is there, z a standard normal, one for each cell, record and month (`rng::Purpose::Judge`),
  so that places that live of the same food share the mistake, and records do not all go to one place. The days it then
  lives are planned on what is there. What lies in its own pile and what it remembers is not misjudged. No crowd weight,
  no room, no fear. All records decide on the same picture, none seeing what the others decide this month. It walks in
  the month it decides in: it still gathers from where it stands, the way is taken from that month's working time and
  paid in its work (every body walks it), and it stands on the new cell's dry ground, or on the place it remembered, as
  the month lands. **Limits.** Several records may choose the same place in one month; their days then share what is
  there (Plan), and next month they see each other there. The takers are not among the others (what they take is not
  known when the records decide), nor is the liquid the others drink; and what each gets of a cell in the month is
  settled by the cell's scheme among all its eaters (One pass in a cell), not by these shares. The parts of a cut cell
  have each a mistake of their own, so on a finer map the mistakes of one piece of land even out a little.
- **Memory** (`life::memory`, `Situated::places`). A record remembers at most `PLACES` places, one a cell: where on the
  map, the month it is of, what a month there truly brought (its worth by the books of the month it lived there), how
  many lived on that cell as the month began (the adults of the record itself, and those of all its other records), and
  what lay there of the holding as that month ended (of each sort the kg, what an adult digests of a kg and how long it
  chews one). At the month's end the place it lived the month in takes what the month brought, and its neighbours tell
  it of theirs (Telling); when full, the place worth least after doubt is forgotten, never that of the cell it stands
  on. **Doubt:** a memory counts as u + (w − u) 2^(−age / `memory_half`), u what a month usually left the record
  (`Situated::usual`); what lay there is less by half in each `memory_half`. u is the mean of what all the months it
  remembered a place at brought, the late ones counting more: at each such month's end u × f + w × (1 − f), f = 2^(−1 /
  `memory_half`), and the first one's w alone. It is not the mean of the places remembered: only the best are kept, so
  that mean is too good, and an old memory would look fine for ever. Who grows up has its record's u. **Its last month**
  (`Situated::last`): where it stood in the last month it lived with an adult, which month that was and its w. That is
  what it lived, not what it knows of places: the walk reads no other. A place beyond sight that a way over land reaches
  (`contract::ways_within`) in the working time of a month is weighed as shared with those who lived there: it is worth
  what an adult digested there (the memory's worth and B), times min(1, (own + others) / (others + a)) for a record of a
  adults, own and others the numbers the memory holds, in the share of the working time the walk leaves; or what an
  adult would digest in that time of the load it takes along and what lay there (a day of the month, of the load the
  part of one of the a, and of what lay there the part of one of others + a), less the heat of digesting it, where that
  is more; less B and the work of the walk. B is what an adult burns in a month on its own ground with no search. Seen
  is true: once there it finds what is there, and the month it lives corrects the memory. Who leaves a record remembers
  what it does; two records that join remember the later entry of each cell and the best `PLACES` of both. Nobody begins
  with a memory. A memory holds no matter: it is in no book.
- **Lack** (`body::place`, `body::land`, `Situated::lack`). A record remembers what it lacked, in shares of a month's
  burning: at the end of each month that began with an adult, what it remembered × 2^(−1 / `memory_half`), and the part
  of what it had to burn that it did not digest, max(0, due − digested) / due. It is a sum over the months, so one that
  goes short again and again remembers more than a month's burning. It starts at 0. Who grows up remembers what its
  record does.
- **Telling** (`body::land`). As the month lands, once everyone stands where it ends the month, the records with an
  adult at one place (the same point on the map) tell each other what they remember. **Lack:** each takes the largest
  lack among them. **Places:** each is given the places the others remember, of each cell the latest memory (of two of
  one month that of the lower number); its own of a cell stands before a told one of the same month, and of all it then
  knows it keeps the best `PLACES` by its own u (Memory). A memory told is as one's own, and holds what the teller's
  held; a record's own last month is not told. One with no adult neither tells nor learns: its lack does not age, so it
  would keep a place worried for ever.
- **One pass in a cell.** The records that come to a cell are further eaters of its takers' scheme, after the groups: one
  for each record that goes there, its adults by the share of the parts, the working time the plan has for it (what the
  walks and the day's other outing leave) and, as what a member can use (`Use`), what the plan sets out to get there: all
  of the needs and of what the gut takes up for a day of one outing; for a day of two, what the plan has each fill, and of
  what it leaves unfilled each one's share by its time at work (`Day::sets_out`), so that over its cells a member digests
  no more than its gut takes up. They take their bite and their kills as the groups do, and what they took leaves with
  them. Records are nobody's prey.
- **Month** (`body::month_of`, `body::live`: straight after the chunks, before the flames, so that nothing kills a record
  whose take is under way): what each record took is summed over its cells; the matter taken elsewhere is carried to its
  own cell (its potential energy is booked). Then, on the chunks of life, the records of a cell in the order of their
  numbers, each with what it took, the liquid of the ground and its member's share of the remains; then the books with
  the ground. Then, one by one: who grew up takes a number and stands where the record it grew up in ends the month; who walked stands at
  its new place, and its load with it; what was laid down is set down (The pile of a place); who had its month alone comes
  back or begins its own line; a record with young and still no adult that was given something joins who gave it the most
  (Part and join); the other young with no adult go to
  where the nearest record with an adult stands, within a day's walk of the young (the least among them, there and back),
  and stay a record of their own line until one feeds them; the empty are gone.
  Young with no adult gather nothing: who stands there gives to them, or nobody does.
- **Liquid.** Each body thirsts by the takers' law in its own cell: the records of a cell get the same share of what they
  ask of its open liquid, after the takers had theirs; what a body lacks it fetches from the nearest open liquid, paying
  the way, and works less for what the way costs it; what is still missing kills by the lack. Its vapour is paid from
  the ground.
- **Part and join** (`Situated::part`, `join`). Who leaves takes its exact share of what is held, and of the heat by
  heat capacity. Where two records are one the sums add; the one that began its line keeps its number, its line, its
  place, its c and d, what it lacked, what a month usually left it and its last month, and of two that did, the one with
  adults. **Back** (the month after growing up): who walked, or where the record of its line is gone, begins its own
  line, its number its line's; the others are one again with that record, where it stands, though it had no adult left:
  then the grown one is the adult of the young there. A gift it made counts as that record's. A record with no adult is
  one of who lives from its pot with it: at the landing it joins the record that gave it the most J in the month (of two
  alike the lower number), where that one now stands, if it has an adult still; several may join one, in the order of
  their numbers, and the mass that changes cell is booked. Given nothing, or its giver left with no adult, it stays a
  record of its own.
- **Harms** (3c, floods, blasts): the share of the land struck, or burnt under a member's flight, or drowned at a member's
  height and pace, kills the same share of the records' members as of the takers', adults and each young, whole and drawn
  from the record's own stream. A boot or a finger names members of the takers only.
- **Heat.** The month of one record moves no heat: the pass books what it takes and gives with the ground, so that it holds
  the heat of its bodies at their temperature.

**Holdings** (`life::Holding`, `life/holding.rs`; records lay them, and an edit or a test, `life::holding::lay`). Matter
that is not ground, plant or body, lying at a place on the map: mol of each of life's parts in each of its two sorts,
and its heat. The cell under its place holds it, as it holds its takers, so a cut of the cells and a save reach it. No
one owns it and no record says who carries it; it covers and shades nothing, and its mass counts in the potential energy
of the cell's life. Two at one place are one. It holds two sorts, and who eats of it picks: **open**, the fuel and body
matter outside cells with walls, and **shut**, all the rest (the walls, what they shut in and the parts that go with
them). What it holds is the two together, and what of its fuel and body matter is walled is what is shut of them. A
share taken of a sort keeps the holding's temperature, as the rest does. Rot and flames work on the whole.

- **The pile of a place** (`body/pile.rs`). A record knows the holding at its own place without a walk or a search; of
  several records at one place it is the pile of all of them.
  - *Eating.* Of each sort a record may eat what its first plan eats of it. Where what the records ask is over what lies,
    each gets a part by what it asked (`fauna::share`: of 6 kg asked for 4 and 8, 2 and 4); of what no one asks, each may
    eat its part by members. What its last plan eats leaves the pile in the chunk pass, before it rots and before any
    taker searches it, with its heat and what of it is walled, and reaches the record as any take of its own cell.
  - *Laying.* A record keeps of what it took in a month the open sort first, then the shut, each until it fills no need
    any more (what its guts digest of it, past the time at which more of it fills neither need nor is taken up,
    `Use::full_in` on what is still needed: a diet rich in fuel is not over while its body matter still fills that need).
    The rest of each is laid down, with its share of the heat and the walled, where the record ends the month: at its
    place, and of one that walks at its new place what its adults carry there (`situated_load`) beside the load they take
    along, the open first, the rest at the old one. The chunk pass hands it to the landing, which sets it down in the
    order of the cells; it joins the pile at that place, and its mass that changes cell is booked. What is under
    `EMPTY_KG` is not laid. A new holding takes its number at the landing. Where no adult is left, what would have gone on
    stays.
  - *Carrying.* A record that walks takes along its part, by members, of the pile at its old place, the open first, no
    more than its adults carry (`situated_load` kg fresh a kg of living adult). The whole load is paid over the move. Of it
    it eats no more than it may eat of the pile; what it did not eat lies at its new place as the month lands, less where
    rot or those before it left less. Its mass that changes cell is booked. A record that dies leaves its pile where it
    lies.
  - *Weight.* What is carried costs the walk of its weight: a metre costs a body `per_m` for its own mass m, so L kg cost
    per_m L / m more a metre, L fresh (the dry kg over 1 − `WET_TISSUE`). It is carried where matter is brought back from
    another cell, over the way there, and where a load or what is over goes along on a move, over the move. It is part of
    what the adults must burn.
- **Rot** (`holding::step`, in life's month after the cover and before the takers). What is left under `EMPTY_KG` is no
  holding: it goes to the ground whole and does not rot. On each other holding each reaction that
  takes one of its parts and otherwise only gases of the air runs on it at its ground's temperature, by the rate and extent of 2.1 (`change::rate`, `change::gone`), each on what the one before left, no more
  than the cell's air offers. A holding lies in the open on its ground, which wets it as it wets the remains beside it:
  it is as moist and as aired to its decomposers as that ground (`change::decomposers`; 2.1, 2.3), so the same matter
  rots at one rate as remains or as a holding. It lies on the land out of any standing liquid, with no film over it.
  Gases go to the air, the rest and the heat of reaction to the ground (`life::book`); each sort of a part changes by the
  share the part does, and the holding ends at the ground's temperature.
- **Eaten**: each sort of all the holdings of a cell is one layer lying on its ground (`contract::Layer::Holdings`),
  found as seeds are, each holding giving in proportion to what it holds of the sort, with what of it is walled. A diet
  ranks a layer by its walls, as any layer. One eaten whole is gone.
- **Burnt** by a flame (3c).

## 3c. Flames in the remains on the ground
`core/src/flame/`. Once a month after life's month and before the seeds land (`flame::month`), the remains on a land
cell (its ground's body matter and walls, `contract::remains`) may burn. What burns into what and its heat come from
the chemistry's burning reactions (`Chemistry::burner`); the speed comes from the bed's heat balance, not the
reactions' rates (those of rot): surface fires are limited by heating the next fuel (Rothermel 1972).

**Cured leaves**: size groups no taller than `surface_m` keep shed leaves and their dead plants' matter and walls standing
(`Cover::cured`, `season::shed_to`, `upkeep`), as herbs' dead stems stand through a dry season; they fall with mean life
`cured_life` (`grow::fall`). Taller plants drop theirs at once.

**1. The bed** (`flame/bed/`, `flame::beds`, per land cell in parallel, one per patch):
- Remains and cured leaves are one pool; each patch holds its share of the cell's cover's body matter (by its area
  share where there is none). Load w kg per m² of land; ground covered 1 − e^(−a w), a the capture area per kg dry of its
  slots' leaves (`bed::leaf_per_kg`).
- **The layer** (`bed::layer`, the cell's): its relative vapour h runs in a line from the air near the ground at the
  top (`World::near_ground`) to, at the bottom, between that and saturation by s, the share of what the drier land
  holds for roots that it holds (Manabe 1969). The saturated share (`inside::saturated_share`) carries no flame, nor
  does the land under a flood's sheet (`bed::shelter`: the samples of `Aftermath::flood` under more than 1 cm, while the
  cell holds some of its sheet, 0 "The flood path"); the two cannot be told apart, so the larger share stands. A
  flood's course still under way is not in the world yet: in one event a flame burns what is dry when it strikes, ahead
  of the liquid still on its way (the page shows no flame where the liquid has come). Snow (`contract::Place::snow`)
  hides the remains.
- Liquid held: the sorption curve `sorb_scale` (−ln(1 − h))^`sorb_power` per kg dry (Nelson 2000; h ≤ `SORB_HIGHEST`),
  plus as duff `duff_hold` × s × the share of its depth.
- A burning kg frees h_c; lighting one takes Q = c (`t_light` − T) + M (c_l (T_boil − T) + L_v, + L_f below melting), M
  what the curve holds halfway down the flaming part.
- **It flames** from its top to where the liquid reaches the moisture of extinction (`flux_ahead` h_c − c (`t_light` −
  T)) / (c_l (T_boil − T) + L_v); cured leaves flame wholly where the top does, as a bed at `cured_rho`. **It smoulders**
  on down to where all its liquid reaches `smoulder_moist`.
- **It carries a flame** (`Bed::carries`) where its remains cover more than the square lattice's site-percolation
  threshold (`flame::CARRY_SHARE`; Newman and Ziff 2000) and the flaming load is at least σ (`t_burn`⁴ − T⁴) τ / (h_c −
  Q) (`bed::least`; Cheney and Sullivan 2008), τ the particles' flaming time. `flame::Unlit` says why not.

**2. Strikes and runs** (`flame/join.rs`, `flame::shares`, serial, in cell order):
- Edge-sharing cells that carry a flame form regions of A m² covered. A region expects `strikes` × A × the month's share
  of a year; the count is a Poisson draw, each lighting a cell drawn by its covered ground (`rng::Purpose::Flame`,
  keyed by the month and the region's first cell).
- A flame runs from its cell over the region for `front_life`, crossing half the way between two cells' centres at
  each one's speed (its patch covering most, `join::lead`), the earliest first (`join::run`, Dijkstra). Every cell it
  reaches burns all the covered ground of each patch that carries a flame.
- **Wind** (`flame::downwind`): along a way the speed is R (1 + φ_w), φ_w Rothermel's (1972) wind factor of the low
  wind (`World::low_wind`) along that way (none against it) at mid-flame: Albini and Baughman's (1979) share
  (`bed::sheltered`; Andrews 2012), over open ground by the flaming depth, under a canopy by its height and crown fill,
  weighted by the interception of the fitted crowns taller than `surface_m` (3), which also weights their height and
  crown depth; particles' surface to volume 4 / `fine_d`.
- A burnt patch carries no flame until its leaves rebuild its remains: a firebreak, from which the mosaic of burn ages
  comes.
- **Edit strikes** (`edit::Act::Strike`, `World::strikes`, `flame::lights`) light their cell in the coming month, or at
  once when edits settle (`World::settle`, `flame::now`: no time, no drawn strikes, shown as the coming month's).
- **Heat added** (`edit::Act::Heat`, handover 11.1, `World::heated`, `bed::heated`): it boils off the liquid the remains
  and cured leaves hold over their whole depth (no more than the ground holds), then warms them to `t_light`, and warms
  the leaves of the living crowns over them (soft tissue and the walls of their leaves, `Cover::foliage`) to `t_light` and boils off the liquid of their living tissue
  (`life::WET_TISSUE`, `bed::crowns_take`): q J a m². Heat e over the share s lights s × min(1, e / q) (`Bed::over`), off
  the share saturated or under a sheet, on the covered share; that bed burns whole and dry with the crowns over it (`Bed::kept`) even
  where it would carry no flame. The vapour of the remains' liquid goes to the aside node with its heat and latent heat,
  the rest of the heat (the crowns' liquid is not a substance of the world) to the air; unused heat stays in the ground
  (`flame::boiled`). `flame::needed` caps what an edit adds. Where the cell's own beds carry a flame, the flame runs on
  from it as a strike's does, over the rest of its ground and beyond.
- **Crown flame** (`join::crown_run`, `flame::crown_speed`): crowns lit by heat added light a crown flame. It runs through
  cells whose remains carry a flame, for `front_life`, at Cruz, Alexander and Wakimoto's (2005) speed before the low
  wind (none against it or across it), R = `CROWN_A` U^`CROWN_U` CBD^`CROWN_CBD` e^(`CROWN_M` M) m/min (U the wind along
  the way in km/h, M the lead bed's moisture in %), CBD the mass of foliage (`Cover::foliage`) belonging to cohorts taller
  than `surface_m`, divided by the patch area and the fuel-weighted mean depth of their fitted crowns (`bed::crowns`).
  Where R × CBD reaches
  Van Wagner's (1977) `CROWN_FLOW` the flame is active; short of it, passive, at R e^(−R CBD / `CROWN_FLOW`). The crowns
  torch as the flame on the ground reaches them, so it is never slower than that flame (`join::run`'s surface speed),
  in calm air too. Every cell it reaches, its own first, burns all its covered ground with the crowns over it
  (`Lit::crowned`). None runs where the lit cell has no crowns over remains that carry a flame.

**3. The burn** (`flame/burn.rs`, `flame::burn`, one task per chunk):
- The share f of a patch burnt is an event (3): a part becomes its own patch (`rng::Purpose::Burn`) and all its slots
  burn; a patch burnt whole is made new; under `EVENT_LEAST` its slots burn on f. On a patch heat lit, the lit part
  burns first, then the flame that reached the cell burns the rest of the patch's ground (`burn::Burning::rest`). Slots of a patch a flame made or burnt
  whole forget their fallen crowns.
- On f the cured leaves and the flaming remains burn, then the smouldering part. The flame moves at R = `flux_ahead` h_c δ
  / (τ Q), δ the flaming depth (cured leaves at `cured_rho`, remains at `litter_rho`), τ = 8 minutes an inch of `fine_d`
  (Anderson 1969, `flame::residence`). Intensity I = h_c w R (Byram 1959), flame `FLAME_K` I^`FLAME_EXP` m (Byram 1959),
  scorch `SCORCH_K` I^(2/3) m (Van Wagner 1973), I in kW/m (`burn::reach`).
- **Slots** (`burn::crown_burns`, `Cover::die_under`): a size group no taller than the scorch height dies above the
  ground on f. One no taller than `surface_m` keeps its plants, store and base (`base_share`) and resprouts; what stood
  above burns. A taller one loses f of its plants and built cover: soft tissue, the walls of its leaves and fuel to the
  ground, stems standing dead on the patch (`Patch::snag`, `snag_h`, `snag_age`), falling with mean life `snag_life`; of their soft tissue what stood
  in the flame burns. The walls of a slot's leaves go with its body matter: those of the matter that burns burn as walls
  do, those of the matter that dies lie with the remains. The flame and plume reach each cohort through its own fitted
  crown (3). Surviving cohorts taller than `surface_m` lose their exposed tissue, leaving each cohort with its own
  remaining tissue (Bond and Midgley 2001). Where heat lit the crowns or a crown flame burns them (`burn::Burning::whole`), flame
  and scorch reach every crown: every slot dies above the ground on f, its crowns burnt. Seeds lying survive.
- **Takers** (`flame/catch.rs`, `fauna::flight`, `fauna::slay`, cause `FLAME`): on the share of the cell's land a patch's
  flame burns (`Burning::share`) the members die that cannot outrun its front: a member gallops at √(`run_froude` g h)
  (Alexander and Jayes 1983; h = `stand_lengths` L its hip height, L = (m / `rho_body`)^(1/3)) times the share of its work its body keeps at its temperature
  (as its walk, 3b), and dies where that is under the speed of the head of the front through that bed (`flame::head_speed`, the one speed the flames' runs use too, `join::run`: R (1 + φ_w) along the wind's own way, Rothermel 1972, and where the crowns burn with it the faster crown flame, `crown_speed`).
  Where heat lit the whole bed at once (`Burning::heated`) no front runs and every member on that share dies. The
  month's own fires catch them the same way.
- **Holdings** (3b): each holding of a cell that burns lies on burnt land with the chance of the share of the land its
  flames burn, one draw a holding (`rng::Purpose::Holding`, keyed by its number). One that does burns as the cured leaves
  standing do, as far as the air allows, and what is left of it goes to the ground.
- **Minerals** (`burn::break_down`): each mineral the burning gives breaks down by the reaction that takes it alone over
  1 − e^(−k τ), k at `t_burn`: 12 by reaction 11, its nitrogen to the air (Raison 1979); 11 by reaction 9, to lime.
- Gases to the aside node, the rest to the ground as ash, through `life::book` within `Books::room`; the burning's heat to
  the air node over the cell.
- For the tape: `Counters::flame` (`flame::FLOWS`), `flame_air`, `cover_lost` (`life::FLAME`), the budget's `burnt`,
  and per cell `flame::Flamed` (`flame_month`, `burnt_months`, `burnt_age`, `burnt_last`); two burns of a cell in a month
  are one.

**Known limits**: dead leaves keep all their nitrogen (real plants pull back about half; Aerts 1996). The slow matter
14, the fuel and the curbs in the remains do not burn. Smouldering has no depth or speed of its own. A natural flame
boils off no liquid (its heat balance counts it). The scorch height has no term for air temperature or wind. No crown
flame lit by a surface flame (Van Wagner's 1977 torching), only by heat added; the crown flame runs on the month's mean
low wind, not a fire day's; no bark; return times come from regrowth and strikes alone.

## 4. Soil and minerals
`core/src/soil/`. The loose ground of each terrain sample has a **texture**: fine (under 2 µm), middle (2 to 50 µm) and
coarse (50 µm to 2 mm) grain, each even in log size (`soil::CLASSES`; Soil Survey Staff 1993). A cell also has an
organic share. No table places a kind of soil.

**Texture** (`soil/texture.rs`, `soil::samples`, `texture_at`), three laws over what the start's wear left (0):
- **Grains of the bed**: a make breaks into coarse grain by its substances' hardness, middle by the rest, by volume
  (`Make::coarse`, `worldgen::makes_of`).
- **Weathering**: the share a reaction of the open world takes with a starting gas into another solid (`Make::weathers`;
  rock 8 by reaction 6) turns its middle and coarse grain fine as 1 − exp(−t / `WEATHER_YEARS`) (White and Brantley
  2003), t the time the loose ground has lain (`Samples::age`: depth over renewal rate, at least `mantle::SLOWEST`). A
  substance that weathers only into liquid or gas leaves no fine grain. Steep thin ground stays coarse; old flat ground
  on a weathering bed is fine.
- **Liquid sorting**: the liquid-laid share of what settled on a sample (`Samples::settled`) holds grain that sinks faster than the flood's shear
  velocity u* = √(g H S) (Bagnold 1966), sinking at R g D² / (18 ν + (0.75 R g D³)^½) (Ferguson and Church 2004;
  `Make::buoyant`, `units::LIQUID_VISCOSITY`). The flood is `FLOOD_RUNOFF` from the area draining through it, as deep as
  a channel carries it (`delta::flood_depth`); under standing liquid it is still. It settles the load between the least
  size that sinks there and the least the flow upstream carried on, a span at least `SORTING` wide (else the nearest
  class). Channels and fans are coarse, pond and sea floors fine (Hjulström 1935).
- **Wind sorting**: the wind-laid amount is the least of the retained wind deposit (`Samples::dune`), the current loose
  ground and the current settled ground. It mixes by volume with the weathered bed and the liquid-laid remainder, at
  97% coarse, 3% middle and no fine grain (`WIND_TEXTURE`; Pye and Tsoar 2009). Later deposits dilute its share; the
  bounds prevent it exceeding the material remaining. **Known limit:** burial and excavation by other processes can
  obscure the original depositional order. The tracer tracks the wind transfers, not every buried horizon.

**A cell's texture** (`World::soil`, `soil::of_world`): its samples' mean by the loose ground each gives its ground node
(at most `skin_m`). Load that settles later (1.3) mixes in by volume to `skin_m` (`runoff::load::mix`); pores are found
again at a month's start where field capacity moved more than `TEXTURE_STEP` (`soil::month`).

**Organic matter** (`soil::month`): the share of the volume of the ground node's solids (solid at `T_SURF`) that is of
life's parts or `Substance::bound`. It is no store of its own: it is what the ground holds.
- Fresh dead matter from the cover and takers rots by the open world's reactions (2.1), faster warm and moist, slower
  under liquid or in full pores (2.3).
- **The slow pool**: a fifth of the body matter that rots becomes 14 (reaction 14), which rots 25 times slower
  (reaction 15), slower again by `Texture::shelters` = `SHELTERED` × the fine and middle share (Parton et al. 1987; Six
  et al. 2002). It builds over decades to centuries, most on fine ground, holding its nitrogen.
- Dense cover makes ground richer in organic matter that holds more liquid; bare ground loses it. Where the share moves
  more than `ORGANIC_STEP` of itself, pores and Flow's state are found again (`flow::new_pores`), the potential energy
  of the moved liquid to or from the ground's heat.
- `soil::holdings` reports them for the shells; no law reads it.

**Pores** (`soil::Pores`, `World::pores`): porosity θs, field capacity θ33 (−33 kPa), wilting point θ1500 (−1500 kPa),
conductivity when full Ks. The mineral part by the regressions of Saxton and Rawls (2006) on coarse share S and fine share
C, held inside their fitted range: θ1500 and θ33 from S, C, S·C and one with a second step; θs = θ33 + the fitted share
over field capacity − 0.097 S + 0.043; Ks = 1930 (θs − θ33)^(3 − λ) mm/h, λ = ln(θ33 / θ1500) / ln(1500 / 33). The
organic part is decomposed organic ground (`ORGANIC`). They mix by the organic share: θ by volume, ln Ks by volume. Flow
keeps field capacity and wilting point as shares of the pores. `Pores::available`: the share of what ground holds for
roots; `Pores::full`: the share of ground whose pores are full.

**Minerals and exchange sites** (`soil/exchange.rs`). The minerals (`Chemistry::minerals`) live in the ground's liquid
and move with it, so rain washes them to low ground. Fine particles and organic matter hold a share on their sites
(`SITES_FINE`, `SITES_ORGANIC`, each site holding the minerals of `HELD_PER_SITE` m³), a linear balance with what stays
dissolved (Brady and Weil 2008): the share V / (V + `Soil::holds`) stays dissolved in V m³ of liquid
(`soil::dissolved`). `Soil::holds` is found each month's start; Flow finds the share when it builds the ground's state
in full and keeps it (`Scratch::dissolved`, `flow::dissolved`); in a cell of parts (1.1) each part by its own sites and
liquid, so a liquid's top keeps its minerals dissolved. Only the dissolved share moves with liquid; the rest is ground
everywhere Flow reads it (mass, no volume, no pores, does not move). Roots take from all of it. So coarse ground loses
its minerals to the rain; fine and organic ground keeps them.
- **Nitrogen mineral 12**: placed when life starts per m² of open land (`worldgen::life::soil`, the chemistry's
  `init.soil`); then fixing adds it, rot (7, 15, 23) returns it, heat (11) sends it to the air.
- **Rock salt 11**: made in wet cells from lime (8), turned back by 9, near balance (2.5); growth's second mineral (one
  rock element per body matter); rot (7, 14) gives it back; a flame leaves it as lime (3c).

## 5. Starting conditions (not laws)
Placed by `worldgen` (the plan `worldgen::schedule::Schedule`, carried by a snapshot), printed by every run; the laws
never read a kind.
- **Terrain** (0): a core function (`space::terrain`) that `worldgen::terrain` builds the cells on: an island of drawn
  rises or one rise (`--shape`), or a globe with `LAND_SHARE` of its area above 0 m. The bed is of the chemistry's
  `makes` over the samples the wear left in each (`space::strata`). The ground node holds the mean of the top `skin_m`
  of each sample's loose ground, of its bed's make (a residual soil); what lies deeper is the bed's store
  (`Class::Deep`). A cell's height is the terrain's mean over it (`Terrain::inside`).
- **Cells** (0): an island's by the open low ground or by alike ground, a globe's by its window. Ground and air
  temperatures fall with latitude and height.
- **Starting liquid** (`World::full_bodies`): the open low ground at 0 m, every body with a pass full to its pass (1.2),
  a cell with no pond's samples to what dips under 0 m. Such cells have full pores, start `MOLTEN_MARGIN` over the
  liquid's melting point, at balance with the air (2.5).
- **Open land** (`flow::land_shares`): soil and takers start per m² of land, each cover kind per m² of the ground it
  stands on (`cover::place`, `cover::footing`).
- **Life** at `--life-year`: first the soil (nitrogen mineral), then the cover (`worldgen::life::KINDS`: kg per m² and
  genes, on each open land cell by its chance, with placement, mutation and the fixing gene keyed by the kind and the
  cell’s north-west map square. A new stretch of shore leaves the draws on unchanged land alone). Without `--roster` the herb only
  (`ONE`); with it the eight rows (`ROSTER`): small fast herb, herb, big slow cover with walls (`TREE`), the same of wet
  ground (`WET_TREE`), woody cover of dry ground holding 23 (`DRY_WOODY`), tall fast cover with a large seed share holding
  24 (`TALL_FAST`), the cover of wet ground with the tree's frost gene (`HARDY_WET_TREE`), and the tree with thicker evergreen leaves and
  a mild frost gene (`MILD_TREE`). `--cold-roster` (also selectable when the page makes a world) replaces the small fast
  herb and hardy wet tree with a cold, soft herb and a thick-leaved hardy wet tree, respectively; the other six rows stay
  the same. These are initial genes, not placement by habitat. Both mixes use the same founding and mutation laws; a
  snapshot's schedule holds its chosen rows. `--spray` rounds of mutation (`Seeding`); `FIXERS` of the cells carry the fixing gene at `FIX_GENE`
  (`--fixers`).
- **Takers**, only with `--fauna-year` (none by default, none on the page): the seven `worldgen::life::TAKER_KINDS`.
  The five that take no prey (30 g, 3 kg, 60 kg and 400 kg kinds that keep a mammal's heat, and a 2 kg kind that keeps
  none) are placed in the takers' year on every open land cell, all adults, at `START_SHARE` of Damuth's line of members
  per area against mass (Damuth 1981); the two that take prey (5 kg and 60 kg, strengths 1 and 1.5) `PREY_TAKERS_AFTER`
  years after it, on every cell whose takers have mass, at `START_SHARE` of `PREDATOR_LINE` of that mass (about 90 kg of
  carnivore to 10,000 kg of prey, Carbone and Gittleman 2002); whole below `N_WHOLE` by a keyed draw, with `START_STORE`
  of their living mass as fuel, at body temperature, from the outside node
  (`worldgen::life::place_takers`, `fauna::introduce`, `contract::placed`).
- **Founders**, the first of the people, only with `--people-year` (none by default, none on the page), once, at that
  year's start, after the takers (`worldgen::life::place_founders`): four bands of five records of 2 adults and 3 young
  (4, 8 and 12 years; 0.27, 0.43 and 0.67 of an adult's mass), each member with half of the most it can store, of one
  kind with a starting label after those of the takers: the genes of the 60 kg prey takers with a gut that splits walls
  poorly (10^−8), a mouth 1 m up, strength 1, repair 0.5 and a walk of 10^3.9 m a month; each record cares with c = 1 and
  d = 0.4 after one generation's change of each, drawn for it (`rng::Purpose::Care`). Each band stands where a month
  is worth most to one of its records, by the walk's own measure (3b) with no walk to get there, among the cells with dry
  ground where no record lives, on what the records already there leave (`body::best_place`); liquid counts as it does in
  the walk. A band for which no such cell is left is not placed. Booked from the outside node
  (`body::introduce`).
