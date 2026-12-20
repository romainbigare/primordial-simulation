//! The load the liquid carries and the relief it lays.

use crate::support::LIQUID_STEP;
use pcore::chem::Phase;
use pcore::store::Class;
use pcore::World;
use worldgen::testkit::{flow_step, put, Books, LIQUID};

/// What the load settles lies on the samples it settles at (`space::relief::Relief`), and what reaches a body piles on
/// its entry sample: from no relief, a liquid step lays on the samples of no body, summed by their area, what it counts
/// as settled on land, and on the bodies' samples what it counts as carried into them (`Counters::load`), to 1e-9.
#[test]
fn the_relief_is_what_the_load_laid() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..3).for_each(|_| pcore::step(&mut w));
    w.relief = Default::default();
    let before = w.counts.load;
    flow_step(&mut w, LIQUID_STEP);
    let (s, lat) = (w.terrain_samples(), (w.cfg.lat_south, w.cfg.lat_north));
    let on = |body: bool| -> f64 {
        let at = |f: &pcore::space::Leaf| (s.pond[s.index(f)] != u32::MAX) == body;
        w.map
            .leaves()
            .iter()
            .flat_map(|l| l.split(pcore::space::terrain::SAMPLE_DEPTH.max(l.depth)))
            .filter(at)
            .map(|f| w.relief.at(s.index(&f)) * w.map.place_of(&f, lat.0, lat.1).0)
            .sum()
    };
    let (land, bodies) = (w.counts.load[3] - before[3], w.counts.load[1] + w.counts.load[2] - before[1] - before[2]);
    assert!(land > 0.0 && (on(false) - land).abs() <= 1e-9 * land, "{} m3 on the land's samples, {land} m3 settled on land", on(false));
    assert!(
        bodies > 0.0 && (on(true) - bodies).abs() <= 1e-9 * bodies,
        "{} m3 piled at the mouths, {bodies} m3 carried into the bodies",
        on(true)
    );
}

/// The pick-up takes from the samples' relief no more than it picks up: with a metre laid on every sample, a liquid step
/// leaves the relief over the map less by at most what was picked up (and more by what settled on land).
#[test]
fn the_pick_up_takes_no_more_relief_than_it_picks_up() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..3).for_each(|_| pcore::step(&mut w));
    let (s, lat) = (w.terrain_samples(), (w.cfg.lat_south, w.cfg.lat_north));
    let samples: Vec<(usize, f64)> = w
        .map
        .leaves()
        .iter()
        .filter(|l| l.depth <= pcore::space::terrain::SAMPLE_DEPTH)
        .flat_map(|l| l.split(pcore::space::terrain::SAMPLE_DEPTH))
        .map(|f| (s.index(&f), w.map.place_of(&f, lat.0, lat.1).0))
        .collect();
    let n = s.h.len();
    samples.iter().for_each(|&(k, _)| w.relief.lay(k, 1.0, n));
    let volume = |w: &World| samples.iter().map(|&(k, a)| w.relief.at(k) * a).sum::<f64>();
    let (before, counts) = (volume(&w), w.counts.load);
    flow_step(&mut w, LIQUID_STEP);
    let (picked, laid) = (w.counts.load[0] - counts[0], w.counts.load[3] - counts[3]);
    assert!(
        before - volume(&w) <= picked - laid + 1e-9 * before,
        "{} m3 of relief taken, {picked} m3 picked up",
        before - volume(&w) + laid
    );
}

/// After a build of the terrain's samples from what the load laid (`flow::build`), the samples of each cell (of a
/// sample or coarser) stand, by their mean by area, at the cell's ground (`World::ground_z`), to 1e-9 m; and the build,
/// which lays the load piled at the mouths out as lobes, keeps every element and the energy (1e-9) with no node under
/// none (`check::broken`).
#[test]
fn a_build_stands_the_samples_at_their_cells_ground_and_keeps_the_books() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..14).for_each(|_| pcore::step(&mut w));
    let books = Books::now(&w);
    pcore::flow::build::build(&mut w);
    books.assert_within(&w, 1e-9, 1e-9);
    let (s, lat) = (w.terrain_samples(), (w.cfg.lat_south, w.cfg.lat_north));
    for (i, l) in w.map.leaves().iter().enumerate().filter(|p| p.1.depth <= pcore::space::terrain::SAMPLE_DEPTH) {
        let (area, sum) = l
            .split(pcore::space::terrain::SAMPLE_DEPTH)
            .map(|f| (w.map.place_of(&f, lat.0, lat.1).0, s.h[s.index(&f)]))
            .fold((0.0, 0.0), |(a, x), (da, h)| (a + da, x + da * h));
        let (mean, ground) = (sum / area, w.ground_z(i));
        assert!((mean - ground).abs() < 1e-9, "cell {i}: its samples stand at {mean} m, its ground at {ground} m");
    }
}

/// A cell of the open low ground whose ground the load raises over the liquid's level keeps every element and its
/// energy through the liquid's step that finds it land (1e-9).
#[test]
fn a_cell_whose_ground_crosses_the_level_keeps_its_books() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..3).for_each(|_| pcore::step(&mut w));
    let n = w.mesh.cells().n();
    let i =
        (0..n).filter(|&i| w.ground_z(i) < 0.0).max_by(|&a, &b| w.ground_z(a).total_cmp(&w.ground_z(b))).expect("a cell under the level");
    let held = |k: usize| w.store.amounts(Class::Ground)[k * n + i];
    let k = (0..w.chem.ns())
        .filter(|&k| w.chem.subs[k].melt > w.chem.subs[LIQUID].boil)
        .max_by(|&a, &b| held(a).total_cmp(&held(b)).then(b.cmp(&a)))
        .expect("a solid of its ground");
    let lift = (1.0 - w.ground_z(i)) * w.mesh.cells().area()[i] / w.chem.molar_volume(k, Phase::Solid);
    put(&mut w, k, i, lift);
    assert!(w.ground_z(i) > 0.0, "the cell's ground stands over the level");
    let books = Books::now(&w);
    flow_step(&mut w, LIQUID_STEP);
    books.assert_within(&w, 1e-9, 1e-9);
    assert!(w.surface_z(i) > 0.0, "Flow finds the cell's surface over the level");
}

/// What a mouth's lobe lays in another cell moves there at the build (`flow::build`): with one pile at an entry sample,
/// each cell but the entry's gets the volume of loose ground the lobe laid on its samples, to 1e-9, and some moves.
#[test]
fn a_lobe_moves_its_load_into_the_cells_it_lays_on() {
    let mut w = worldgen::testkit::squares(1, 16, 16);
    (0..3).for_each(|_| pcore::step(&mut w));
    let (s, lat) = (w.terrain_samples(), (w.cfg.lat_south, w.cfg.lat_north));
    let n = s.h.len();
    w.relief = Default::default();
    // The shallowest entry of the liquid, with a pile of 3e5 m3 on it: it fills the entry and spreads.
    let depth = |k: usize| s.ponds[s.pond[k] as usize].level - s.h[k];
    let entry = (0..n)
        .filter(|&k| s.pond[k] != u32::MAX && s.main[k] != u32::MAX && s.pond[s.main[k] as usize] == u32::MAX)
        .min_by(|&a, &b| depth(a).total_cmp(&depth(b)))
        .expect("an entry");
    let map = w.map.clone();
    let area = |k: usize| map.place_of(&s.leaf(k), lat.0, lat.1).0;
    w.relief.lay(entry, 3e5 / area(entry), n);
    let cells = w.mesh.cells().n();
    let of = |k: usize| {
        map.leaves().iter().position(|l| {
            l.depth <= pcore::space::terrain::SAMPLE_DEPTH && l.split(pcore::space::terrain::SAMPLE_DEPTH).any(|f| s.index(&f) == k)
        })
    };
    let from = of(entry).expect("the entry's cell");
    let before: Vec<f64> = w.store.amounts(Class::Ground).to_vec();
    let short = w.counts.load[6];
    pcore::flow::build::build(&mut w);
    assert_eq!(w.counts.load[6], short, "the entry cell held what its lobe moves");
    // The substances that left the entry cell, and the volume of them each cell got.
    let ns = w.chem.ns();
    let moved: Vec<usize> = (0..ns).filter(|&k| w.store.amounts(Class::Ground)[k * cells + from] < before[k * cells + from]).collect();
    let got = |i: usize| {
        moved
            .iter()
            .map(|&k| (w.store.amounts(Class::Ground)[k * cells + i] - before[k * cells + i]) * w.chem.molar_volume(k, Phase::Solid))
            .sum::<f64>()
    };
    let mut laid = vec![0.0; cells];
    for k in (0..n).filter(|&k| w.relief.at(k) > 0.0) {
        laid[of(k).expect("a cell of a sample or coarser")] += w.relief.at(k) * area(k);
    }
    let into: Vec<usize> = (0..cells).filter(|&i| i != from && laid[i] > 0.0).collect();
    assert!(!into.is_empty(), "the lobe crossed into no other cell");
    for i in into {
        assert!((got(i) - laid[i]).abs() <= 1e-9 * laid[i], "cell {i} got {} m3 of the lobe's {} m3", got(i), laid[i]);
    }
}

/// A mouth builds land: on a small island, after two builds of the samples (twenty years), samples of the open low
/// ground the seed made lie as land under a lobe (laid on, over the liquid's level, in no pond), and a way runs over one.
#[test]
#[ignore = "slow: twenty years of a 32 x 32 world"]
fn a_mouth_builds_land_at_the_shore() {
    let mut w = worldgen::testkit::one_rise(1, 32, 32);
    (0..21 * w.cfg.months_per_year).for_each(|_| pcore::step(&mut w));
    let (seed, built) = (w.terrain.samples(w.terrain.seed, &w.map, (w.cfg.lat_south, w.cfg.lat_north)), w.terrain_samples());
    let open = |s: &pcore::space::samples::Samples, k: usize| s.pond[k] != u32::MAX && s.ponds[s.pond[k] as usize].pass == u32::MAX;
    let land: Vec<usize> = (0..seed.h.len()).filter(|&k| open(&seed, k) && !open(&built, k) && w.relief.at(k) > 0.0).collect();
    let crossed = land.iter().any(|&k| built.to[k] != u32::MAX && built.pond[k] == u32::MAX);
    assert!(
        !land.is_empty() && crossed,
        "{} samples of the open low ground turned land under a lobe; a way over one: {crossed}",
        land.len()
    );
}

/// A real runoff pass with active branches keeps the books, rejoins within a cell, and clears records at rebuild.
#[test]
fn forked_runoff_rejoins_and_rebuilds_without_losing_matter() {
    let mut w = worldgen::terrain::new_island(3, (24, 24), pcore::space::terrain::Shape::Dunes, pcore::Config::default());
    pcore::step(&mut w);
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        put(&mut w, LIQUID, i, 1.0e12);
    }
    let books = Books::now(&w);
    flow_step(&mut w, LIQUID_STEP);
    books.assert_within(&w, 1e-9, 1e-9);
    assert!(!w.forks.is_empty(), "the runoff must exercise real branches");
    assert_fork_paths(&w);
    let source = w.forks[0].from as usize;
    let samples = w.terrain_samples();
    let at = [
        (source % samples.across) as f64 * w.map.w as f64 / samples.across as f64,
        (source / samples.across) as f64 * w.map.h as f64 / samples.down as f64,
    ];
    let books = Books::now(&w);
    let edit = pcore::edit::Edit {
        place: at,
        act: pcore::edit::Act::Ground { radius_m: 0.2 * w.map.side, height_m: 2.0, stroke_m: 0.0, make: 0 },
    };
    assert_eq!(w.edit(&[edit]), [true]);
    pcore::flow::build::reshape(&mut w);
    books.assert_within(&w, 1e-9, 1e-9);
    assert!(w.forks.is_empty(), "a reshape clears links to the former terrain");
    for i in (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        put(&mut w, LIQUID, i, 1.0e12);
    }
    flow_step(&mut w, LIQUID_STEP);
    assert!(!w.forks.is_empty(), "the next pass again exercises real forks");
    let books = Books::now(&w);
    pcore::flow::build::build(&mut w);
    books.assert_within(&w, 1e-9, 1e-9);
    assert_fork_paths(&w);
}

/// Every retained connector and ordinary continuation stays downhill on its own cell's ground.
fn assert_fork_paths(w: &World) {
    let s = w.terrain_samples();
    for f in &w.forks {
        let from = f.from as usize;
        let via = f.via as usize;
        let join = f.join as usize;
        assert!(f.share > 0.0 && f.share <= 0.35 && f.mol_s > 0.0);
        let square = |k: usize| {
            [
                (k % s.across) as f64 * w.map.w as f64 / s.across as f64 + 0.5 * w.map.w as f64 / s.across as f64,
                (k / s.across) as f64 * w.map.h as f64 / s.down as f64 + 0.5 * w.map.h as f64 / s.down as f64,
            ]
        };
        let cell = w.cell_under(square(from));
        for first in [s.to[from] as usize, via] {
            assert!(
                first < s.h.len()
                    && s.height_now(&w.relief, from) + w.relief.since(from) > s.height_now(&w.relief, first) + w.relief.since(first)
            );
            let mut k = first;
            for _ in 0..6 {
                assert_eq!(s.pond[k], u32::MAX);
                let at = square(k);
                assert_eq!(w.cell_under(at), cell);
                if k == join {
                    break;
                }
                let j = s.to[k] as usize;
                assert!(j < s.h.len() && s.height_now(&w.relief, k) + w.relief.since(k) > s.height_now(&w.relief, j) + w.relief.since(j));
                k = j;
            }
            assert_eq!(k, join);
        }
    }
}
