//! Edits by a brush (handover.md 11): the cells under a round brush and the share of each it covers; the ground under
//! it raised and lowered, booked from the outside node, and the samples built again over it when the edits settle.

use pcore::chem::Phase;
use pcore::edit::{Act, Brush, Edit, Source};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// The area of a disc of radius `r`, in squares a side.
fn disc(r: f64) -> f64 {
    std::f64::consts::PI * r * r
}

/// A brush covers the cells under it by the terrain's samples whose centres lie within its radius: the squares it
/// covers, summed over its cells, are its disc's area to within the samples along its edge, and each cell's place lies
/// in that cell; a brush finer than a sample covers the sample under its centre alone.
#[test]
fn a_brush_covers_its_disc_of_the_cells_under_it() {
    let w = small_world();
    let centre = [w.map.w as f64 / 2.0, w.map.h as f64 / 2.0];
    let side = w.map.side;
    let under = w.under(&[Brush { centre, radius_m: 1.5 * side }]);
    let covered: f64 = under.iter().map(|u| u.share * w.map.squares(u.cell)).sum();
    assert!((covered / disc(1.5) - 1.0).abs() < 0.02, "covered {covered} squares of a disc of {}", disc(1.5));
    for u in &under {
        let [x0, y0, x1, y1] = w.map.bounds(u.cell);
        assert!(u.share > 0.0 && u.share <= 1.0 && (x0..x1).contains(&u.place[0]) && (y0..y1).contains(&u.place[1]), "{u:?} in {:?}", w.map.bounds(u.cell));
    }
    assert!(under.windows(2).all(|p| p[0].cell < p[1].cell), "the cells in their order");
    let fine = w.under(&[Brush { centre, radius_m: 1.0 }]);
    let samples = (side / w.map.length(pcore::space::terrain::SAMPLE_DEPTH)).powi(2);
    assert_eq!(fine.len(), 1, "{fine:?}");
    assert!((fine[0].share * w.map.squares(fine[0].cell) * samples - 1.0).abs() < 1e-12, "one sample: {fine:?}");
}

/// The volume of the solids that hold the ground up (`World::holds_up`) in cell `i`'s loose ground and in its bed, m³.
fn ground_volumes(w: &World, i: usize) -> [f64; 2] {
    let v = |at: &dyn Fn(usize) -> f64| (0..w.chem.ns()).filter(|&k| w.holds_up(k)).map(|k| at(k) * w.chem.molar_volume(k, Phase::Solid)).sum::<f64>();
    [v(&|k| w.g(k, i)), v(&|k| w.b(k, i))]
}

/// An edit of the ground under a brush inside cell `i` (radius `radius` of a square about its middle), raising it by
/// `height` m at its centre.
fn shape_within(w: &mut World, i: usize, radius: f64, height: f64) -> bool {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let act = Act::Ground { radius_m: radius * w.map.side, height_m: height, stroke_m: 0.0, make: 0 };
    w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }])[0]
}

/// `shape_within` with a brush of radius 0.4 of a square.
fn shape(w: &mut World, i: usize, height: f64) -> bool {
    shape_within(w, i, 0.4, height)
}

/// The volume the edits shaped on the terrain's samples, m³ (`Relief::shaped` by each sample's area).
fn shaped(w: &World) -> f64 {
    let s = w.terrain_samples();
    w.relief.shaped.iter().enumerate().map(|(k, &m)| m * s.area(k)).sum()
}

/// What a flow laid on each of the terrain's samples of `w` that its samples are built with (`Relief::built`), m: a
/// surge's sheet (`Relief::lay_built`).
fn built(w: &World) -> Vec<f64> {
    let n = w.terrain_samples().h.len();
    (0..n).map(|k| w.relief.built.get(k).copied().unwrap_or(0.0)).collect()
}

/// A raise lays the cell's own rock and, at the top of a stroke, `edit_top_m` of loose ground: the cell's ground rises by
/// the volume its samples rose by, the books are kept (its brush a quarter of a square: what it lays spreads to twice
/// its radius, `World::rest`, inside its cell). When the edits settle, the samples are built again over it (a
/// new version of the relief, no build of the years): against the same world's samples built again with no edit, its
/// sample nearest its centre stands higher by what the relief holds it raised (the raise, worn as it settled:
/// `World::wear_edits`) and a sample far from it stands where it does.
#[test]
fn a_raised_brush_raises_its_disc_and_keeps_the_books() {
    let mut w = small_world();
    let i = inland(&w);
    let (books, z0, [loose0, rock0]) = (Books::now(&w), w.ground_z(i), ground_volumes(&w, i));
    let (years, version) = (w.built_years(), w.relief.version);
    let mut control = w.clone();
    control.relief.due = true;
    control.settle();
    let before = control.terrain_samples();
    let height = 20.0;
    assert!(shape_within(&mut w, i, 0.25, height));
    books.assert_kept(&w, 1e-9);
    let (v, area) = (shaped(&w), w.mesh.cells().area()[i]);
    let [loose, rock] = ground_volumes(&w, i);
    let top = w.cfg.edit_top_m / height;
    assert!(((w.ground_z(i) - z0) * area / v - 1.0).abs() < 1e-9, "the ground rose {} m for {v} m3", w.ground_z(i) - z0);
    assert!(((loose - loose0) / (top * v) - 1.0).abs() < 1e-9 && ((rock - rock0) / ((1.0 - top) * v) - 1.0).abs() < 1e-9, "loose {} and rock {} of {v} m3", loose - loose0, rock - rock0);
    let centre = (0..w.relief.shaped.size()).max_by(|&a, &b| w.relief.shaped[a].total_cmp(&w.relief.shaped[b])).unwrap();
    assert!(w.relief.shaped[centre] > 0.75 * height, "the brush's centre rose {} m", w.relief.shaped[centre]);
    let settled = w.settle();
    books.assert_kept(&w, 1e-9);
    assert!(settled.ground && w.relief.version == version + 1 && w.built_years() == years && !w.relief.due, "{settled:?}, version {}", w.relief.version);
    let after = w.terrain_samples();
    let far = (centre + after.h.len() / 2) % after.h.len();
    let rose = w.relief.shaped[centre];
    assert!(rose > 0.0 && ((after.h[centre] - before.h[centre]) / rose - 1.0).abs() < 1e-6, "the centre rose {} m for {rose}", after.h[centre] - before.h[centre]);
    assert!((after.h[far] - before.h[far]).abs() < 1e-3, "a sample far away moved {} m", after.h[far] - before.h[far]);
}

/// The samples' loose ground follows an edit (`mantle::edited`): a hill raised as steep as loose ground rests at (it
/// slides no steeper, `World::rest`) keeps the less of it the steeper it stands, its steep flanks (over three quarters
/// of `REST`, a sixteenth of its samples or more: its crest and its foot are round) less than half the share of their own its gentle ground keeps, its
/// gentle top keeps loose ground (no more than lay there), and a sample no edit shaped keeps its own; what a shell
/// reads of it before the samples are built again (`World::loose_to_build`) is what the build gives.
#[test]
fn a_steep_raised_hill_thins_its_flanks() {
    let mut w = small_world();
    let i = inland(&w);
    let mut control = w.clone();
    control.relief.due = true;
    control.settle();
    let before = control.terrain_samples();
    let height = 0.5 * w.map.side;
    assert!(shape(&mut w, i, height));
    let ks: Vec<usize> = (0..w.relief.shaped.size()).filter(|&k| w.relief.shaped[k] != 0.0).collect();
    w.settle();
    let after = w.terrain_samples();
    let read = w.loose_to_build(&ks, &|j| after.h[j]);
    assert!(ks.iter().zip(&read).all(|(&k, &m)| m == after.loose[k]), "the shell reads the build's loose ground");
    // The share of its own loose ground each sample keeps, by its slope across it (as the mantle reads it).
    let dy = w.map.length(pcore::space::terrain::SAMPLE_DEPTH);
    let slope = |k: usize| ((after.h[k + 1] - after.h[k - 1]) / (2.0 * after.rows[k / after.across] / dy)).hypot((after.h[k + after.across] - after.h[k - after.across]) / (2.0 * dy));
    let kept = |steep: &dyn Fn(f64) -> bool| {
        let shares: Vec<f64> = ks.iter().filter(|&&k| before.loose[k] > 0.0 && steep(slope(k))).map(|&k| after.loose[k] / before.loose[k]).collect();
        (shares.iter().sum::<f64>() / shares.len() as f64, shares.len())
    };
    let ((flanks, n_flanks), (gentle, n_gentle)) = (kept(&|s| s > 0.75 * pcore::space::REST), kept(&|s| s < 0.25 * pcore::space::REST));
    assert!(n_flanks > ks.len() / 16 && n_gentle > 0 && flanks < 0.5 * gentle, "{n_flanks} flanks keep {flanks}, {n_gentle} gentle samples {gentle}");
    assert!(ks.iter().all(|&k| after.settled[k] <= after.loose[k]), "more settled than lies loose");
    let top = *ks.iter().max_by(|&&a, &&b| w.relief.shaped[a].total_cmp(&w.relief.shaped[b])).unwrap();
    assert!(after.loose[top] > 0.0 && after.loose[top] <= before.loose[top], "the top keeps {} of {} m", after.loose[top], before.loose[top]);
    let far = (0..after.h.len()).find(|&k| w.relief.shaped_at(k) == 0.0 && before.loose[k] > 0.0).unwrap();
    assert_eq!(after.loose[far], before.loose[far], "a sample far away keeps its loose ground");
}

/// The ground a brush shapes stands no steeper than loose ground rests at (`space::REST`; `World::rest`): after a long
/// hold at one place, raising far past where its flanks would stand steeper, no link along a row or a column and no
/// sample (its slope across it, as the samples' loose ground reads it) stands steeper than that, where it stood no
/// steeper before the edits (steep ground no edit made keeps its slope); the ground slid out from under the brush, no
/// sample stands lower than before, and the books are kept.
#[test]
fn a_held_brush_stands_no_steeper_than_loose_ground_rests() {
    use pcore::space::terrain::SAMPLE_DEPTH;
    let mut w = small_world();
    let i = inland(&w);
    let books = Books::now(&w);
    let before = w.terrain_samples();
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (centre, r) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.4 * w.map.side);
    let height = 0.01 * w.map.side;
    for _ in 0..60 {
        assert!(shape(&mut w, i, height));
    }
    books.assert_kept(&w, 1e-9);
    let s = w.terrain_samples();
    let (per, dy) = ((s.across / w.map.w) as f64, w.map.length(SAMPLE_DEPTH));
    let near = |k: usize| (((k % s.across) as f64 + 0.5) / per - centre[0]).hypot(((k / s.across) as f64 + 0.5) / per - centre[1]) * w.map.side < 3.0 * r;
    let now = |k: usize| s.height_now(&w.relief, k);
    // The slope across sample `k` of heights `h`, from its neighbours east and west and north and south.
    let across = |h: &dyn Fn(usize) -> f64, k: usize| {
        let dx = s.rows[k / s.across] / dy;
        ((h(k + 1) - h(k - 1)) / (2.0 * dx)).hypot((h(k + s.across) - h(k - s.across)) / (2.0 * dy))
    };
    let (mut links, mut slid) = (0, false);
    for k in (0..s.h.len()).filter(|&k| near(k)) {
        for (j, len) in [(k + 1, s.rows[k / s.across] / dy), (k + s.across, dy)] {
            let (now, was) = ((now(k) - now(j)).abs() / len, (before.h[k] - before.h[j]).abs() / len);
            assert!(now <= pcore::space::REST.max(was) + 1e-9, "the link from {k} to {j} stands at {now} (before {was})");
            links += 1;
        }
        let (now, was) = (across(&now, k), across(&|j| before.h[j], k));
        assert!(now < pcore::space::REST.max(was), "sample {k} stands at {now} (before {was})");
        assert!(w.relief.shaped_at(k) > -1e-9, "sample {k} stands {} m lower", -w.relief.shaped_at(k));
        slid |= w.relief.shaped_at(k) > 0.0 && ((k % s.across) as f64 + 0.5) / per > centre[0] + 1.5 * r / w.map.side;
    }
    assert!(links > 20 && slid, "{links} links about the brush; ground slid past it: {slid}");
}

/// When the edits settle, the ground a stroke shaped is laid as the start's wear would leave it worn
/// (`World::wear_edits`, `Config::edit_wear_years`): a round hill raised by one brush is round no longer, the samples
/// the brush raised alike (at one distance from its centre, about a corner of samples) standing apart by more than a
/// twentieth of its height, for most of them; no sample stands lower than before the stroke, the ground the stroke did
/// not shape is where it stood, and the books are kept.
#[test]
fn a_raised_hill_settles_worn() {
    let mut w = small_world();
    let i = inland(&w);
    let books = Books::now(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let centre = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let (radius_m, height_m) = (0.75 * w.map.side, 0.15 * w.map.side);
    assert!(w.edit(&[Edit { place: centre, act: Act::Ground { radius_m, height_m, stroke_m: 0.0, make: 0 } }])[0]);
    let raised = w.relief.shaped.clone();
    w.settle();
    books.assert_kept(&w, 1e-9);
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    assert!((0..s.h.len()).all(|k| raised.get(k).copied().unwrap_or(0.0) != 0.0 || w.relief.shaped_at(k) == 0.0), "the ground no edit shaped stays");
    let low = w.relief.shaped.iter().cloned().fold(0.0, f64::min);
    assert!(low > -1e-9, "no sample stands under where it stood, to within the rounding: {low}");
    // The samples the brush raised alike: the same distances east and south of its centre, either way and either axis.
    let mut alike: std::collections::BTreeMap<(i64, i64), Vec<f64>> = Default::default();
    for k in (0..s.h.len()).filter(|&k| raised[k] > 0.2 * height_m) {
        let [u, v] = [(k % s.across) as f64 + 0.5 - centre[0] * per, (k / s.across) as f64 + 0.5 - centre[1] * per].map(|d| (2.0 * d.abs()).round() as i64);
        alike.entry((u.min(v), u.max(v))).or_default().push(w.relief.shaped_at(k));
    }
    let apart = alike.values().filter(|h| h.len() > 1 && h.iter().cloned().fold(f64::MIN, f64::max) - h.iter().cloned().fold(f64::MAX, f64::min) > height_m / 20.0).count();
    assert!(2 * apart > alike.len(), "{apart} of {} sets of samples raised alike stand apart", alike.len());
}

/// A lowering takes the loose ground first: one shallower than the cell's loose ground leaves its rock as it was; the
/// books are kept.
#[test]
fn a_lowering_takes_the_loose_ground_first() {
    let mut w = small_world();
    let i = inland(&w);
    let (books, [loose0, rock0]) = (Books::now(&w), ground_volumes(&w, i));
    assert!(shape(&mut w, i, -0.5));
    let v = -shaped(&w);
    let [loose, rock] = ground_volumes(&w, i);
    assert!(v > 0.0 && v < loose0 && rock == rock0 && ((loose0 - loose) / v - 1.0).abs() < 1e-9, "took {} loose of {v} m3, rock {rock0} -> {rock}", loose0 - loose);
    books.assert_kept(&w, 1e-9);
}

/// Trees planted show as the world grows them: an edit that plants a kind places the world's grown stand of it
/// (`Act::Grown`, `cover::grown`), the same built cover per m² of the ground it stands on and the same plants by size,
/// its matter from the outside node, so the books are kept; a kind no cell holds yet has no grown stand.
#[test]
fn a_planted_kind_stands_as_the_worlds_grown_stand_of_it() {
    use pcore::cover::{self, Parts};
    use worldgen::life::LIGHT_ROW;
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let lands = worldgen::testkit::dry_lands(&w);
    let (from, to) = (lands[0], lands[lands.len() / 2]);
    assert!(cover::grown(&w, LIGHT_ROW as u32).is_none(), "no stand yet");
    worldgen::testkit::cover(&mut w, from, 2.0);
    let mm = Parts::of(&w.chem).unwrap().mm(&w.chem);
    let source = cover::grown(&w, LIGHT_ROW as u32).expect("the stand placed");
    let books = Books::now(&w);
    let [x0, y0, x1, y1] = w.map.bounds(to);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    assert_eq!(w.edit(&[Edit { place, act: Act::Clear { share: 0.5, about: place } }, Edit { place, act: worldgen::schedule::grown(LIGHT_ROW) }]), [true, true]);
    books.assert_kept(&w, 1e-9);
    let c = w.life.cover(to);
    let x = c.held().find(|&x| c.root[x] == LIGHT_ROW as u32).expect("a slot of the kind");
    let area = cover::ground(&w, to) * c.patch_share(x) * c.stands[x] as f64;
    let per: f64 = source.groups.iter().map(|g| g.kg).sum();
    assert!((c.built(&mm, x) / area / per - 1.0).abs() < 1e-9, "{} kg/m2 for {per}", c.built(&mm, x) / area);
    let mass = |n: f64, share: f64| share * c.built(&mm, x) / n;
    for (k, g) in source.groups.iter().enumerate() {
        assert!((mass(c.plants[x][k], c.share[x][k]) / (g.kg / g.n) - 1.0).abs() < 1e-9, "group {k}: {:?} {:?} for {g:?}", c.plants[x], c.share[x]);
    }
}

/// The terrain's samples whose centres lie within `r` m of `place` (squares), as a brush covers them (`World::under`).
fn disc_samples(w: &World, place: [f64; 2], r: f64) -> Vec<usize> {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let m = w.map.length(pcore::space::terrain::SAMPLE_DEPTH);
    (0..s.h.len()).filter(|&k| (((k % s.across) as f64 + 0.5 - place[0] * per).hypot((k / s.across) as f64 + 0.5 - place[1] * per)) * m <= r).collect()
}

/// A basin of liquid (`Act::Basin`): the ground under a brush is cut to a bowl `DEPTH` under the lowest dry sample of
/// its rim at its centre, none of it raised, and the key liquid poured in to its pass with what the pores under it
/// lack, from the outside node, so the books are kept. The floor is a closed basin, a pond that deep to its pass, whose
/// body holds the liquid: on dry ground it covers the brush's middle and stands the asked depth over the floor at once,
/// and still after a month.
#[test]
fn a_basin_holds_its_liquid() {
    const DEPTH: f64 = 5.0;
    // A basin pours until it lacks less than a hundredth of its room (`edit::basin`).
    const FULL_SHARE: f64 = 0.01;
    let mut w = small_world();
    // An inland cell whose samples and its neighbours' lie in no pond: a basin of its own.
    let s0 = w.terrain_samples();
    let dry = |i: usize| w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).all(|f| s0.pond[s0.index(&f)] == pcore::space::network::NONE);
    let i = (0..w.mesh.cells().n()).find(|&i| w.is_land(i) && dry(i) && w.mesh.cells().around(i).1.iter().all(|&j| dry(j as usize))).expect("dry ground");
    drop(s0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let books = Books::now(&w);
    let (place, r) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.4 * w.map.side);
    assert_eq!(w.edit(&[Edit { place, act: Act::Basin { radius_m: r, depth_m: DEPTH } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let s = w.terrain_samples();
    let k = (0..w.relief.shaped.size()).filter(|&k| w.relief.shaped[k] != 0.0).min_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).expect("the floor");
    let pond = s.pond[k];
    assert!(pond != pcore::space::network::NONE, "the floor is no pond");
    let under = disc_samples(&w, place, r);
    assert!(under.iter().all(|&j| w.relief.shaped[j] <= 0.0), "ground under the brush raised");
    let middle = disc_samples(&w, place, 0.5 * r);
    assert!(middle.iter().all(|&j| s.pond[j] == pond), "the liquid covers {} of the brush's middle's {} samples", middle.iter().filter(|&&j| s.pond[j] == pond).count(), middle.len());
    let depth = |w: &World| w.pond_levels()[pond as usize] - s.h[k];
    let (now, full) = (depth(&w), s.ponds[pond as usize].level - s.h[k]);
    assert!(full >= DEPTH - 1e-6 && now >= (1.0 - FULL_SHARE) * DEPTH && now <= full + 1e-6, "the liquid stands {now} m deep, {full} m to its pass");
    pcore::step(&mut w);
    let later = depth(&w);
    assert!((later - now).abs() < 0.2 * full, "after a month it stands {later} m deep, from {now}");
    books.assert_kept(&w, 1e-9);
}

/// A basin that reaches a pond grows it (`World::basin`): its level is the pond's, so the pond's liquid still covers
/// all its samples, at its own level, and the basin's own centre lies in it, with the brushes overlapping by most of
/// one or by a little; a basin beside it, its rim on the pond's bank, leaves the pond as it was. The books are kept.
#[test]
fn a_basin_that_reaches_a_pond_grows_it() {
    use pcore::space::network::NONE;
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (place, r) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.3 * w.map.side);
    let act = Act::Basin { radius_m: r, depth_m: 5.0 };
    assert_eq!(w.edit(&[Edit { place, act }]), [true]);
    let s = w.terrain_samples();
    let centre = |s: &pcore::space::samples::Samples, p: [f64; 2]| {
        let per = (s.across / w.map.w) as f64;
        (p[1] * per) as usize * s.across + (p[0] * per) as usize
    };
    let pond = s.pond[centre(&s, place)];
    assert!(pond != NONE, "the first pond");
    let level = w.pond_levels()[pond as usize];
    let members: Vec<usize> = (0..s.h.len()).filter(|&k| s.pond[k] == pond && s.h[k] < level).collect();
    for apart in [1.0, 1.6, 2.4] {
        let mut v = w.clone();
        let books = Books::now(&v);
        let at = [place[0] + apart * r / v.map.side, place[1]];
        assert_eq!(v.edit(&[Edit { place: at, act }]), [true]);
        books.assert_kept(&v, 1e-9);
        let t = v.terrain_samples();
        let grown = t.pond[centre(&t, at)];
        assert!(grown != NONE, "{apart} radii apart: no pond at the second brush");
        let first = t.pond[members[0]];
        let kept = members.iter().all(|&k| t.pond[k] == first) && (v.pond_levels()[first as usize] - level).abs() < 1e-6;
        assert!(kept && (apart > 2.0 || first == grown), "{apart} radii apart: the first pond not whole at its level in the grown pond: {} from {level}", v.pond_levels()[first as usize]);
    }
}

/// After a stroke Flow finds each cell's ground by height again only where its samples moved (`flow::curve::update`):
/// every cell's land, its ground under the liquid and its levels are those of the same world whose Flow finds them all
/// anew (its saved state kept, its caches dropped, as a snapshot read again holds it), to the last bit.
#[test]
fn the_ground_by_height_found_again_is_the_ground_found_anew() {
    let mut w = small_world();
    let i = inland(&w);
    let stroke = |w: &mut World, height: f64| {
        assert!(shape(w, i, height));
        w.settle();
    };
    stroke(&mut w, 20.0);
    stroke(&mut w, -10.0);
    let mut anew = w.clone();
    anew.scratch = bincode::deserialize(&bincode::serialize(&w.scratch).expect("saved")).expect("read");
    pcore::contract::surroundings(&mut w);
    pcore::contract::surroundings(&mut anew);
    let cells: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let bits = |v: &[f64]| v.iter().map(|x| x.to_bits()).collect::<Vec<u64>>();
    let shores = |w: &World| pcore::flow::shores(w, &cells).expect("Flow's state").into_iter().flat_map(|(land, parts)| std::iter::once(land).chain(parts)).collect::<Vec<f64>>();
    let levels = |w: &World| pcore::flow::levels(w, &cells).expect("Flow's state").into_iter().flatten().collect::<Vec<f64>>();
    assert!(bits(&shores(&w)) == bits(&shores(&anew)) && bits(&levels(&w)) == bits(&levels(&anew)), "the cells' ground by height");
}

/// A basin of liquid whose floor opens to the open low ground (on a coast, its rim under that ground's liquid) pours
/// nothing: the open low ground's liquid stands there already, and its level is no pass. The books are kept, and
/// the liquid's levels are found (no level of liquid poured without end).
#[test]
fn a_basin_open_to_the_low_ground_pours_nothing() {
    let mut w = small_world();
    let cells = w.mesh.cells();
    let coast = (0..cells.n()).find(|&i| w.is_land(i) && cells.around(i).1.iter().any(|&j| !w.is_land(j as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let books = Books::now(&w);
    let act = Act::Basin { radius_m: 0.6 * w.map.side, depth_m: 5.0 };
    w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }]);
    books.assert_kept(&w, 1e-9);
    assert!(w.pond_levels().iter().all(|l| !l.is_infinite()), "{:?}", w.pond_levels());
    pcore::step(&mut w);
    books.assert_kept(&w, 1e-9);
}

/// What runs into the open low ground of samples `s` of world `w`, mol/s: the yearly flows of the samples in no pond
/// whose liquid runs into it.
fn to_low(w: &World, s: &pcore::space::samples::Samples) -> f64 {
    use pcore::space::network::NONE;
    let open = |k: usize| s.pond[k] != NONE && s.ponds[s.pond[k] as usize].pass == NONE;
    (0..s.h.len()).filter(|&k| s.pond[k] == NONE && s.to[k] != NONE && open(s.to[k] as usize)).map(|k| w.discharge[k] as f64).sum()
}

/// What comes into pond `p` of the samples `s` of world `w`, mol/s: what its samples keep (`flow::build::reroute`: a
/// pond's samples take what reaches them).
fn into_pond(w: &World, s: &pcore::space::samples::Samples, p: u32) -> f64 {
    (0..s.h.len()).filter(|&k| s.pond[k] == p).map(|k| w.discharge[k] as f64).sum()
}

/// A world `w` with a hill raised at sample `k` (radius `r` m, 60 m high) and settled.
fn hill_at(w: &World, k: usize, r: f64) -> World {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let place = [((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per];
    let mut v = w.clone();
    v.edit(&[Edit { place, act: Act::Ground { radius_m: r, height_m: HILL_M, stroke_m: 0.0, make: 0 } }]);
    v.settle();
    v
}

/// The height of the hills the tests of the flows raise, m.
const HILL_M: f64 = 60.0;
/// How far what runs into the open low ground may move when a hill moves its channels, a share: the rounding of the
/// yearly flows (32-bit).
const TO_LOW_SHARE: f64 = 1e-4;

/// A hill raised across a channel dams it: the yearly flows run down the samples' new ways, and the new pond the hill
/// dams, empty, takes all that comes into it till it fills, passing nothing on from its pass (`flow::build::reroute`),
/// so what runs into the open low ground is what ran into it before less what comes into the new ponds, to the
/// rounding of the flows. Of the test's channels, the first a hill dams into a new pond.
#[test]
fn a_hill_that_dams_a_channel_holds_back_what_runs_into_its_pond() {
    use pcore::space::network::NONE;
    let w = small_world();
    let s = w.terrain_samples();
    let before = to_low(&w, &s);
    let mut channels: Vec<usize> = (0..s.h.len()).filter(|&k| s.pond[k] == NONE && s.to[k] != NONE && s.h[k] > 0.0 && s.up[k] > 1e7).collect();
    channels.sort_by(|&a, &b| s.up[b].total_cmp(&s.up[a]));
    let passes: Vec<u32> = s.ponds.iter().map(|p| p.pass).collect();
    let dammed = channels.iter().take(DAM_TRIES).find_map(|&k| {
        let v = hill_at(&w, k, 0.3 * w.map.side);
        let t = v.terrain_samples();
        let new: Vec<usize> = (0..t.ponds.len()).filter(|&p| t.ponds[p].pass != NONE && !passes.contains(&t.ponds[p].pass)).collect();
        (!new.is_empty()).then(|| (to_low(&v, &t), new.iter().map(|&p| into_pond(&v, &t, p as u32)).sum::<f64>()))
    });
    let (after, held) = dammed.expect("a hill that dams a channel");
    assert!(before > 0.0 && held > 0.0 && ((after + held - before) / before).abs() < TO_LOW_SHARE, "ran to the low ground {before} mol/s, now {after}, the new pond holds back {held}");
}

/// A hill raised on a pond's pass moves its pass higher: its old pass no longer lets it over, and the pond, its liquid
/// now under its new pass, takes all that comes into it till it fills again (`flow::build::reroute`), so what runs
/// into the open low ground is what ran into it before less what comes into the pond, to the rounding of the flows, and
/// no flow is counted twice. Of the closed ponds, those that most comes into
/// first, the first whose pass a hill moves to a new sample out of it while it stays a pond.
#[test]
fn a_hill_on_a_pass_holds_back_what_runs_into_its_pond() {
    use pcore::space::network::NONE;
    let w = small_world();
    let s = w.terrain_samples();
    let before = to_low(&w, &s);
    // The closed ponds, by their keys and passes, those that most comes into first.
    let came = |p: usize| (0..s.h.len()).filter(|&k| s.pond[k] == p as u32).map(|k| w.discharge[k] as f64).sum::<f64>();
    let mut closed: Vec<(usize, u32, f64)> = s.ponds.iter().enumerate().filter(|p| p.1.pass != NONE).filter_map(|(p, pond)| (0..s.h.len()).find(|&k| s.pond[k] == p as u32).map(|k| (k, pond.pass, came(p)))).collect();
    closed.sort_by(|a, b| b.2.total_cmp(&a.2));
    let passes: Vec<u32> = s.ponds.iter().map(|p| p.pass).collect();
    let moved = closed.iter().find_map(|&(key, pass, _)| {
        let v = hill_at(&w, pass as usize, PASS_HILL_SHARE * w.map.side);
        let t = v.terrain_samples();
        let p = t.pond[key];
        (p != NONE && t.ponds[p as usize].pass != NONE && !passes.contains(&t.ponds[p as usize].pass) && t.pond[pass as usize] == NONE).then(|| (to_low(&v, &t), into_pond(&v, &t, p)))
    });
    let (after, held) = moved.expect("a hill that moves a pass");
    assert!(before > 0.0 && held > 0.0 && ((after + held - before) / before).abs() < TO_LOW_SHARE, "ran to the low ground {before} mol/s, now {after}, the pond holds back {held}");
}

/// The radius of the hill raised on a pass, a share of a square's side.
const PASS_HILL_SHARE: f64 = 0.05;

/// The channels a hill is raised across in the test of a dam, at most, the largest first.
const DAM_TRIES: usize = 20;

/// The ponds keep their numbers when the samples are built again after an edit (`Relief::ponds`): a basin adds its
/// own pond and renumbers none it did not reach, and a number never comes to name another pond: after a second basin
/// grows the first pond, each number names none or the pond that holds the key it had (an empty number reads that
/// pond), so whatever reads a pond by its number elsewhere reads the same.
#[test]
fn a_basin_renumbers_no_pond_it_did_not_reach() {
    use pcore::space::network::NONE;
    let mut w = small_world();
    pcore::flow::build::reshape(&mut w);
    let before = w.terrain_samples();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (place, r) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.4 * w.map.side);
    let act = Act::Basin { radius_m: r, depth_m: 5.0 };
    assert_eq!(w.edit(&[Edit { place, act }]), [true]);
    let after = w.terrain_samples();
    let members = |s: &pcore::space::samples::Samples, p: u32| (0..s.h.len()).filter(|&k| s.pond[k] == p).collect::<Vec<usize>>();
    // Each pond of before whose samples are those of a pond after: the same pond, at the same number.
    let same: Vec<u32> = (0..before.ponds.len() as u32).filter(|&p| {
        let m = members(&before, p);
        m.first().is_some_and(|&k| after.pond[k] != NONE && members(&after, after.pond[k]) == m)
    }).collect();
    assert!(!same.is_empty(), "ponds away from the basin");
    for p in same {
        let k = members(&before, p)[0];
        assert_eq!(after.pond[k], p, "pond {p}");
    }
    assert!(after.ponds.len() > before.ponds.len(), "the basin's own pond");
    let keys = w.relief.ponds.clone();
    assert_eq!(w.edit(&[Edit { place: [place[0] + r / w.map.side, place[1]], act }]), [true]);
    let grown = w.terrain_samples();
    for (p, &k) in keys.iter().enumerate() {
        let empty = grown.ponds.get(p).is_some_and(|q| q.level.is_nan());
        assert!(empty || (k != NONE && grown.pond[k as usize] == p as u32), "number {p} names a pond that does not hold its key");
    }
}

/// How far under the floor of the open low ground the test's pit is dug at its centre, m: its ground comes to rest as
/// it is dug (`World::rest`: its walls slide in and its rim spreads), so it stands shallower than it is dug.
const PIT_BELOW_M: f64 = 600.0;

/// A pit dug inland below the floor of the open low ground stays a closed basin: the open low ground is what lies under
/// its level joined to the seed's (`drain::open_from`), so the pit's samples are a pond with a pass and the seed's open
/// low ground stays open, however deep the pit. (Its brush is as wide as its depth over the slope loose ground rests
/// at: wider, the rim it spreads would reach the shore.)
#[test]
fn a_pit_deeper_than_the_open_low_ground_stays_a_closed_pond() {
    use pcore::space::network::NONE;
    let mut w = small_world();
    let i = inland(&w);
    let open = |s: &pcore::space::samples::Samples, k: usize| s.pond[k] != NONE && s.ponds[s.pond[k] as usize].pass == NONE;
    let s0 = w.terrain_samples();
    let low: Vec<usize> = (0..s0.h.len()).filter(|&k| open(&s0, k)).collect();
    let floor = s0.h.iter().copied().fold(f64::INFINITY, f64::min);
    drop(s0);
    let height = floor - PIT_BELOW_M - w.ground_z(i);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let act = Act::Ground { radius_m: height.abs() / pcore::space::REST, height_m: height, stroke_m: 0.0, make: 0 };
    assert!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }])[0]);
    w.settle();
    let s = w.terrain_samples();
    let pit = (0..s.h.len()).min_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).unwrap();
    assert!(s.h[pit] < floor && w.relief.shaped_at(pit) < 0.0, "the pit at {} m, the floor at {floor} m", s.h[pit]);
    assert!(s.pond[pit] != NONE && !open(&s, pit), "the pit is open low ground");
    assert!(low.iter().all(|&k| open(&s, k)), "the open low ground is closed");
}

/// An edit whose numbers are not finite is refused before it touches the world (`Edit::valid`): it is told as not made,
/// and the ground's amounts, its heat and the relief stay as they were, to the last bit.
#[test]
fn an_edit_of_numbers_not_finite_is_refused() {
    use pcore::store::Class;
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let state = |w: &World| (w.store.amounts(Class::Ground).iter().chain(w.store.heat(Class::Ground)).map(|x| x.to_bits()).collect::<Vec<u64>>(), w.relief.clone());
    let before = state(&w);
    let acts = [
        Act::Ground { radius_m: 0.4 * w.map.side, height_m: f64::NAN, stroke_m: 0.0, make: 0 },
        Act::Basin { radius_m: f64::INFINITY, depth_m: 5.0 },
        Act::Heat { radius_m: 0.4 * w.map.side, joules_m2: f64::INFINITY },
        Act::Clear { share: f64::NAN, about: place },
    ];
    let edits: Vec<Edit> = acts.iter().map(|&act| Edit { place, act }).chain([Edit { place: [f64::NAN, 1.0], act: Act::Strike }]).collect();
    assert!(w.edit(&edits).iter().all(|&done| !done));
    w.settle();
    assert!(state(&w) == before, "the world moved");
}

/// A basin that cannot be made after a stroke (its centre in the open low ground) still leaves the ground the stroke
/// shaped settled: the world is the one the stroke alone and its settling give, to the last bit of the ground's amounts
/// and heat.
#[test]
fn a_basin_not_made_still_settles_the_stroke_before_it() {
    use pcore::store::Class;
    let mut w = small_world();
    let i = inland(&w);
    assert!(shape(&mut w, i, 20.0));
    let mut alone = w.clone();
    let low = (0..w.mesh.cells().n()).find(|&j| !w.is_land(j)).expect("the open low ground");
    let [x0, y0, x1, y1] = w.map.bounds(low);
    let act = Act::Basin { radius_m: 0.3 * w.map.side, depth_m: 5.0 };
    assert_eq!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }]), [false]);
    w.settle();
    alone.settle();
    let state = |w: &World| w.store.amounts(Class::Ground).iter().chain(w.store.heat(Class::Ground)).map(|x| x.to_bits()).collect::<Vec<u64>>();
    assert!(state(&w) == state(&alone) && w.relief.version == alone.relief.version, "the stroke's ground not settled");
}

/// The store of the world, bit by bit, and every number the page reads of Flow (`flow_view`).
fn kept(w: &World) -> (Vec<u64>, String) {
    use pcore::store::Class;
    let classes = [Class::Ground, Class::Air, Class::Deep, Class::Bed, Class::Aside];
    (classes.iter().flat_map(|&c| w.store.amounts(c).iter().chain(w.store.heat(c))).map(|x| x.to_bits()).collect(), flow_view(w))
}

/// What Flow shows of the world: each cell's ground temperature and plateau and lowest level, the ponds' levels, the
/// levels of the parts and the share of land of each cell, and the means of each cell (as Debug text: exact).
fn flow_view(w: &World) -> String {
    let all: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let cells: Vec<_> = all.iter().map(|&i| (w.t_ground_last(i), w.thaw_node_last(i), pcore::flow::lowest(w, i))).collect();
    format!("{cells:?} {:?} {:?} {:?} {:?}", w.pond_levels(), pcore::flow::shores(w, &all), pcore::flow::means(w, &all), pcore::flow::levels(w, &all))
}

/// A copy of a stepped world is the world, to the last bit, in its store and in all Flow shows of it (it holds what
/// Flow built, `Scratch::clone`): `flow::ensure` on it finds only the tables of the map again. An edit and its settling
/// on the original, and the copy put back as an undo does, leave the store, the books and Flow's view as they were
/// before the edit.
#[test]
fn a_copy_of_a_stepped_world_is_the_world_and_undoes_an_edit_exactly() {
    let mut w = small_world();
    (0..3).for_each(|_| pcore::step(&mut w));
    let (i, books, was) = (inland(&w), Books::now(&w), kept(&w));
    let mut copy = w.clone();
    pcore::flow::ensure(&mut copy);
    assert!(kept(&copy) == was && books.drift(&copy) == (0.0, 0.0), "the copy is not the world");
    // The tables found again are those of the world: found twice, a copy steps as one that found them once.
    let (mut once, mut twice) = (w.clone(), w.clone());
    pcore::flow::ensure(&mut once);
    pcore::flow::ensure(&mut twice);
    twice.scratch = twice.scratch.clone();
    pcore::flow::ensure(&mut twice);
    (0..2).for_each(|_| (pcore::step(&mut once), pcore::step(&mut twice)).1);
    assert!(kept(&once) == kept(&twice), "tables found twice differ from found once");
    assert!(shape(&mut w, i, 20.0));
    w.settle();
    assert!(kept(&w) != was, "the edit changed nothing");
    let mut undone = copy;
    pcore::flow::ensure(&mut undone);
    assert!(kept(&undone) == was && books.drift(&undone) == (0.0, 0.0), "the undone world is not the world before the edit");
    pcore::step(&mut undone);
    books.assert_kept(&undone, 1e-9);
}

/// The liquid poured into a pond (`flow::pour`, as a basin pours it) comes from the outside node with its potential
/// energy where it comes to lie, as the ground an edit raises does (`World::cross`): the cell keeps its temperature, to
/// within the rounding, and the books are kept.
#[test]
fn a_poured_pond_leaves_its_cells_temperature() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let act = Act::Basin { radius_m: 0.4 * w.map.side, depth_m: 5.0 };
    assert_eq!(w.edit(&[Edit { place, act }]), [true]);
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let pond = s.pond[(place[1] * per) as usize * s.across + (place[0] * per) as usize];
    drop(s);
    let k = pcore::cover::Parts::of(&w.chem).expect("the liquid").liquid;
    let m3 = POURED_M * w.mesh.cells().area()[i];
    let mol = m3 * w.chem.subs[k].density[1] / w.chem.subs[k].molar_mass;
    let (books, t0) = (Books::now(&w), w.t_ground(i));
    assert_eq!(pcore::flow::pour(&mut w, pond, k, &[(i, m3)], |w, i, _| worldgen::testkit::put(w, k, i, mol)), [true], "the cell holds no part of its pond");
    books.assert_kept(&w, 1e-9);
    let t = w.t_ground(i);
    assert!((t - t0).abs() < POURED_KELVIN, "the cell went from {t0} K to {t} K");
}

/// The depth over its cell the test pours into a pond, m.
const POURED_M: f64 = 2.0;
/// How far the temperature of a cell a pond is poured into may move, K: the rounding of its heat.
const POURED_KELVIN: f64 = 1e-9;

/// A copied world (a shell's undo keeps one) steps as the world it was copied from, to the last bit: a copy of Flow's
/// working memory leaves out only room its passes write before they read (`flow::spare::Spare`).
#[test]
fn a_copied_world_steps_as_its_original() {
    use pcore::store::Class;
    let mut w = small_world();
    let i = inland(&w);
    assert!(shape(&mut w, i, 20.0));
    w.settle();
    let mut copy = w.clone();
    pcore::step(&mut w);
    pcore::step(&mut copy);
    let bits = |w: &World| [Class::Ground, Class::Air].iter().flat_map(|&c| w.store.amounts(c).iter().chain(w.store.heat(c))).map(|x| x.to_bits()).collect::<Vec<u64>>();
    assert!(bits(&w) == bits(&copy), "the copy stepped apart");
}

/// How far apart the test's two basins lie, in radii of their brushes: apart, each a pond of its own.
const TWO_APART: f64 = 2.4;

/// The share of the liquid standing in two ponds the ground newly covered may take into its pores, or give, as they
/// join.
const PORES_SHARE: f64 = 1e-3;

/// The pore room of the loose ground world `w` lost by its edits since `was`, m³: of each cell, the volume of its loose
/// solids that hold the ground up that went (`ground_volumes`), times φ / (1 − φ) of its porosity φ. The liquid those
/// pores held stays in the cell's ground (a cut takes solids alone), so ground cut under a pond frees it into the pond.
fn pore_room_taken(was: &World, w: &World) -> f64 {
    (0..w.mesh.cells().n()).map(|i| {
        let phi = was.pores(i).porosity;
        (ground_volumes(was, i)[0] - ground_volumes(w, i)[0]).max(0.0) * phi / (1.0 - phi).max(f64::MIN_POSITIVE)
    }).sum()
}

/// Two ponds at different levels joined by an edit between them keep all their liquid and stand as one: lowering the
/// ground between them, or a basin whose brush reaches both. A basin stands at the lower level (`World::basin`), the
/// one level the joined liquid can hold: the higher pond's floor about the brush is cut under it, so its liquid stays
/// standing in the joined pond, which the basin fills to its pass; lowered ground lets the higher pond's liquid run
/// down into the lower, with what the pores of the loose ground it took held (`pore_room_taken`: at most that much more
/// stands). The books are kept.
#[test]
fn an_edit_between_two_ponds_joins_them_and_keeps_their_liquid() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let r = 0.3 * w.map.side;
    let act = Act::Basin { radius_m: r, depth_m: 5.0 };
    let a = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let b = [a[0] + TWO_APART * r / w.map.side, a[1]];
    let mid = [(a[0] + b[0]) / 2.0, a[1]];
    assert_eq!(w.edit(&[Edit { place: a, act }, Edit { place: b, act }]), [true, true]);
    let pond_at = |w: &World, p: [f64; 2]| {
        let s = w.terrain_samples();
        let per = (s.across / w.map.w) as f64;
        s.pond[(p[1] * per) as usize * s.across + (p[0] * per) as usize]
    };
    // The liquid standing in the closed ponds, m³.
    let standing = |w: &World| w.pools().iter().filter(|p| !p.low).map(|p| p.volume).sum::<f64>();
    let (pa, pb) = (pond_at(&w, a), pond_at(&w, b));
    let levels = w.pond_levels();
    let (la, lb) = (levels[pa as usize], levels[pb as usize]);
    assert!(pa != pb && (la - lb).abs() > 1.0, "two ponds at different levels: {la} and {lb}");
    let lower = if la < lb { a } else { b };
    let before = standing(&w);
    let books = Books::now(&w);

    let mut lowered = w.clone();
    let down = Act::Ground { radius_m: r, height_m: -10.0, stroke_m: 0.0, make: 0 };
    assert_eq!(lowered.edit(&[Edit { place: mid, act: down }; 4]), [true; 4]);
    lowered.settle();
    books.assert_kept(&lowered, 1e-9);
    let joined = pond_at(&lowered, lower);
    assert!(joined != pcore::space::network::NONE && pond_at(&lowered, mid) == joined, "lowered: the ground between in the lower pond");
    let (after, freed) = (standing(&lowered), pore_room_taken(&w, &lowered));
    assert!(after > (1.0 - PORES_SHARE) * before && after < (1.0 + PORES_SHARE) * before + freed, "lowered: {after} m³ stand of {before}, {freed} m³ of pores taken");

    let mut dug = w.clone();
    assert_eq!(dug.edit(&[Edit { place: mid, act }]), [true]);
    books.assert_kept(&dug, 1e-9);
    let joined = pond_at(&dug, mid);
    assert!(pond_at(&dug, a) == joined && pond_at(&dug, b) == joined, "a basin between: the two ponds and the basin one pond");
    let level = dug.pond_levels()[joined as usize];
    assert!(level >= la.min(lb) - 1e-6 && level < la.max(lb), "a basin between stands at {level}, the ponds at {la} and {lb}");
    assert!(standing(&dug) >= (1.0 - PORES_SHARE) * before, "a basin between: {} m³ stand of {before}", standing(&dug));
}

/// An impact (`Act::Impact`) cuts a bowl and lays what it took about it: the ground under its centre stands lower by
/// most of its depth, its rim higher than it stood, the volume the edits shaped is none (what the bowl gave, the blanket
/// took), and the books are kept, as they are once it settles. Settling does not wear it: the samples built again
/// stand as the crater was cut.
#[test]
fn an_impact_cuts_a_bowl_and_lays_its_rim() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let books = Books::now(&w);
    let height = |w: &World| { let s = w.terrain_samples(); (0..s.h.len()).map(|k| s.height_now(&w.relief, k)).collect::<Vec<f64>>() };
    let (place, r, depth) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.5 * w.map.side, 40.0);
    assert_eq!(w.edit(&[Edit { place, act: Act::Impact { radius_m: r, depth_m: depth } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let centre = disc_samples(&w, place, 0.1 * r);
    assert!(centre.iter().all(|&k| w.relief.shaped[k] < -0.5 * depth), "the centre fell {:?}", centre.iter().map(|&k| w.relief.shaped[k]).collect::<Vec<_>>());
    let rim: Vec<usize> = disc_samples(&w, place, 1.6 * r).into_iter().filter(|k| !disc_samples(&w, place, 1.1 * r).contains(k)).collect();
    assert!(rim.iter().all(|&k| w.relief.shaped[k] > 0.0), "the rim rose");
    assert!(shaped(&w).abs() < 1e-6 * depth * disc(r), "the edits shaped {} m3", shaped(&w));
    let cut = height(&w);
    w.settle();
    books.assert_kept(&w, 1e-9);
    let built = &w.terrain_samples().h;
    assert!(centre.iter().chain(&rim).all(|&k| (built[k] - cut[k]).abs() < 1e-3 * depth), "the crater wore as it settled");
}

/// Where the surge `e` comes ashore on `w` and how far it runs up the land (`Course::ashore`), its course run to its end
/// on a copy of `w`.
fn ashore(w: &World, e: Edit) -> Option<pcore::edit::Ashore> {
    let mut v = w.clone();
    let mut c = v.begin_course(&e)?;
    c.advance(&v, f64::INFINITY);
    c.ashore()
}

/// A surge's depth, m, over the highest ground of `w`: its surface covers all the land under it.
fn over_the_land(w: &World) -> f64 {
    w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h)) + 10.0
}

/// A surge (`Act::Surge`) moves ground: the ground it scoured is laid again (the edits shaped no ground in all: what is
/// taken is laid, substance by substance), some samples are lower and some higher, and the books are kept.
#[test]
fn a_surge_lays_again_the_ground_it_scoured() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (books, was) = (Books::now(&w), built(&w));
    assert_eq!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Surge { radius_m: 0.4 * w.map.side, depth_m: over_the_land(&w), source: Source::Open } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let laid: Vec<f64> = built(&w).iter().zip(&was).map(|(a, b)| a - b).collect();
    let s = w.terrain_samples();
    let moved = shaped(&w) + laid.iter().enumerate().map(|(k, &m)| m * s.area(k)).sum::<f64>();
    assert!(moved.abs() < 1e-6 * w.map.side.powi(2), "the ground moved made or lost {moved} m3");
    assert!(w.relief.shaped.iter().any(|&m| m < 0.0) && laid.iter().any(|&m| m > 0.0), "ground was scoured and laid");
}

/// A surge that comes ashore runs up the land only as high as its level, and carries the dead plants it drowned to the
/// limit of its run-up: the samples it laid them on are ones it flooded beside land it did not flood, and the books are
/// kept (they went from the cells they died on to the cells they lie on).
#[test]
fn a_surge_lays_the_dead_it_drowned_at_the_limit_of_its_run_up() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let n = w.mesh.cells().n();
    for i in (0..n).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        worldgen::testkit::cover(&mut w, i, 30.0);
    }
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let books = Books::now(&w);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    assert_eq!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Surge { radius_m: 0.2 * w.map.side, depth_m: 0.1 * high, source: Source::Open } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let s = w.terrain_samples();
    let flooded: std::collections::BTreeSet<usize> = w.aftermath.flood.iter().filter(|f| f.1[1] > 0.0).map(|f| f.0 as usize).collect();
    assert!(flooded.iter().any(|&k| s.h[k] > 0.0) && s.h.iter().enumerate().any(|(k, &h)| h > 0.0 && !flooded.contains(&k)), "it flooded some of the land, not all");
    let laid: Vec<usize> = w.aftermath.flood.iter().filter(|f| f.1[2] > 0.0).map(|f| f.0 as usize).collect();
    assert!(!laid.is_empty(), "the dead were laid somewhere");
    let beside = |k: usize| [k.wrapping_sub(1), k + 1, k.wrapping_sub(s.across), k + s.across].into_iter().any(|j| j < s.h.len() && s.h[j] > 0.0 && !flooded.contains(&j));
    assert!(laid.iter().all(|&k| flooded.contains(&k) && beside(k)), "the dead lie at the limit of the run-up");
}

/// A flood kills plants like a clearing, but the walls of the tall ones stand dead (`World::drown`, `Config::edit_stand`
/// of them): they stay in the cover with their heat, so the books are kept, and fewer lie as remains than a clearing
/// leaves.
#[test]
fn a_flood_leaves_the_walls_of_tall_plants_standing_dead() {
    let remains = |w: &World| w.store.amounts(pcore::store::Class::Ground).iter().sum::<f64>();
    let mut stands = [0.0; 2];
    let mut lying = [0.0; 2];
    for (n, stand) in [false, true].into_iter().enumerate() {
        let mut w = small_world();
        worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
        let i = inland(&w);
        worldgen::testkit::cover(&mut w, i, 30.0);
        let books = Books::now(&w);
        let ground = remains(&w);
        assert!(if stand { w.drown(i, 1.0, None).is_some() } else { w.clear(i, 1.0, None) });
        books.assert_kept(&w, 1e-9);
        (stands[n], lying[n]) = (pcore::flame::snag(&w, i), remains(&w) - ground);
    }
    assert!(stands[0] == 0.0 && stands[1] > 0.0, "dead walls standing after a clearing {} and a flood {}", stands[0], stands[1]);
    assert!(lying[1] < lying[0], "the flood laid {} as remains, the clearing {}", lying[1], lying[0]);
}

/// A blast (`Act::Flatten`) kills like a clearing, but the trunks of the tall plants lie dead on their ground, pointing
/// away from it (`Patch::lie`, a unit vector along them where all lie), and the books are kept.
#[test]
fn a_blast_fells_the_tall_plants_away_from_it() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place, act: Act::Flatten { share: 1.0, from: [place[0], place[1] + 3.0] } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let lie = w.life.cover(i).patches[0].lie;
    assert!(pcore::flame::snag(&w, i) > 0.0, "the felled trunks lie in the cover");
    assert!(lie[0].abs() < 1e-6 && (lie[1] + 1.0).abs() < 1e-6, "the trunks point {lie:?}, away from a blast to their south");
}

/// The plants of cell `i` of `w` taller than `Physics::surface_m`, and the widest of their stems, m.
fn tall(w: &World, i: usize) -> (f64, f64) {
    let p = pcore::cover::Parts::of(&w.chem).expect("a cover");
    let (ph, mm, rho) = (&w.cfg.phys, p.mm(&w.chem), w.chem.subs[p.sub[pcore::cover::WALL]].density[0]);
    let c = w.life.cover(i);
    let mut out = (0.0, 0.0f64);
    for x in c.held() {
        let s = c.sizes(ph, &mm, x);
        for g in (0..s.held).filter(|&g| s.height(ph, rho, g) > ph.surface_m) {
            out = (out.0 + s.count[g], out.1.max(s.stem(ph, rho, g)));
        }
    }
    out
}

/// A flow `h` m deep over the highest ground of cell `i` of `w`, running `u` m/s east over all its land (`Flow`).
fn flow_over(w: &World, i: usize, (h, u): (f64, f64)) -> pcore::edit::Flow {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let top = w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| w.terrain_samples().h[w.terrain_samples().index(&f)]).fold(f64::MIN, f64::max);
    pcore::edit::Flow { area: pcore::contract::land(w, i), place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], push: h * h * u * u, lean: [1.0, 0.0], rush: u * u, level: top + h }
}

/// The density of the key liquid, kg/m³.
fn liquid_density(w: &World) -> f64 {
    let k = pcore::cover::Parts::of(&w.chem).expect("the liquid").liquid;
    w.chem.subs[k].density[1]
}

/// A flood's force breaks stems (`World::press`, `cover::bears`): a flow 5 m deep running 5 m/s over a stand of trees
/// some 8 cm across fells most of them, their trunks lying along the flow, counted as broken (`life::BROKEN`), and the
/// books are kept; a flow 0.5 m deep running 0.5 m/s breaks none.
#[test]
fn a_fast_deep_flow_fells_a_tall_stand_and_a_slow_shallow_one_does_not() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 10.0);
    let (rho, before) = (liquid_density(&w), tall(&w, i).0);
    assert!(before > 0.0, "no tall plants");
    let books = Books::now(&w);
    assert!(w.press(i, &[flow_over(&w, i, (0.5, 0.5))], rho).is_none() && tall(&w, i).0 == before, "a slow shallow flow broke stems");
    assert!(w.press(i, &[flow_over(&w, i, (5.0, 5.0))], rho).is_some(), "a fast deep flow broke nothing");
    books.assert_kept(&w, 1e-9);
    assert!(tall(&w, i).0 < 0.5 * before, "{} of {before} tall plants stand", tall(&w, i).0);
    assert!(w.counts.cover_lost[pcore::life::BROKEN as usize] > 0.0, "none counted as broken");
    let c = w.life.cover(i);
    assert!(c.patches[..c.patch_count()].iter().any(|p| p.snag.iter().sum::<f64>() > 0.0 && p.lie[0] > 0.5), "no trunks lie east, along the flow");
}

/// Thick stems stand where thin ones break (`cover::bears`: a stem's breaking moment goes with its width cubed): of a
/// stand of thin trees and one of thick trees in the same flow, the thin break at a slower flow.
#[test]
fn thick_stems_stand_where_thin_ones_break() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    let rho = liquid_density(&w);
    // (The slowest flow 3 m deep, by steps of 0.25 m/s, that breaks a stem of a stand of `kg` a m².)
    let breaks_at = |kg: f64| {
        let mut v = w.clone();
        worldgen::testkit::cover(&mut v, i, kg);
        let width = tall(&v, i).1;
        let u = (1..200).map(|n| 0.25 * n as f64).find(|&u| v.clone().press(i, &[flow_over(&v, i, (3.0, u))], rho).is_some());
        (width, u.expect("a flow that breaks it"))
    };
    let (thin, thick) = (breaks_at(3.0), breaks_at(30.0));
    assert!(thin.0 < thick.0 && thin.1 < thick.1, "stems {} m wide break at {} m/s, {} m wide at {} m/s", thin.0, thin.1, thick.0, thick.1);
}

/// A clearing lies where its brush lay (`Footprint::Near`, `inside::patch_ground`): a brush centred on a cell's west edge
/// clears the share of the cell it covers, and the new patch's ground is the samples it covered, to within one.
#[test]
fn a_clearing_lies_where_its_brush_lay() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let b = Brush { centre: [x0, (y0 + y1) / 2.0], radius_m: 0.4 * w.map.side };
    let u = w.under(&[b]).into_iter().find(|u| u.cell == i).expect("the brush covers the cell");
    assert_eq!(w.edit(&[Edit { place: u.place, act: Act::Clear { share: u.share, about: b.centre } }]), [true]);
    let g = pcore::inside::patch_ground(&w, i);
    let k = w.life.cover(i).patch_count() - 1;
    let covered = |p: usize| {
        let at = [x0 + ((p % g.side) as f64 + 0.5) * (x1 - x0) / g.side as f64, y0 + ((p / g.side) as f64 + 0.5) * (y1 - y0) / g.side as f64];
        (at[0] - b.centre[0]).hypot(at[1] - b.centre[1]) * w.map.side <= b.radius_m
    };
    let wrong = (0..g.of.len()).filter(|&p| (g.of[p] as usize == k) != covered(p)).count();
    assert!(wrong <= 1, "{wrong} samples of the patch lie off the brush");
}

/// A surge (`Act::Surge`) lays the key liquid on the land it runs up over from the outside node, as deep as it stood
/// over each sample (`Aftermath::flood`), and it stands over the ground (a sheet): the ground holds more of it, no more
/// than was laid (what ran off past the open edges left), and the books are kept; its backwash runs back into the open
/// liquid (`Aftermath::silt`).
#[test]
fn a_surge_lays_its_liquid_on_the_land() {
    use pcore::store::Class;
    let mut w = small_world();
    let depth = over_the_land(&w);
    let k = pcore::cover::Parts::of(&w.chem).expect("the liquid").liquid;
    let n = w.mesh.cells().n();
    let held = |w: &World| w.store.amounts(Class::Ground)[k * n..(k + 1) * n].iter().sum::<f64>() * w.chem.subs[k].molar_mass / w.chem.subs[k].density[1];
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let r = 0.4 * w.map.side;
    let (books, before) = (Books::now(&w), held(&w));
    // (The liquid the surge stands over the land it floods: its head over each land sample its run-up reaches. The shore it
    // scours under the planet's level is the open liquid's after, so the counters of the flood no longer hold it.)
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let run = ashore(&w, Edit { place, act: Act::Surge { radius_m: r, depth_m: depth, source: Source::Open } }).expect("a coast within reach");
    let s = w.terrain_samples();
    let laid: f64 = run.levels.iter().filter(|l| s.h[l.0] > 0.0).map(|l| l.2.max(0.0) * s.area(l.0)).sum();
    drop(s);
    assert_eq!(w.edit(&[Edit { place, act: Act::Surge { radius_m: r, depth_m: depth, source: Source::Open } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let gained = held(&w) - before;
    assert!(gained > 0.0 && gained <= 1.05 * laid, "the ground gained {gained} m3 of a surge of about {laid} m3");
    // (Its backwash runs back into the open liquid, carrying silt there for the page.)
    assert!(w.aftermath.silt.iter().any(|s| s.1 > 0.0), "the backwash brought nothing to the open liquid");
}

/// A surge from the open low ground (`Source::Open`) comes ashore at the coast nearest its place, within the reach of its wave: a wave
/// too low to run as far inland as the open ground lies from the place floods nothing; one that reaches floods the land from the
/// coast, not about the place; and a surge from the body of liquid at its place (`Source::Ring`) floods
/// nothing where none lies within its radius.
#[test]
fn a_surge_comes_ashore_from_the_open_ground_where_its_wave_can_reach() {
    let w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let at = |act| Edit { place, act };
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let r = 0.05 * w.map.side;
    assert_eq!(w.clone().edit(&[at(Act::Surge { radius_m: r, depth_m: 0.001, source: Source::Open })]), [false], "a wave of a millimetre ran up from far open ground");
    assert_eq!(w.clone().edit(&[at(Act::Surge { radius_m: r, depth_m: 0.1 * high, source: Source::Ring })]), [false], "a surge came ashore from a body of liquid that is not there");
    let from_coast = ashore(&w, at(Act::Surge { radius_m: r, depth_m: 0.1 * high, source: Source::Open })).expect("a coast within reach");
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let sample = |p: [f64; 2]| (p[1] * per) as usize * s.across + (p[0] * per) as usize;
    assert!(s.open_samples().contains(&sample(from_coast.at)), "it does not come ashore over the open liquid");
    let flooded: std::collections::BTreeSet<usize> = from_coast.levels.iter().filter(|l| l.2 > 0.0 && s.h[l.0] > 0.0).map(|l| l.0).collect();
    let all: std::collections::BTreeSet<usize> = from_coast.levels.iter().map(|l| l.0).collect();
    assert!(!flooded.is_empty(), "it flooded no land");
    // (Its edge lies where its level meets the ground: every sample beside a flooded one was met, none cut off by a search radius.)
    let around = |k: usize| [k - 1, k + 1, k - s.across, k + s.across, k - s.across - 1, k - s.across + 1, k + s.across - 1, k + s.across + 1];
    assert!(flooded.iter().filter(|&&k| k > s.across && k + s.across + 1 < s.h.len()).all(|&k| around(k).iter().all(|j| all.contains(j) || s.open_samples().contains(j))), "the run-up ends short of the ground that stands over its level");
    let far = flooded.iter().map(|&k| ((k % s.across) as f64 + 0.5 - from_coast.at[0] * per).hypot((k / s.across) as f64 + 0.5 - from_coast.at[1] * per)).fold(0.0f64, f64::max) * w.map.length(pcore::space::terrain::SAMPLE_DEPTH);
    assert!(far > 4.0 * r, "it ran {far} m inland, no farther than a search of 4 radii of {r} m");
    // (Running down the ground it does not deepen: no flow stands deeper over the ground than the wave stood over the open ground.)
    let deepest = from_coast.levels.iter().map(|l| l.2).fold(0.0f64, f64::max);
    assert!(deepest <= w.cfg.edit_runup * 0.1 * high + 1e-9, "a flow stands {deepest} m over the ground, the wave {} m over the open ground", w.cfg.edit_runup * 0.1 * high);
}

/// The liquid a surge lays comes at the ground's temperature, so the surface of no cell it reaches, its land or its
/// liquid, ends warmer or colder than a kelvin past the surfaces it found: what a cell of parts gains or loses comes with
/// its own heat to the part it goes to.
#[test]
fn a_surge_leaves_the_surface_temperatures_within_those_it_found() {
    let mut w = small_world();
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let range = |w: &World| (0..n).map(|i| w.t_surface_last(i)).fold([f64::INFINITY, f64::NEG_INFINITY], |[a, b], t| [a.min(t), b.max(t)]);
    let before = range(&w);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    assert_eq!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Surge { radius_m: 0.4 * w.map.side, depth_m: 0.1 * high, source: Source::Open } }]), [true]);
    w.settle();
    let after = range(&w);
    assert!(after[0] > before[0] - 1.0 && after[1] < before[1] + 1.0, "the surfaces span {after:?} K after the surge, {before:?} K before");
}

/// The liquid of a surge stands over the land it floods (`flow::lay_sheet`) through the edits' settling, with a level over
/// the ground of the cells it covers; the month's passes run it off a share at a time.
#[test]
fn a_surge_leaves_a_sheet_that_the_next_month_runs_off() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let all: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let depth = over_the_land(&w);
    assert_eq!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Surge { radius_m: 0.4 * w.map.side, depth_m: depth, source: Source::Open } }]), [true]);
    w.settle();
    let stands = |w: &World| pcore::flow::sheet_levels(w, &all).iter().filter(|&&l| l > 0.0).count();
    let depth = |w: &World| pcore::flow::sheet_depths(w).iter().map(|d| d.1).sum::<f64>();
    assert!(stands(&w) > 0, "no sheet stands over the flooded land");
    let first = depth(&w);
    pcore::step(&mut w);
    let later = depth(&w);
    assert!(later < 0.6 * first, "the sheet is {later} m deep over the cells after the month's pass, {first} m before");
    for _ in 0..6 {
        pcore::step(&mut w);
    }
    assert!(depth(&w) < 0.1 * first, "the sheet is still {} m deep after seven months", depth(&w));
}

/// The flood a surge leaves at a coast is the land's (`Aftermath::flood`): each sample it names is land, out of the open
/// liquid and the ponds, and no deeper over its channel's bed than the surge's level over the planet's
/// (`Config::edit_runup` × its height) stands over the bed. It lays no more than `Config::edit_deposit_m` of ground on
/// the land. A second surge as high at once runs over what the first left: its liquid stands no higher (the waves do
/// not stack), the sheet left holds no less, and the books are kept.
#[test]
fn a_surge_floods_the_land_to_its_level_and_a_second_one_stands_no_higher() {
    let mut w = small_world();
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let surge = Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Surge { radius_m: 0.3 * w.map.side, depth_m: 0.1 * high, source: Source::Open } };
    let (books, was) = (Books::now(&w), built(&w));
    let level = w.cfg.edit_runup * 0.1 * high;
    let below = |w: &World| {
        let (s, levels) = (w.terrain_samples(), w.pond_levels());
        let wet = |k: usize| s.pond[k] != pcore::space::network::NONE && levels.get(s.pond[k] as usize).is_some_and(|&l| l.is_finite() && l >= s.h[k]);
        assert!(!w.aftermath.flood.is_empty(), "it flooded no land");
        for &(k, [_, deep, _]) in &w.aftermath.flood {
            let k = k as usize;
            assert!(s.h[k] > 0.0 && !wet(k), "sample {k} at {} m is flooded under standing liquid", s.h[k]);
            let bed = w.channel(w.cell_under(centre_of(w, k)), w.discharge.get(k).map_or(0.0, |&q| q as f64)).depth;
            assert!((deep as f64) <= level - s.h[k] + bed + 1e-3, "sample {k} at {} m flooded {deep} m deep over its bed by a level of {level} m", s.h[k]);
        }
    };
    assert_eq!(w.edit(&[surge]), [true]);
    below(&w);
    let sheet = |w: &World| pcore::flow::sheet_depths(w).iter().map(|d| d.1 * w.mesh.cells().area()[d.0 as usize]).sum::<f64>();
    let (first, s) = (sheet(&w), w.terrain_samples());
    let on: Vec<f64> = built(&w).iter().zip(&was).map(|(a, b)| a - b).collect();
    let laid = on.iter().enumerate().filter(|&(k, _)| s.h[k] > 0.0).fold(0.0f64, |a, (_, &m)| a.max(m));
    assert!(laid > 0.0 && laid <= w.cfg.edit_deposit_m + 1e-9, "it laid {laid} m on the land, at most {} m", w.cfg.edit_deposit_m);
    drop(s);
    assert_eq!(w.edit(&[surge]), [true]);
    books.assert_kept(&w, 1e-9);
    below(&w);
    let second = sheet(&w);
    assert!(second >= first, "the sheet holds {second} m3 after a second surge, {first} m3 after the first");
}

/// Two floods of a cell, the first drowning nearly all its land: the first's patch of the drowned takes all the land
/// samples and the second's is left none (`inside::patch_ground`), which holds no sample.
#[test]
fn a_flood_patch_left_no_land_holds_none() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    let foot = Some(pcore::cover::Footprint::Flood { at: centre_of(&w, floor_of(&w, i)).map(|v| v as f32), level: 1e4, reach: 1e6 });
    assert!(w.drown(i, 0.9999, foot).is_some() && w.drown(i, 0.0001, foot).is_some());
    let (g, c) = (pcore::inside::patch_ground(&w, i), w.life.cover(i));
    let last = c.patch_count() - 1;
    assert!(c.patches[last].foot == foot && g.of.iter().all(|&p| p as usize != last), "the last flood's patch holds ground");
}

/// The lowest terrain sample of cell `i` (its valley floor).
fn floor_of(w: &World, i: usize) -> usize {
    let s = w.terrain_samples();
    w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| s.index(&f)).min_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).expect("a sample")
}

/// The centre of terrain sample `k`, in squares.
fn centre_of(w: &World, k: usize) -> [f64; 2] {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    [((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per]
}

/// The plants of all the cells of `w`, mol.
fn plants(w: &World) -> f64 {
    (0..w.mesh.cells().n()).map(|i| w.life.cover(i).mol.iter().flatten().sum::<f64>()).sum()
}

/// `small_world` with its soil and its land all planted.
fn planted() -> World {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        worldgen::testkit::cover(&mut w, i, 30.0);
    }
    w
}

/// A deluge (`Act::Rain`) of `depth` m at its centre over a brush 3 km across, on the valley floor of dry land far from
/// the open liquid, its land all planted (`planted`): the world after it, the sample under its centre, the plants
/// before it, mol, and the books before it.
fn rained(depth: f64) -> (World, usize, f64, Books) {
    let mut w = planted();
    let (k, mass, books) = (floor_of(&w, inland(&w)), plants(&w), Books::now(&w));
    assert_eq!(w.edit(&[Edit { place: centre_of(&w, k), act: Act::Rain { radius_m: 1500.0, depth_m: depth } }]), [true]);
    (w, k, mass, books)
}

/// The piece of its time a course is run by between two frames, s: an hour of a deluge of a day.
const PIECE_S: f64 = 3600.0;

/// A deluge on dry inland ground floods it with no open liquid near (`Act::Rain`), run as a course in pieces: while it
/// runs, a stream past its brush carries a channel's swell (`Frame::channel` from `flow::FLOOD_LEAST_M3S` on); once laid
/// the books are kept, a flood stands on its land (`Aftermath::flood`, a sheet over the cells), and the channels it
/// swells (`flow::flood_channels`) are those of its course's last frame (`flow::swollen`), so they do not change at the
/// laying; it drowns more of the plants the deeper it is, and the months' passes run its sheet off and its channels
/// fall back.
#[test]
fn a_deluge_inland_floods_swells_the_channels_drowns_by_depth_and_drains() {
    let mut w = planted();
    let (centre, before, books) = (floor_of(&w, inland(&w)), plants(&w), Books::now(&w));
    let mut c = w.begin_course(&Edit { place: centre_of(&w, centre), act: Act::Rain { radius_m: 1500.0, depth_m: 0.5 } }).expect("a course");
    let s = w.terrain_samples();
    let far = |k: usize| s.h[k] < s.h[centre] && w.map.length(pcore::space::terrain::SAMPLE_DEPTH) * ((k % s.across) as f64 - (centre % s.across) as f64).hypot((k / s.across) as f64 - (centre / s.across) as f64) > 1500.0;
    let swells = |f: &pcore::edit::Frame| -> Vec<(usize, f64)> {
        (0..f.channel.len()).filter(|&at| f.channel[at] as f64 >= pcore::flow::FLOOD_LEAST_M3S).map(|at| ((f.first[1] + at / f.across) * s.across + f.first[0] + at % f.across, f.channel[at] as f64)).collect()
    };
    let mut swelled_far = false;
    while !c.over() {
        c.advance(&w, c.time() + PIECE_S);
        swelled_far |= swells(&c.frame(&w)).iter().any(|p| far(p.0));
    }
    assert!(swelled_far, "no stream past the brush swells its channel while the deluge runs");
    let last = swells(&c.frame(&w));
    drop(s);
    assert!(w.end_course(c));
    books.assert_kept(&w, 1e-9);
    assert!(w.aftermath.flood.iter().any(|f| f.1[0] > 0.1), "no flood stands over 10 cm deep");
    let laid = pcore::flow::flood_channels(&w);
    assert_eq!(laid.iter().map(|p| p.0 as usize).collect::<Vec<_>>(), last.iter().map(|p| p.0).collect::<Vec<_>>(), "the laid world swells other channels than the course's last frame");
    for ((k, now), &(_, q)) in laid.iter().zip(&last) {
        let ran = pcore::flow::swollen(&w, *k as usize, q);
        assert!((now.width - ran.width).abs() <= 1e-6 * ran.width && (now.depth - ran.depth).abs() <= 1e-6 * ran.depth, "at the sample {k} the course's last flow swells a channel {} m wide, {} m deep, the laid world {} m, {} m", ran.width, ran.depth, now.width, now.depth);
    }
    w.settle();
    books.assert_kept(&w, 1e-9);
    let (light, _, light_before, _) = rained(0.1);
    let (killed, light_killed) = (1.0 - plants(&w) / before, 1.0 - plants(&light) / light_before);
    assert!(killed > light_killed && killed > 0.0, "a deluge of 0.5 m killed {killed} of the plants, of 0.1 m {light_killed}");
    let depth = |w: &World| pcore::flow::sheet_depths(w).iter().map(|d| d.1).sum::<f64>();
    let first = depth(&w);
    assert!(first > 0.0, "no sheet stands");
    for _ in 0..3 {
        pcore::step(&mut w);
    }
    assert!(depth(&w) < 0.1 * first, "the sheet is {} m deep after three months, {first} m at first", depth(&w));
    assert!(pcore::flow::flood_channels(&w).len() < laid.len(), "the swollen channels do not fall back");
}

/// The dead of a flood lie where it ran (`Footprint::Flood`, `inside::patch_ground`): of each cell a deluge drowned
/// plants on, the patch of the drowned holds a larger share of the samples it flooded than of the cell's own land.
#[test]
fn a_floods_dead_lie_on_the_ground_it_flooded() {
    let (w, _, _, _) = rained(0.5);
    let s = w.terrain_samples();
    let flooded: std::collections::BTreeSet<usize> = w.aftermath.flood.iter().filter(|f| f.1[1] > 0.1).map(|f| f.0 as usize).collect();
    let mut cells = 0;
    for i in 0..w.mesh.cells().n() {
        let c = w.life.cover(i);
        let Some(k) = (1..c.patch_count()).find(|&k| matches!(c.patches[k].foot, Some(pcore::cover::Footprint::Flood { .. }))) else { continue };
        let g = pcore::inside::patch_ground(&w, i);
        let leaves: Vec<usize> = w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| s.index(&f)).collect();
        let share = |of: &dyn Fn(usize) -> bool| (0..leaves.len()).filter(|&p| of(p) && flooded.contains(&leaves[p])).count() as f64 / (0..leaves.len()).filter(|&p| of(p)).count().max(1) as f64;
        let (mine, all) = (share(&|p| g.of[p] as usize == k), share(&|_| true));
        assert!(mine > all, "cell {i}: its patch of the drowned is {mine} flooded, the cell {all}");
        cells += 1;
    }
    assert!(cells > 0, "the deluge drowned no plants");
}

/// The dead of a flood lie on its lowest ground, where it stood deepest (`Footprint::Flood`, `inside::patch_ground`):
/// of each cell a surge killed plants on, each patch of its dead holds ground under the height it names
/// (`PatchGround::level`, no higher than the level the flood stood to), and no sample well within its reach that the
/// patches after it or the living rest hold lies lower; so the dead run on along the low ground from cell to cell,
/// across their edges, and the cell's ground over the flood's level, a hill it left dry, stays in the patches that
/// live. The books are kept.
#[test]
fn a_floods_dead_lie_on_its_lowest_ground_and_a_dry_hill_keeps_its_plants() {
    use pcore::cover::Footprint;
    let mut w = planted();
    let e = coast_surge(&w);
    let books = Books::now(&w);
    assert_eq!(w.edit(&[e]), [true]);
    books.assert_kept(&w, 1e-9);
    let (s, ponds) = (w.terrain_samples(), w.pond_levels());
    let (mut cells, mut hills) = (0, 0);
    for i in 0..w.mesh.cells().n() {
        let c = w.life.cover(i);
        let g = pcore::inside::patch_ground(&w, i);
        let ks: Vec<usize> = w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| s.index(&f)).collect();
        // (Of a sample, how far its centre lies from a point, m east and south of the cell's north-west corner: within
        // a sample's diagonal, as the core finds the centres by each row's width.)
        let (wide, high) = ((g.bounds[2] - g.bounds[0]) * w.map.side / g.side as f64, (g.bounds[3] - g.bounds[1]) * w.map.side / g.side as f64);
        let from = |p: usize, [x, y]: [f64; 2]| (((p % g.side) as f64 + 0.5) * wide - x).hypot(((p / g.side) as f64 + 0.5) * high - y);
        for k in 1..c.patch_count() {
            let Some(Footprint::Flood { at, level: stood, reach }) = c.patches[k].foot else { continue };
            let under = g.level[k].expect("a flood's patch holds ground under its level");
            assert!(under <= f64::from(stood), "cell {i}: its dead lie under {under} m, the flood stood to {stood} m");
            let (point, reach) = ([0, 1].map(|a| (f64::from(at[a]) - g.bounds[a]) * w.map.side), f64::from(reach));
            for (p, &sample) in ks.iter().enumerate() {
                let h = s.h[sample];
                if g.of[p] as usize == k {
                    assert!(h <= under, "cell {i}: the flood's dead lie on ground at {h} m, over {under} m");
                } else if (g.of[p] == 0 || g.of[p] as usize > k) && pcore::flow::dry_at(&s, &ponds, sample) && from(p, point) < reach - wide.hypot(high) {
                    assert!(h >= under, "cell {i}: ground at {h} m, under the flood's dead at {under} m, lives");
                }
            }
            cells += 1;
            hills += (0..ks.len()).any(|p| s.h[ks[p]] >= f64::from(stood) && g.of[p] == 0) as usize;
        }
    }
    assert!(cells > 0 && hills > 0, "of {cells} cells a flood killed plants on, {hills} hold ground over its level that lives");
}

/// A closed hollow keeps the liquid a flood leaves in it (`World::flood`): a deluge that falls on a crater (an impact
/// cut in the inland ground, a pond with a pass) stands in the crater's body, not as a sheet that runs off the cell: of
/// what fell inside its rim the body holds most right after, and as much a month after (it only gains from what runs
/// into it), and the books are kept.
#[test]
fn a_deluge_leaves_its_liquid_in_the_crater_it_falls_in() {
    let mut w = small_world();
    let i = inland(&w);
    let place = centre_of(&w, floor_of(&w, i));
    let r = 0.15 * w.map.side;
    assert_eq!(w.edit(&[Edit { place, act: Act::Impact { radius_m: r, depth_m: 0.4 * r } }]), [true]);
    w.settle();
    let s = w.terrain_samples();
    let pond = s.pond[floor_of(&w, i)];
    assert!(pond != pcore::space::network::NONE && s.ponds[pond as usize].pass != pcore::space::network::NONE, "the crater is no closed hollow");
    let rim = disc_samples(&w, place, r);
    let (depth, brush) = (1.0, 2.0 * r);
    let fell: f64 = disc_samples(&w, place, brush).iter().filter(|k| rim.contains(k)).map(|&k| depth * pcore::edit::falloff(w.map.length(pcore::space::terrain::SAMPLE_DEPTH) * ((k % s.across) as f64 + 0.5 - place[0] * (s.across / w.map.w) as f64).hypot((k / s.across) as f64 + 0.5 - place[1] * (s.across / w.map.w) as f64) / brush) * s.area(k)).sum();
    drop(s);
    let held = |w: &World| w.pools().iter().find(|p| p.pond == pond as usize).map_or(0.0, |p| p.volume);
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place, act: Act::Rain { radius_m: brush, depth_m: depth } }]), [true]);
    books.assert_kept(&w, 1e-9);
    w.settle();
    let now = held(&w);
    assert!(now > 0.2 * fell, "the crater holds {now} m3 of the {fell} m3 that fell in it");
    pcore::step(&mut w);
    assert!(held(&w) > 0.8 * now, "the crater holds {} m3 a month after, {now} m3 at first", held(&w));
}

/// A coast of `w` and a surge 10 per cent of its highest ground high that comes ashore there from the open low ground.
fn coast_surge(w: &World) -> Edit {
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act: Act::Surge { radius_m: 0.3 * w.map.side, depth_m: 0.1 * high, source: Source::Open } }
}

/// A flood's course advanced in pieces is the course of one go, bit for bit (`World::begin_course`, `Course::advance`,
/// `World::end_course`): a surge run in seven pieces, a frame drawn after each, leaves the world `World::edit` leaves.
#[test]
fn a_course_in_pieces_is_the_course_of_one_go() {
    let w = small_world();
    let e = coast_surge(&w);
    let mut one = w.clone();
    assert_eq!(one.edit(&[e]), [true]);
    let mut v = w.clone();
    let mut c = v.begin_course(&e).expect("a course");
    let mut whole = c.clone();
    whole.advance(&v, f64::INFINITY);
    for p in 1..=7 {
        c.advance(&v, whole.time() * p as f64 / 7.0);
        assert!(c.frame(&v).time <= whole.time());
    }
    assert!(c.over() && c.time().to_bits() == whole.time().to_bits(), "the pieces end at {} s, one go at {} s", c.time(), whole.time());
    assert!(v.end_course(c));
    assert!(bincode::serialize(&v).expect("a world") == bincode::serialize(&one).expect("a world"), "the pieces leave another world");
}

/// A wave joined to a course under way (`World::join_course`) runs over the liquid the first still moves: two waves of
/// one course, the second come 20 s after the first, flood more of the land than the first alone, and stand no lower
/// at its deepest; a course in pieces with that join at that time is the course of one go, bit for bit; and the books
/// are kept.
#[test]
fn two_waves_of_one_course_flood_farther_and_in_pieces_as_in_one_go() {
    let w = small_world();
    let e = coast_surge(&w);
    let flooded = |w: &World| (w.aftermath.flood.iter().filter(|f| f.1[1] > 0.1).count(), w.aftermath.flood.iter().map(|f| f.1[1]).fold(0.0f32, f32::max));
    let mut one = w.clone();
    assert_eq!(one.edit(&[e]), [true]);
    let (mut two, books) = (w.clone(), Books::now(&w));
    let mut c = two.begin_course(&e).expect("a course");
    c.advance(&two, 20.0);
    let at = c.time();
    assert!(two.join_course(&mut c, &e), "the second wave did not join");
    assert!(two.end_course(c));
    books.assert_kept(&two, 1e-9);
    let ((n1, deep1), (n2, deep2)) = (flooded(&one), flooded(&two));
    assert!(n2 > n1 && deep2 >= deep1, "two waves flood {n2} samples {deep2} m deep at most, one {n1} samples {deep1} m deep");
    let mut v = w.clone();
    let mut c = v.begin_course(&e).expect("a course");
    for p in 1..=4 {
        c.advance(&v, 5.0 * p as f64);
    }
    assert!(c.time().to_bits() == at.to_bits() && v.join_course(&mut c, &e), "the pieces join at {} s, one go at {at} s", c.time());
    while !c.over() {
        c.advance(&v, c.time() + 97.0);
    }
    assert!(v.end_course(c));
    assert!(bincode::serialize(&v).expect("a world") == bincode::serialize(&two).expect("a world"), "the pieces leave another world");
}

/// A dug pond (`Act::Basin`) on high inland ground and a wave of a strike in it (`Source::Ring`) far higher than the
/// pond is deep: the wave stands no higher than the pond holds (`Config::edit_breaking` of its depth), and the liquid
/// it throws over the pond's shore runs down the land below and does not fill it to the pond's level.
#[test]
fn a_wave_in_a_high_pond_is_limited_by_its_depth_and_does_not_fill_the_low_land() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (place, r, deep) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.3 * w.map.side, 5.0);
    assert_eq!(w.edit(&[Edit { place, act: Act::Basin { radius_m: r, depth_m: deep } }]), [true]);
    w.settle();
    let wave = Edit { place, act: Act::Surge { radius_m: r, depth_m: 50.0, source: Source::Ring } };
    let run = ashore(&w, wave).expect("a pond to rise from");
    assert!(run.height <= w.cfg.edit_breaking * deep + 1e-9, "a wave {} m high in a pond {deep} m deep", run.height);
    let (s, levels) = (w.terrain_samples(), w.pond_levels());
    let floor = disc_samples(&w, place, r).into_iter().min_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).expect("the pond's floor");
    let pond = levels[s.pond[floor] as usize];
    let below: Vec<&(usize, f64, f64)> = run.levels.iter().filter(|l| l.2 > 0.0 && s.h[l.0] < pond - w.cfg.edit_runup * run.height).collect();
    assert!(!below.is_empty() && below.iter().all(|l| l.1 < pond), "the low land below the pond stood at its level, or it ran over none");
    drop(s);
    let books = Books::now(&w);
    assert_eq!(w.edit(&[wave]), [true]);
    books.assert_kept(&w, 1e-9);
}

/// Members of a kind of takers placed in a cell.
const MEMBERS: f64 = 1000.0;
/// The fuel a placed member holds, kg.
const STORE_KG: f64 = 0.1;

/// The members of all the takers of cell `i`.
fn members(w: &World, i: usize) -> f64 {
    let f = &w.life.cell_at(i).fauna;
    f.held().map(|x| f.members(x)).sum()
}

/// An impact (`Act::Impact`) breaks every taker standing on the land under its blanket, and no others: its cell's slot is
/// emptied, a cell far from it keeps its members, the dead are counted by cause (`BROKEN`) and told for the page
/// (`Settled::slain`), and the books are kept. A blast (`Act::Flatten`) breaks the share of the takers it fells the plants
/// of, and a plain clearing breaks none.
#[test]
fn an_impact_breaks_the_takers_under_its_blanket_and_a_blast_those_it_fells() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let far = worldgen::testkit::dry_lands(&w).into_iter().max_by(|&a, &b| {
        let d = |c: usize| { let [x0, y0, x1, y1] = w.map.bounds(c); ((x0 + x1) / 2.0 - place[0]).hypot((y0 + y1) / 2.0 - place[1]) };
        d(a).total_cmp(&d(b))
    }).expect("dry land");
    for c in [i, far] {
        worldgen::testkit::takers(&mut w, c, 1, (MEMBERS, STORE_KG));
    }
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place, act: Act::Impact { radius_m: 0.5 * w.map.side, depth_m: 40.0 }, }]), [true]);
    books.assert_kept(&w, 1e-9);
    assert!(members(&w, i) == 0.0 && !w.life.cell_at(i).fauna.any(), "{} members under the blanket", members(&w, i));
    assert_eq!(members(&w, far), MEMBERS);
    assert_eq!(w.counts.takers_died[pcore::life::BROKEN as usize], MEMBERS);
    let slain = w.settle().slain;
    books.assert_kept(&w, 1e-9);
    assert!(slain.len() == 1 && slain[0].cell == i as u32 && slain[0].members == MEMBERS && slain[0].ashore.is_none(), "told {slain:?}");
    worldgen::testkit::takers(&mut w, i, 1, (MEMBERS, STORE_KG));
    assert_eq!(w.edit(&[Edit { place, act: Act::Clear { share: 0.5, about: place } }]), [true]);
    assert_eq!(members(&w, i), MEMBERS, "a clearing breaks no taker");
    assert_eq!(w.edit(&[Edit { place, act: Act::Flatten { share: 0.5, from: [place[0], place[1] + 3.0] } }]), [true]);
    books.assert_within(&w, 1e-9, 1e-9);
    assert!((members(&w, i) - 0.5 * MEMBERS).abs() < 1e-9 && w.life.cell_at(i).fauna.any(), "{} members left of {MEMBERS}", members(&w, i));
}

/// The mol of each element the outside node holds (what edits took from it and gave to it, `check::Totals`).
fn outside_elements(w: &World) -> Vec<f64> {
    pcore::check::totals(w).boundary_elems
}

/// Earth moved (`Act::Move`) gives the heap what the cut took: the outside node holds the same elements after as before
/// (to the slide's rounding), the books close, and the cut cell lost ground the heap cell gained; raising ground
/// (`Act::Ground`) draws on the outside node by contrast.
#[test]
fn moved_earth_balances_and_raised_ground_does_not() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (from, to) = ([x0 + 0.3 * (x1 - x0), (y0 + y1) / 2.0], [x0 + 0.7 * (x1 - x0), (y0 + y1) / 2.0]);
    let (books, outside) = (Books::now(&w), outside_elements(&w));
    let r = 0.1 * w.map.side;
    let moved = Act::Move { radius_m: r, depth_m: 5.0, to, heap_radius_m: r };
    let mut earth = w.clone();
    assert_eq!(earth.edit(&[Edit { place: from, act: moved }]), [true]);
    books.assert_kept(&earth, 1e-9);
    let after = outside_elements(&earth);
    let scale = outside.iter().map(|v| v.abs()).fold(0.0, f64::max).max(1.0);
    let drawn = outside.iter().zip(&after).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
    assert!(shaped(&earth).abs() < 1e-6 * 5.0 * disc(0.1) * w.map.side * w.map.side, "the edits shaped {} m3", shaped(&earth));
    assert!(earth.relief.shaped.iter().any(|&m| m < -1.0) && earth.relief.shaped.iter().any(|&m| m > 0.0), "a cut and a heap");
    let ground = Act::Ground { radius_m: r, height_m: 5.0, stroke_m: 0.0, make: 0 };
    assert_eq!(w.edit(&[Edit { place: from, act: ground }]), [true]);
    let raised = outside.iter().zip(outside_elements(&w)).map(|(a, b)| (a - b).abs()).fold(0.0, f64::max);
    assert!(drawn < 1e-6 * raised && raised > 0.0, "moved earth drew {drawn} mol of {scale}, raised ground {raised}");
}

/// A meteor in standing liquid cuts its crater and heats nothing; on land it heats about its blast; the rain of
/// paints near one place is one deluge.
#[test]
fn a_meteor_heats_land_and_paints_of_rain_gather_by_place() {
    let w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let m = w.meteors(&[(place, 20.0)], 0.3 * w.map.side);
    assert_eq!(m.afloat, [false]);
    assert!(matches!(m.edits[..], [Edit { act: Act::Impact { .. }, .. }, Edit { act: Act::Heat { .. }, .. }]), "{:?}", m.edits);
    let b = Brush { centre: place, radius_m: 1000.0 };
    let near = Brush { centre: [place[0] + 1e-6, place[1]], radius_m: 1000.0 };
    let far = Brush { centre: [place[0] + 1.0, place[1]], radius_m: 1000.0 };
    let places = w.rain_places(&[(b, 1.0), (near, 3.0), (far, 2.0)]);
    assert_eq!(places.len(), 2);
    assert!((places[0].1 - 4.0).abs() < 1e-12 && places[1].1 == 2.0, "{places:?}");
}
