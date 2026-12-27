//! Every act of the hand where the cells follow the ground: in the open low ground (where the ground raised first
//! stands for the acts after it), on the largest cell, across its border and on the middle of the land, on an island
//! with standard cells and on one with adaptive cells. The books hold through every edit and its settling, and the
//! world as it was before stays as it was, so it can be put back.

use pcore::edit::{Act, Edit, Source, PRINT, SCRAPE};
use pcore::job::Job;
use pcore::space::cells::Rule;
use pcore::space::terrain::Shape;
use pcore::World;
use worldgen::island::NewIsland;
use worldgen::testkit::{living, seeded, Books};

const SIDE: usize = 16;

/// The island of `living` with standard cells, or with adaptive ones.
fn world(rule: Rule) -> World {
    if rule == Rule::OpenLow {
        return living(SIDE, 12);
    }
    let mut job = NewIsland::new(1, (SIDE, SIDE), Shape::One, pcore::Config::default(), false, rule);
    job.run(&mut ());
    seeded(job.world(), 12)
}

/// Each act at the place `at`, squares, of a brush of radius `r` m.
fn acts(w: &World, at: [f64; 2], r: f64) -> Vec<(&'static str, Act)> {
    let beside = [at[0] + 1.0, at[1]];
    let (make, seed) = (w.draw_make(1), 7);
    let press = |kind, width_m| Act::Press { path: vec![at, beside], kind, width_m, depth_m: 2.0, seed, to: None };
    vec![
        ("raise", Act::Ground { radius_m: r, height_m: 1200.0, stroke_m: 0.0, make }),
        ("lower", Act::Ground { radius_m: r, height_m: -300.0, stroke_m: 0.0, make }),
        ("plant", Act::Plant { genes: worldgen::testkit::mild_kind(worldgen::life::LIGHT_ROW), root: 0, kg: 1.0 }),
        ("basin", Act::Basin { radius_m: r, depth_m: 50.0 }),
        ("meteor", Act::Impact { radius_m: r, depth_m: 200.0 }),
        ("rain", Act::Rain { radius_m: r, depth_m: 1.0 }),
        ("surge", Act::Surge { radius_m: r, depth_m: 30.0, source: Source::Ring }),
        ("print", press(PRINT, 200.0)),
        ("scrape", press(SCRAPE, 100.0)),
        ("earth moved", Act::Move { radius_m: r, depth_m: 100.0, to: beside, heap_radius_m: r }),
        ("heat", Act::Heat { radius_m: r, joules_m2: 1.0e8 }),
        ("strike", Act::Strike),
    ]
}

/// The middle of the largest cell of `w` and the middle of its east side, squares.
fn big(w: &World) -> [[f64; 2]; 2] {
    let area = w.mesh.cells().area();
    let i = (0..area.len()).fold(0, |best, i| if area[i] > area[best] { i } else { best });
    let [west, north, east, south] = w.map.bounds(i);
    let middle = (north + south) / 2.0;
    [[(west + east) / 2.0, middle], [east.min(w.map.w as f64 - 0.5), middle]]
}

fn saved(w: &World) -> Vec<u8> {
    bincode::serialize(w).expect("a world serialises")
}

fn every_act_on(rule: Rule) {
    let mut w = world(rule);
    let [inside, border] = big(&w);
    for (place, at) in [("low ground", [2.0, 2.0]), ("big cell", inside), ("its border", border), ("land", [8.0, 8.0])] {
        for (name, act) in acts(&w, at, 2500.0) {
            let (before, books) = (w.clone(), Books::now(&w));
            let was = saved(&before);
            w.edit(&[Edit { place: at, act }]);
            w.settle();
            assert_eq!(pcore::check::broken(&w), None, "{name} on the {place}");
            let (elements, energy) = books.drift(&w);
            assert!(elements < 1e-9 && energy < 1e-9, "{name} on the {place}: drift {elements:e}, {energy:e}");
            assert!(saved(&before) == was, "{name} on the {place} changed the world kept for its undo");
        }
    }
    pcore::step(&mut w);
}

#[test]
fn every_act_keeps_the_books_on_standard_cells() {
    every_act_on(Rule::OpenLow);
}

#[test]
fn every_act_keeps_the_books_on_adaptive_cells() {
    every_act_on(Rule::Alike);
}
