//! The cells follow the ground (laws.md 0, "Cells"): an island raised in the open low ground is cut into small cells
//! as the edits settle, and the cut keeps every element, the energy and the takers' members.

use pcore::edit::{Act, Edit};
use pcore::fauna::GROUPS;
use pcore::job::Job;
use pcore::recell::Follow;
use pcore::space::cells::Rule;
use pcore::World;
use worldgen::testkit::{living_on, takers, Books};

/// A place in the open low ground of the island below, squares from its north-west corner, and the brush.
const LOW: [f64; 2] = [2.0, 2.0];
const RADIUS_M: f64 = 3000.0;
const HEIGHT_M: f64 = 1500.0;

/// The island of one rise of 16 x 16 squares with cover a year old, and takers in its middle, on the finest ground or
/// on coarse.
fn world(coarse_ground: bool) -> World {
    let mut w = living_on(Rule::OpenLow, coarse_ground, 16, 12);
    let middle = w.mesh.tree().cell_at(w.map.point_at(8.0, 8.0));
    takers(&mut w, middle, 0, (40.0, 0.5));
    w
}

/// Ground raised about `LOW` till it stands out of the low ground, and settled.
fn raise(w: &mut World) {
    shape(w);
    w.settle();
}

/// Ground raised about `LOW` till it stands out of the low ground.
fn shape(w: &mut World) {
    for stroke in 1..=2 {
        let make = w.draw_make(stroke);
        let act = Act::Ground { radius_m: RADIUS_M, height_m: HEIGHT_M, stroke_m: (stroke - 1) as f64 * HEIGHT_M, make };
        assert!(w.edit(&[Edit { place: LOW, act }])[0]);
    }
}

/// The members of each group over all cells.
fn members(w: &World) -> [f64; GROUPS] {
    std::array::from_fn(|g| (0..w.mesh.cells().n()).map(|i| w.life.cell_at(i).fauna.groups[g].n).sum())
}

#[test]
fn a_cut_keeps_the_books_the_members_and_the_ground() {
    [false, true].into_iter().for_each(cut_keeps);
}

fn cut_keeps(coarse_ground: bool) {
    let mut w = world(coarse_ground);
    let (books, held, cells) = (Books::now(&w), members(&w), w.mesh.cells().n());
    raise(&mut w);
    assert!(w.mesh.cells().n() > cells, "{} cells, {cells} before", w.mesh.cells().n());
    // Asked again of the same ground, the rule cuts nothing.
    let mut job = Follow::new(&mut w);
    job.run(&mut w);
    assert!(!job.cut(), "a second cut of the same ground");
    books.assert_kept(&w, 1e-9);
    assert_eq!(members(&w), held);
    let s = w.terrain_samples();
    let ponds = w.pond_levels();
    for (i, &leaf) in w.map.leaves().iter().enumerate() {
        // Each cell's column stands at the mean of its own samples.
        let mean = s.over(leaf, |s, k| s.h[k]);
        assert!((w.ground_z(i) - mean).abs() < 1e-6, "cell {i}: {} m, its samples {mean} m", w.ground_z(i));
        // A cell with no land of its own holds no plants and no takers (seeds may lie under its liquid).
        if leaf.split(s.depth()).all(|f| !pcore::flow::dry_at(&s, &ponds, s.index(&f))) {
            let life = w.life.cell_at(i);
            let planted = life.cover.root.iter().any(|&r| r != pcore::life::NO_ROOT);
            assert!(!planted && !life.fauna.any(), "cell {i} lives under the liquid");
        }
    }
    (0..60).for_each(|_| pcore::step(&mut w));
    books.assert_kept(&w, 1e-9);
}

/// A build of the years that finds the ground risen cuts it too.
#[test]
fn a_build_cuts_what_rose() {
    for coarse_ground in [false, true] {
        let mut w = world(coarse_ground);
        shape(&mut w);
        let (books, cells) = (Books::now(&w), w.mesh.cells().n());
        pcore::flow::build::build(&mut w);
        assert!(w.mesh.cells().n() > cells, "{} cells, {cells} before", w.mesh.cells().n());
        books.assert_kept(&w, 1e-9);
    }
}

/// The world saved, run on a year after the cut, on `threads` threads.
fn run_on(threads: usize) -> Vec<u8> {
    pcore::par::on_threads(threads, || {
        let mut w = world(true);
        raise(&mut w);
        (0..12).for_each(|_| pcore::step(&mut w));
        bincode::serialize(&w).expect("a world serialises")
    })
}

#[test]
fn a_cut_is_the_same_on_one_thread_and_on_four() {
    assert!(run_on(1) == run_on(4), "4 threads changed the world");
}

/// The mass of what each cell's ground holds frozen of what melts below the surface's warmth, mol, over all cells.
fn ice(w: &World) -> f64 {
    let frozen = |i: usize| {
        let (t, plateau) = w.thaw(i);
        (0..w.chem.ns()).filter(|&k| !w.holds_up(k)).map(|k| w.g(k, i) * (1.0 - w.molten(k, i, t, plateau))).sum::<f64>()
    };
    (0..w.mesh.cells().n()).map(frozen).sum()
}

/// A coast cell with land and liquid, whose land and liquid have lived a month apart, is cut: every part is as warm as
/// the cell was, as molten where it stood at a melting point, and nothing freezes.
#[test]
fn a_cut_leaves_every_part_as_warm_as_the_whole() {
    let cuts = [(Rule::OpenLow, 1500.0), (Rule::OpenLow, RADIUS_M), (Rule::Alike, 1500.0), (Rule::Alike, RADIUS_M)];
    for ((rule, radius_m), coarse_ground) in cuts.into_iter().flat_map(|c| [(c, false), (c, true)]) {
        let mut w = living_on(rule, coarse_ground, 16, 9);
        let make = w.draw_make(1);
        let act = Act::Ground { radius_m, height_m: HEIGHT_M, stroke_m: 0.0, make };
        assert!(w.edit(&[Edit { place: LOW, act }])[0]);
        pcore::flow::build::reshape(&mut w);
        pcore::step(&mut w);
        let was = w.clone();
        let all: Vec<usize> = (0..was.mesh.cells().n()).collect();
        let shares = pcore::flow::land_shares(&was, &all).expect("a state of the ground");
        let mut job = Follow::new(&mut w);
        job.run(&mut w);
        assert!(job.cut(), "{rule:?} {coarse_ground} {radius_m} m: nothing was cut");
        let mut coast = 0;
        for (c, l) in w.map.leaves().iter().enumerate() {
            let i = was.mesh.tree().cell_at([l.x + l.side() / 2, l.y + l.side() / 2]);
            if was.map.leaves()[i] == *l {
                continue;
            }
            coast += usize::from(shares[i] > 0.0 && shares[i] < 1.0);
            let ((t, on), (t0, on0)) = (w.thaw(c), was.thaw(i));
            assert!((t - t0).abs() < 1e-6, "{rule:?} {radius_m} m: cell {c} at {t} K, its old cell at {t0} K");
            let (share, share0) = (on.map_or(0.0, |x| x.1), on0.map_or(0.0, |x| x.1));
            assert!(on.map(|x| x.0) == on0.map(|x| x.0) && (share - share0).abs() < 1e-6, "cell {c}: {on:?} from {on0:?}");
        }
        assert!(coast > 0, "{rule:?} {radius_m} m: no coast cell was cut");
        let (now, before) = (ice(&w), ice(&was));
        assert!(now <= before * (1.0 + 1e-9) + 1.0, "{rule:?} {radius_m} m: ice {before} mol before the cut, {now} after");
    }
}
