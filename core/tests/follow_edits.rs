//! Every act of the hand where the cells follow the ground: in the open low ground (where the ground raised first
//! stands for the acts after it), on the largest cell, across its border and on the middle of the land, on an island
//! with standard cells and on one with adaptive cells, on the finest ground and on coarse. The books hold through every edit and its settling, and the
//! world as it was before stays as it was, so it can be put back.

use pcore::edit::{Act, Edit, Source, PRINT, SCRAPE};
use pcore::space::cells::Rule;
use pcore::World;
use worldgen::testkit::{living_on, takers, Books};

const SIDE: usize = 16;

/// Each act at the place `at`, squares, of a brush of radius `r` m, its ground raised by `rise` m: every act the page's
/// hand makes (the `wasm` crate) but the wave from the open liquid (`a_wave_after_a_cut_keeps_the_books`), with
/// `Strike` and `Move`, which the page does not make.
fn acts(w: &World, at: [f64; 2], r: f64, rise: f64) -> Vec<(&'static str, Act)> {
    let beside = [at[0] + 1.0, at[1]];
    let (make, seed) = (w.draw_make(1), 7);
    let row = worldgen::life::LIGHT_ROW;
    let (genes, root) = (worldgen::testkit::mild_kind(row), row as u32);
    let press = |kind, width_m, to| Act::Press { path: vec![at, beside], kind, width_m, depth_m: 2.0, seed, to };
    vec![
        ("raise", Act::Ground { radius_m: r, height_m: rise, stroke_m: 0.0, make }),
        ("lower", Act::Ground { radius_m: r, height_m: -300.0, stroke_m: 0.0, make }),
        ("clear", Act::Clear { share: 0.5, about: at }),
        ("grown", Act::Grown { genes, root, kg: 1.0 }),
        ("plant", Act::Plant { genes, root, kg: 1.0 }),
        ("flatten", Act::Flatten { share: 0.5, from: beside }),
        ("slay", Act::Slay { group: 0, members: 1.0, cause: pcore::life::CRUSHED, lies: None }),
        ("print", press(PRINT, 200.0, None)),
        ("scrape", press(SCRAPE, 100.0, Some(beside))),
        ("basin", Act::Basin { radius_m: r, depth_m: 50.0 }),
        ("meteor", Act::Impact { radius_m: r, depth_m: 200.0 }),
        ("flood", Act::Rain { radius_m: r, depth_m: 1.0 }),
        ("surge", Act::Surge { radius_m: r, depth_m: 30.0, source: Source::Ring }),
        ("earth moved", Act::Move { radius_m: r, depth_m: 100.0, to: beside, heap_radius_m: r }),
        ("strike", Act::Strike),
        ("heat", Act::Heat { radius_m: r, joules_m2: 1.0e8 }),
    ]
}

/// Of the largest cell of `w`, the middle of the square north-west of its middle, and the middle of a side of it that is
/// not the map's edge, squares.
fn big(w: &World) -> [[f64; 2]; 2] {
    let area = w.mesh.cells().area();
    let i = (0..area.len()).fold(0, |best, i| if area[i] > area[best] { i } else { best });
    let [west, north, east, south] = w.map.bounds(i);
    let middle = (north + south) / 2.0;
    [[(west + east) / 2.0 - 0.5, middle - 0.5], [if east < w.map.w as f64 { east } else { west }, middle]]
}

fn saved(w: &World) -> Vec<u8> {
    bincode::serialize(w).expect("a world serialises")
}

/// The act `act` made at `at` and settled, the books held and the world kept for its undo as it was. Whether it took.
fn made(w: &mut World, at: [f64; 2], act: Act, what: &str) -> bool {
    let (before, books) = (w.clone(), Books::now(w));
    let was = saved(&before);
    let took = w.edit(&[Edit { place: at, act }])[0];
    w.settle();
    assert_eq!(pcore::check::broken(w), None, "{what}");
    let (elements, energy) = books.drift(w);
    assert!(elements < 1e-9 && energy < 1e-9, "{what}: drift {elements:e}, {energy:e}");
    assert!(saved(&before) == was, "{what} changed the world kept for its undo");
    took
}

/// The rules of the cells and whether the ground is coarse: every island a new world can be.
const ISLANDS: [(Rule, bool); 4] = [(Rule::OpenLow, false), (Rule::Alike, false), (Rule::OpenLow, true), (Rule::Alike, true)];

fn every_act_on(rule: Rule, coarse_ground: bool) {
    let mut w = living_on(rule, coarse_ground, SIDE, 9);
    let [inside, border] = big(&w);
    // Each place, the height its ground is raised, m (the first stands out of the low ground), and the acts refused
    // there: no basin is dug in the raised ground, no strike lights ground that carries no flame, and no shore is at the
    // middle of the land for a wave of it.
    let places: [(&str, [f64; 2], f64, &[&str]); 4] = [
        ("low ground", [2.0, 2.0], 3000.0, &["basin", "strike"]),
        ("big cell", inside, 3000.0, &["basin", "strike"]),
        ("its border", border, 3000.0, &["strike"]),
        ("land", [8.0, 8.0], 1200.0, &["surge"]),
    ];
    for (place, at, rise, refused) in places {
        let mut not = Vec::new();
        for (name, act) in acts(&w, at, 2500.0, rise) {
            let c = w.cell_under(at);
            if pcore::contract::land(&w, c) > 0.0 && !w.life.cell_at(c).fauna.any() {
                takers(&mut w, c, 0, (40.0, 0.5));
            }
            let cells = w.mesh.cells().n();
            if !made(&mut w, at, act, &format!("{name} on the {place}")) {
                not.push(name);
            }
            let cuts = name == "raise" && (place == "low ground" || (place == "big cell" && rule == Rule::Alike));
            assert!(!cuts || w.mesh.cells().n() > cells, "{name} on the {place} cut no cell");
        }
        // (The coarse island of standard cells has its snow on the big cell that month, where heat then lights nothing.)
        let snowed = place == "big cell" && (rule, coarse_ground) == (Rule::OpenLow, true);
        let refused = [refused, if snowed { &["heat"][..] } else { &[] }].concat();
        assert_eq!(not, refused, "refused on the {place}");
    }
    pcore::step(&mut w);
}

#[test]
fn every_act_keeps_the_books_on_standard_cells() {
    every_act_on(Rule::OpenLow, false);
}

#[test]
fn every_act_keeps_the_books_on_adaptive_cells() {
    every_act_on(Rule::Alike, false);
}

#[test]
#[ignore = "a wide sweep: the same acts run on coarse ground with adaptive cells"]
fn every_act_keeps_the_books_on_coarse_ground() {
    every_act_on(Rule::OpenLow, true);
}

#[test]
fn every_act_keeps_the_books_on_coarse_ground_with_adaptive_cells() {
    every_act_on(Rule::Alike, true);
}

/// A wave from the open liquid (`Source::Open`) after ground was raised and cells cut.
#[test]
fn a_wave_after_a_cut_keeps_the_books() {
    for (rule, coarse_ground) in ISLANDS {
        let mut w = living_on(rule, coarse_ground, SIDE, 9);
        let cells = w.mesh.cells().n();
        let rise = Act::Ground { radius_m: 2500.0, height_m: 3000.0, stroke_m: 0.0, make: w.draw_make(1) };
        assert!(made(&mut w, [2.0, 2.0], rise, "raise"));
        assert!(w.mesh.cells().n() > cells);
        let wave = Act::Surge { radius_m: 2500.0, depth_m: 30.0, source: Source::Open };
        assert!(made(&mut w, [8.0, 8.0], wave, "wave"));
    }
}

/// Two waves from the open liquid over ground that edits raised and struck: the second finds in each cell of parts what
/// its node holds after the first (`flow::settle`).
#[test]
fn a_flood_over_a_flood_takes_no_more_than_the_ground_holds() {
    for coarse_ground in [false, true] {
        flood_over_flood(coarse_ground);
    }
}

fn flood_over_flood(coarse_ground: bool) {
    let mut w = living_on(Rule::Alike, coarse_ground, SIDE, 12);
    let [inside, border] = big(&w);
    let make = w.draw_make(1);
    let rise = Act::Ground { radius_m: 2500.0, height_m: 1200.0, stroke_m: 0.0, make };
    let wave = Act::Surge { radius_m: 2500.0, depth_m: 30.0, source: Source::Open };
    let strike = Act::Impact { radius_m: 2500.0, depth_m: 200.0 };
    for (at, act) in [([2.0, 2.0], rise.clone()), (inside, rise), (inside, strike), (inside, wave.clone()), (border, wave)] {
        assert!(made(&mut w, at, act, "a flood over a flood"));
    }
}

/// Ground raised under deep liquid at the map's edge: all the liquid of its cells stands for a moment over the few samples
/// left in its pond, a column far higher than the ground, and the settling takes it down again. What leaves a node takes
/// what the node loses of potential energy, so no node's heat pays more than it holds.
#[test]
fn liquid_raised_high_at_the_edge_takes_no_more_heat_than_the_ground_holds() {
    for (rule, coarse_ground) in ISLANDS {
        let mut w = living_on(rule, coarse_ground, SIDE, 9);
        let make = w.draw_make(1);
        let rise = Act::Ground { radius_m: 2500.0, height_m: 3000.0, stroke_m: 0.0, make };
        assert!(made(&mut w, [15.5, 8.0], rise, "a raise at the edge"));
    }
}

/// Ground the hand raises lifts the liquid on it as slowly as it rises, so it runs off with no fall, and the settling
/// makes no heat: the air over it is no warmer than before (`flow::settle`).
#[test]
fn liquid_that_runs_off_raised_ground_gives_no_heat() {
    for (rule, coarse_ground) in ISLANDS {
        let mut w = living_on(rule, coarse_ground, SIDE, 9);
        let air = |w: &World| (0..w.mesh.level(pcore::AIR).n()).map(|j| w.t_air(j)).collect::<Vec<_>>();
        let before = air(&w);
        let make = w.draw_make(1);
        let rise = Act::Ground { radius_m: 2500.0, height_m: 3000.0, stroke_m: 0.0, make };
        assert!(made(&mut w, [15.5, 8.0], rise, "a raise in deep liquid"));
        let warmed = air(&w).iter().zip(&before).map(|(now, was)| now - was).fold(0.0, f64::max);
        assert!(warmed < 0.02, "{rule:?} {coarse_ground}: the air warmed by {warmed} K");
    }
}
