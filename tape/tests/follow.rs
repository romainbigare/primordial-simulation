//! A world whose cells were cut to follow its ground saves and goes on as the world it was (`pcore::recell`).

use pcore::edit::{Act, Edit};
use pcore::job::Job;
use pcore::recell::Follow;
use pcore::World;
use tape::{load_snapshot, snapshot_bytes, write_snapshot};

/// The island of one rise of 16 x 16 squares after a month, ground raised in its open low ground and the cells cut.
fn cut() -> World {
    let mut w = worldgen::testkit::living(16, 12);
    let make = w.draw_make(1);
    let act = Act::Ground { radius_m: 3000.0, height_m: 1500.0, stroke_m: 0.0, make };
    assert!(w.edit(&[Edit { place: [2.0, 2.0], act }])[0]);
    w.settle();
    let cells = w.mesh.cells().n();
    Follow::new(&mut w).run(&mut w);
    assert!(w.mesh.cells().n() > cells);
    pcore::step(&mut w);
    w
}

#[test]
fn a_cut_world_saved_and_loaded_goes_on_the_same() {
    let mut w = cut();
    let path = std::env::temp_dir().join(format!("cut-{}.bin.gz", std::process::id()));
    let mut bytes = Vec::new();
    snapshot_bytes(&w, &(), &mut bytes).expect("a snapshot");
    write_snapshot(&bytes, &path).expect("a snapshot written");
    let (mut loaded, ()) = load_snapshot::<()>(&path).expect("a snapshot read");
    std::fs::remove_file(&path).expect("the snapshot removed");
    for _ in 0..3 {
        pcore::step(&mut w);
        pcore::step(&mut loaded);
    }
    let saved = |w: &World| {
        let mut b = Vec::new();
        snapshot_bytes(w, &(), &mut b).expect("a snapshot");
        b
    };
    assert!(saved(&w) == saved(&loaded), "the loaded world goes another way");
}
