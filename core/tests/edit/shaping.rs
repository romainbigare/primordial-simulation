//! A brush that shapes the ground: what it raises and lowers, and what it plants.

use crate::support::{disc, disc_samples, ground_volumes, shape, shape_within, shaped};
use pcore::edit::{Act, Brush, Edit};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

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
        assert!(
            u.share > 0.0 && u.share <= 1.0 && (x0..x1).contains(&u.place[0]) && (y0..y1).contains(&u.place[1]),
            "{u:?} in {:?}",
            w.map.bounds(u.cell)
        );
    }
    assert!(under.windows(2).all(|p| p[0].cell < p[1].cell), "the cells in their order");
    let fine = w.under(&[Brush { centre, radius_m: 1.0 }]);
    let samples = (side / w.map.length(pcore::space::terrain::SAMPLE_DEPTH)).powi(2);
    assert_eq!(fine.len(), 1, "{fine:?}");
    assert!((fine[0].share * w.map.squares(fine[0].cell) * samples - 1.0).abs() < 1e-12, "one sample: {fine:?}");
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
    assert!(
        ((loose - loose0) / (top * v) - 1.0).abs() < 1e-9 && ((rock - rock0) / ((1.0 - top) * v) - 1.0).abs() < 1e-9,
        "loose {} and rock {} of {v} m3",
        loose - loose0,
        rock - rock0
    );
    let centre = (0..w.relief.shaped.size()).max_by(|&a, &b| w.relief.shaped[a].total_cmp(&w.relief.shaped[b])).unwrap();
    assert!(w.relief.shaped[centre] > 0.75 * height, "the brush's centre rose {} m", w.relief.shaped[centre]);
    let settled = w.settle();
    books.assert_kept(&w, 1e-9);
    assert!(
        settled.ground && w.relief.version == version + 1 && w.built_years() == years && !w.relief.due,
        "{settled:?}, version {}",
        w.relief.version
    );
    let after = w.terrain_samples();
    let far = (centre + after.h.len() / 2) % after.h.len();
    let rose = w.relief.shaped[centre];
    assert!(
        rose > 0.0 && ((after.h[centre] - before.h[centre]) / rose - 1.0).abs() < 1e-6,
        "the centre rose {} m for {rose}",
        after.h[centre] - before.h[centre]
    );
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
    let slope = |k: usize| {
        ((after.h[k + 1] - after.h[k - 1]) / (2.0 * after.rows[k / after.across] / dy))
            .hypot((after.h[k + after.across] - after.h[k - after.across]) / (2.0 * dy))
    };
    let kept = |steep: &dyn Fn(f64) -> bool| {
        let shares: Vec<f64> =
            ks.iter().filter(|&&k| before.loose[k] > 0.0 && steep(slope(k))).map(|&k| after.loose[k] / before.loose[k]).collect();
        (shares.iter().sum::<f64>() / shares.len() as f64, shares.len())
    };
    let ((flanks, n_flanks), (gentle, n_gentle)) = (kept(&|s| s > 0.75 * pcore::space::REST), kept(&|s| s < 0.25 * pcore::space::REST));
    assert!(
        n_flanks > ks.len() / 16 && n_gentle > 0 && flanks < 0.5 * gentle,
        "{n_flanks} flanks keep {flanks}, {n_gentle} gentle samples {gentle}"
    );
    assert!(ks.iter().all(|&k| after.settled[k] <= after.loose[k]), "more settled than lies loose");
    let top = *ks.iter().max_by(|&&a, &&b| w.relief.shaped[a].total_cmp(&w.relief.shaped[b])).unwrap();
    assert!(
        after.loose[top] > 0.0 && after.loose[top] <= before.loose[top],
        "the top keeps {} of {} m",
        after.loose[top],
        before.loose[top]
    );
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
    let near = |k: usize| {
        (((k % s.across) as f64 + 0.5) / per - centre[0]).hypot(((k / s.across) as f64 + 0.5) / per - centre[1]) * w.map.side < 3.0 * r
    };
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
    assert!(
        (0..s.h.len()).all(|k| raised.get(k).copied().unwrap_or(0.0) != 0.0 || w.relief.shaped_at(k) == 0.0),
        "the ground no edit shaped stays"
    );
    let low = w.relief.shaped.iter().cloned().fold(0.0, f64::min);
    assert!(low > -1e-9, "no sample stands under where it stood, to within the rounding: {low}");
    // The samples the brush raised alike: the same distances east and south of its centre, either way and either axis.
    let mut alike: std::collections::BTreeMap<(i64, i64), Vec<f64>> = Default::default();
    for k in (0..s.h.len()).filter(|&k| raised[k] > 0.2 * height_m) {
        let [u, v] = [(k % s.across) as f64 + 0.5 - centre[0] * per, (k / s.across) as f64 + 0.5 - centre[1] * per]
            .map(|d| (2.0 * d.abs()).round() as i64);
        alike.entry((u.min(v), u.max(v))).or_default().push(w.relief.shaped_at(k));
    }
    let apart = alike
        .values()
        .filter(|h| {
            h.len() > 1 && h.iter().cloned().fold(f64::MIN, f64::max) - h.iter().cloned().fold(f64::MAX, f64::min) > height_m / 20.0
        })
        .count();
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
    assert!(
        v > 0.0 && v < loose0 && rock == rock0 && ((loose0 - loose) / v - 1.0).abs() < 1e-9,
        "took {} loose of {v} m3, rock {rock0} -> {rock}",
        loose0 - loose
    );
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
    assert_eq!(
        w.edit(&[Edit { place, act: Act::Clear { share: 0.5, about: place } }, Edit { place, act: worldgen::schedule::grown(LIGHT_ROW) }]),
        [true, true]
    );
    books.assert_kept(&w, 1e-9);
    let c = w.life.cover(to);
    let x = c.held().find(|&x| c.root[x] == LIGHT_ROW as u32).expect("a slot of the kind");
    let area = cover::ground(&w, to) * c.patch_share(x) * c.stands[x] as f64;
    let per: f64 = source.groups.iter().map(|g| g.kg).sum();
    assert!((c.built(&mm, x) / area / per - 1.0).abs() < 1e-9, "{} kg/m2 for {per}", c.built(&mm, x) / area);
    let rho = w.chem.subs[Parts::of(&w.chem).unwrap().sub[cover::WALL]].density[0];
    let sizes = c.sizes(&w.cfg.phys, &mm, x);
    for (k, g) in source.groups.iter().enumerate() {
        assert!((sizes.mass[k] / (g.kg / g.n) - 1.0).abs() < 1e-9, "group {k}: {sizes:?} for {g:?}");
        assert!((sizes.mass[k] * sizes.walls[k] - g.stem / g.n).abs() < 1e-9);
        assert!(sizes.height(&w.cfg.phys, rho, k).is_finite());
    }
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
    let dry = |i: usize| {
        w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).all(|f| s0.pond[s0.index(&f)] == pcore::space::network::NONE)
    };
    let i = (0..w.mesh.cells().n())
        .find(|&i| w.is_land(i) && dry(i) && w.mesh.cells().around(i).1.iter().all(|&j| dry(j as usize)))
        .expect("dry ground");
    drop(s0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let books = Books::now(&w);
    let (place, r) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.4 * w.map.side);
    assert_eq!(w.edit(&[Edit { place, act: Act::Basin { radius_m: r, depth_m: DEPTH } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let s = w.terrain_samples();
    let k =
        (0..w.relief.shaped.size()).filter(|&k| w.relief.shaped[k] != 0.0).min_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).expect("the floor");
    let pond = s.pond[k];
    assert!(pond != pcore::space::network::NONE, "the floor is no pond");
    let under = disc_samples(&w, place, r);
    assert!(under.iter().all(|&j| w.relief.shaped[j] <= 0.0), "ground under the brush raised");
    let middle = disc_samples(&w, place, 0.5 * r);
    assert!(
        middle.iter().all(|&j| s.pond[j] == pond),
        "the liquid covers {} of the brush's middle's {} samples",
        middle.iter().filter(|&&j| s.pond[j] == pond).count(),
        middle.len()
    );
    let depth = |w: &World| w.pond_levels()[pond as usize] - s.h[k];
    let (now, full) = (depth(&w), s.ponds[pond as usize].level - s.h[k]);
    assert!(
        full >= DEPTH - 1e-6 && now >= (1.0 - FULL_SHARE) * DEPTH && now <= full + 1e-6,
        "the liquid stands {now} m deep, {full} m to its pass"
    );
    pcore::step(&mut w);
    let later = depth(&w);
    assert!((later - now).abs() < 0.2 * full, "after a month it stands {later} m deep, from {now}");
    books.assert_kept(&w, 1e-9);
}
