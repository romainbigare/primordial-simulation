//! The tape: snapshots (at each month's start through the slow cycles, refused without their header, carrying the
//! schedule), the viewer file, the yearly series and the months, and resuming into the same folder.

use flate2::read::GzDecoder;
use pcore::{step, World};
use std::io::Read;
use std::sync::OnceLock;
use tape::fingerprint;

mod common;

/// The side of the tests' worlds, cells.
const SIDE: usize = 16;

/// The world of the tape tests: seed 1, `SIDE` x `SIDE` cells.
fn world() -> World {
    worldgen::testkit::one_rise(1, SIDE, SIDE)
}

/// `months` months of `w`.
fn run(w: &mut World, months: u32) {
    for _ in 0..months {
        step(w);
    }
}

/// `w` with two kinds of cover, none of it fixing: the small fast ones and the light-eaters (rows 0 and 1).
fn fed(w: &mut World) {
    let how = worldgen::life::Seeding { fixers: 0.0, ..Default::default() };
    worldgen::life::seed_with(w, 0, &how);
    worldgen::life::seed_with(w, 1, &how);
}

/// The world with two kinds of cover (rows 0 and 1).
fn two_kinds() -> World {
    let mut w = world();
    worldgen::life::seed(&mut w, 0);
    worldgen::life::seed(&mut w, 1);
    w
}

/// Seed the third kind of cover (row 2), late in a run, and the label of its columns (`root_<k>_*`).
fn late(w: &mut World) -> String {
    worldgen::life::seed(w, 2);
    String::from("root_2_")
}

/// Save the world and the shell's state `plan` to `path`.
fn save_snapshot<P: serde::Serialize>(w: &World, plan: &P, path: std::path::PathBuf) -> std::io::Result<()> {
    let mut bytes = vec![];
    tape::snapshot_bytes(w, plan, &mut bytes)?;
    tape::write_snapshot(&bytes, path)
}

/// A folder of this test process for `name`.
fn tmp(name: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("ew_{name}_{}", std::process::id()));
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// A file without the snapshot header (here: a bare bincode body) is refused with a clear error.
#[test]
fn a_file_without_the_snapshot_header_is_refused() {
    use flate2::{write::GzEncoder, Compression};
    use std::io::Write;
    let path = tmp("snap_bare").join("s.bin.gz");
    let mut z = GzEncoder::new(std::fs::File::create(&path).unwrap(), Compression::fast());
    z.write_all(&bincode::serialize(&world()).unwrap()).unwrap();
    z.finish().unwrap();
    let e = tape::load_snapshot::<()>(&path).expect_err("refused");
    assert!(e.to_string().contains("not a snapshot"), "{e}");
}

/// Months saved at, from the start: past a creep (once a year), four refreshes (once in three months) and a build of the
/// terrain's samples (once a year here) of Flow.
const SAVED: usize = 14;
/// Months each resumed run goes on for: through a creep, the refreshes and a build.
const RESUMED: usize = 12;

/// Save and load at each month's start through the slow cycles of Flow (refresh, creep, the samples built from what
/// the load laid, `flow::build`, each year here) with life about: the loaded world is the saved one, and each resumed
/// run gives the same history as the unbroken one, month by month.
#[test]
fn snapshot_round_trip_at_every_month() {
    let mut w = two_kinds();
    w.cfg.build_years = 1;
    let (mut saved, mut whole) = (vec![], vec![]);
    for m in 0..SAVED + RESUMED {
        if m < SAVED {
            let mut bytes = vec![];
            tape::snapshot_bytes(&w, &(), &mut bytes).unwrap();
            saved.push((fingerprint(&w), bytes));
        }
        step(&mut w);
        whole.push(fingerprint(&w));
    }
    for (m, (at, bytes)) in saved.iter().enumerate() {
        let (mut b, ()) = tape::read_snapshot(&bytes[..]).unwrap();
        assert_eq!(fingerprint(&b), *at, "the world loaded at month {m}");
        for (k, unbroken) in whole[m..m + RESUMED].iter().enumerate() {
            step(&mut b);
            assert_eq!(fingerprint(&b), *unbroken, "saved at month {m}, resumed for {} months", k + 1);
        }
    }
}

/// A copy of a world with cover and takers steps as the world itself does (`World::clone`: what it shares and what its
/// laws find again): the same fingerprint a month on.
#[test]
fn a_copy_of_the_world_steps_as_the_world() {
    let mut w = two_kinds();
    run(&mut w, 2);
    let i = worldgen::testkit::dry_land(&w);
    worldgen::testkit::takers(&mut w, i, 0, (10.0, 0.1));
    run(&mut w, 1);
    let mut copy = w.clone();
    step(&mut w);
    step(&mut copy);
    assert_eq!(fingerprint(&copy), fingerprint(&w));
}

/// The job `job` run one stage at a time on `on`, as the live page's worker runs it (`pcore::job::Job`): each stage
/// counts one, the stages it knows of never fall under those done, and they are those done at its end.
fn stepped<J: pcore::job::Job + ?Sized>(job: &mut J, on: &mut J::On) {
    while let Some(stage) = job.stage() {
        let at = job.at();
        job.step(on);
        assert!(job.at() == at + 1 && job.at() <= job.of(), "stage {stage} ran as {} of {}", job.at(), job.of());
    }
    assert_eq!(job.at(), job.of(), "a job done counts its stages done");
}

/// A month and a settling run one stage at a time, as the live page's worker runs them (`stepped`), leave the world as
/// `step` and `World::settle` do, to the last bit: the same fingerprint, the same answer.
#[test]
fn a_job_run_in_stages_is_the_job_run_whole() {
    use pcore::edit::{Act, Edit, Settle};
    use pcore::schedule::Month;
    // A year's start: the creep, the refresh and a build of the samples (every year here) are due too.
    let mut w = two_kinds();
    w.cfg.build_years = 1;
    let months = w.cfg.months_per_year;
    run(&mut w, months - 1);
    let i = worldgen::testkit::dry_land(&w);
    worldgen::testkit::takers(&mut w, i, 0, (10.0, 0.1));
    run(&mut w, 1);
    let mut staged = w.clone();
    step(&mut w);
    assert!(pcore::flow::build::due(&staged));
    stepped(&mut Month::new(&mut staged), &mut staged);
    assert_eq!(fingerprint(&staged), fingerprint(&w), "a month in stages");
    // Ground raised and a strike: every stage of a settling runs.
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let act = Act::Ground { radius_m: 0.4 * w.map.side, height_m: 20.0, stroke_m: 0.0, make: 0 };
    let edits = [Edit { place, act }, Edit { place, act: Act::Strike }];
    assert_eq!(w.edit(&edits), staged.edit(&edits));
    let whole = w.settle();
    let mut job = Settle::new(&mut staged);
    stepped(&mut job, &mut staged);
    assert!(whole.ground);
    assert_eq!(job.answer(), Some(whole), "the answer of a settling in stages");
    assert_eq!(fingerprint(&staged), fingerprint(&w), "a settling in stages");
}

/// A snapshot of an island of adaptive cells holds its cells and the choice read from them, and the loaded world goes on
/// as the saved one does.
#[test]
fn adaptive_cells_survive_a_snapshot() {
    use pcore::space::cells::Rule;
    use pcore::{job::Job, space::terrain::Shape, Config};
    use worldgen::island::NewIsland;
    let mut job = NewIsland::new(1, worldgen::terrain::island(SIDE, SIDE), Shape::One, Config::default(), false, Rule::Alike);
    job.run(&mut ());
    let mut w = job.world();
    let bytes = tape::snapshot_gz(&w, &()).unwrap();
    let (mut loaded, ()) = tape::open_snapshot(&bytes[..]).unwrap();
    assert_eq!(loaded.map.leaves(), w.map.leaves());
    assert_eq!(loaded.cell_rule, Rule::Alike);
    step(&mut w);
    step(&mut loaded);
    assert_eq!(fingerprint(&loaded), fingerprint(&w));
}

/// An island of coarse ground is the island of the finest samples read at twice their spacing: its land has the same
/// area within a fiftieth, and each of its lakes over 0.5 km² lies where the finest samples hold one. Its map keeps the
/// spacing through `Square::balanced`, `Square::samples` and a snapshot, and the loaded world goes on as the saved one.
#[test]
fn coarse_ground_is_the_same_island_and_keeps_its_spacing() {
    use pcore::job::Job;
    use pcore::space::{network::NONE, samples::Samples, terrain::Shape};
    use worldgen::{island::NewIsland, terrain::island_squares};
    let (size, cfg) = (2 * SIDE, pcore::Config::default());
    let squares = island_squares(size, size, true);
    let mut job = NewIsland::new(1, squares.clone(), Shape::Drawn, cfg.clone(), false, pcore::space::cells::Rule::OpenLow);
    job.run(&mut ());
    let mut w = job.world();
    let lat = (cfg.lat_south, cfg.lat_north);
    let fine = w.terrain.samples(1, &island_squares(size, size, false), lat);
    let coarse = w.terrain.samples(1, &squares, lat);
    let per = fine.across / coarse.across;
    assert_eq!(per, 2);
    let land = |s: &Samples| (0..s.h.len()).filter(|&k| s.h[k] > 0.0).map(|k| s.area(k)).sum::<f64>();
    assert!((land(&coarse) / land(&fine) - 1.0).abs() < 0.02, "land {} against {} m²", land(&coarse), land(&fine));
    // Each lake of `s` over 0.5 km²: its samples, as the coarse samples they lie in.
    let lakes = |s: &Samples, per: usize| -> Vec<Vec<usize>> {
        let mut of = vec![Vec::new(); s.ponds.len()];
        let mut area = vec![0.0; s.ponds.len()];
        for k in (0..s.h.len()).filter(|&k| s.pond[k] != NONE) {
            let p = s.pond[k] as usize;
            if s.ponds[p].pass != NONE && s.h[k] < s.ponds[p].level {
                of[p].push(k / s.across / per * (s.across / per) + k % s.across / per);
                area[p] += s.area(k);
            }
        }
        of.into_iter().zip(area).filter(|l| l.1 >= 0.5e6).map(|l| l.0).collect()
    };
    let wet = |s: &Samples, per: usize| -> std::collections::HashSet<usize> {
        let deep = |k: usize| s.pond[k] != NONE && s.ponds[s.pond[k] as usize].pass != NONE;
        (0..s.h.len()).filter(|&k| deep(k)).map(|k| k / s.across / per * (s.across / per) + k % s.across / per).collect()
    };
    let (in_fine, in_coarse) = (wet(&fine, per), wet(&coarse, 1));
    assert!(!lakes(&fine, per).is_empty(), "the island has a lake");
    for lake in lakes(&coarse, 1) {
        assert!(lake.iter().any(|k| in_fine.contains(k)), "a lake of the coarse ground alone");
    }
    for lake in lakes(&fine, per) {
        assert!(lake.iter().any(|k| in_coarse.contains(k)), "a lake the coarse ground lost");
    }
    let depth = squares.sample_depth();
    assert!(w.map.sample_depth() == depth && w.map.clone().balanced().sample_depth() == depth && w.map.samples().sample_depth() == depth);
    let bytes = tape::snapshot_gz(&w, &()).unwrap();
    let (mut loaded, ()) = tape::open_snapshot(&bytes[..]).unwrap();
    assert_eq!(loaded.map.sample_depth(), depth);
    step(&mut w);
    step(&mut loaded);
    assert_eq!(fingerprint(&loaded), fingerprint(&w));
}

/// A new island made one stage at a time (`worldgen::island::NewIsland`), its terrain's samples found in their stages,
/// is the island made whole, to the last bit; and the samples of a version of the relief found by their job
/// (`BuiltSamples`, on a terrain that keeps none, so the seed's are found in it first) are those `Terrain::built` finds.
#[test]
fn the_terrains_jobs_in_stages_are_the_jobs_run_whole() {
    use pcore::space::cells::Rule;
    use pcore::space::samples::BuiltSamples;
    use pcore::space::terrain::{Shape, Terrain};
    let w = world();
    let mut job = worldgen::island::NewIsland::new(
        1,
        worldgen::terrain::island(SIDE, SIDE),
        Shape::One,
        pcore::Config::default(),
        false,
        Rule::OpenLow,
    );
    stepped(&mut job, &mut ());
    let mut staged = job.world();
    assert_eq!(fingerprint(&staged), fingerprint(&w), "a new island in stages");
    let lat = (w.cfg.lat_south, w.cfg.lat_north);
    let seed_samples = |w: &World| format!("{:?}", w.terrain.samples(w.terrain.seed, &w.map, lat));
    assert_eq!(seed_samples(&staged), seed_samples(&w), "the seed's samples in stages");
    // A version of the relief: ground raised and settled.
    run(&mut staged, 1);
    let i = worldgen::testkit::dry_land(&staged);
    let [x0, y0, x1, y1] = staged.map.bounds(i);
    let act = pcore::edit::Act::Ground { radius_m: 0.4 * staged.map.side, height_m: 20.0, stroke_m: 0.0, make: 0 };
    staged.edit(&[pcore::edit::Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }]);
    staged.settle();
    assert!(staged.relief.version > 0 && !staged.relief.offset.is_empty(), "the edit makes a version of the relief");
    let fresh = |t: &Terrain| {
        let mut new = Terrain::new(t.seed, t.level, t.makes.clone(), &staged.cfg.phys);
        (new.shape, new.channel) = (t.shape, t.channel);
        new
    };
    let (whole, mut built) = (fresh(&staged.terrain), fresh(&staged.terrain));
    let (r, years) = (&staged.relief, staged.built_years());
    let found = whole.built(whole.seed, &staged.map, lat, r, years);
    let seed = built.seed;
    let mut job = BuiltSamples::new(&mut built, seed, &staged.map, lat, r, years);
    stepped(&mut job, &mut built);
    let kept = built.built(built.seed, &staged.map, lat, r, years);
    assert_eq!(format!("{kept:?}"), format!("{found:?}"), "a version's samples in stages");
}

/// A lake and a flood's end run one stage at a time as the live page's worker runs them (`stepped`; the ground read anew
/// first where edits shaped it, `Anew`) leave the world as `World::edit` does, to the last bit.
#[test]
fn an_edit_that_reads_the_ground_in_stages_is_the_edit_made_whole() {
    use pcore::edit::{Act, Anew, CourseEnd, Edit, Fill};
    let mut w = world();
    run(&mut w, 1);
    let mut staged = w.clone();
    let i = worldgen::testkit::dry_land(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    // A lake on the seed's samples: the ground is read anew first.
    let lake = Edit { place, act: Act::Basin { radius_m: 0.3 * w.map.side, depth_m: 20.0 } };
    assert!(w.stale());
    let mut job = Fill::new(&mut staged, lake.clone());
    stepped(&mut job, &mut staged);
    assert_eq!(w.edit(&[lake]), [job.tell(&mut staged)]);
    assert_eq!(fingerprint(&staged), fingerprint(&w), "a lake in stages");
    // Ground raised, then a deluge on it: the ground read anew, the course begun, then its end.
    let ground = Edit { place, act: Act::Ground { radius_m: 0.4 * w.map.side, height_m: 20.0, stroke_m: 0.0, make: 0 } };
    assert_eq!(w.edit(std::slice::from_ref(&ground)), staged.edit(&[ground]));
    let rain = Edit { place, act: Act::Rain { radius_m: 0.3 * w.map.side, depth_m: 0.5 } };
    assert!(staged.stale());
    stepped(&mut Anew::new(&mut staged), &mut staged);
    let course = staged.begin_course(&rain).expect("a course");
    let mut job = CourseEnd::new(&mut staged, course);
    stepped(&mut job, &mut staged);
    assert_eq!(w.edit(&[rain]), [job.tell(&mut staged)]);
    assert_eq!(fingerprint(&staged), fingerprint(&w), "a deluge in stages");
}

/// The copy a shell keeps for an undo (`World::clone`, lean) put back after edits and found again (`flow::ensure`) is
/// the world it was: its snapshot is the copy's to the last bit before, and after, the books are kept and the ground
/// holds what it did to within the rounding of the new state of its ground nodes; and the month after steps as the
/// world's does, to the same books.
#[test]
fn an_undone_edit_leaves_the_world_as_it_was() {
    use pcore::edit::{Act, Edit};
    use pcore::store::Class;
    let mut w = two_kinds();
    run(&mut w, 2);
    let (was, kept, books) = (fingerprint(&w), w.clone(), worldgen::testkit::Books::now(&w));
    let ground = |w: &World| w.store.amounts(Class::Ground).to_vec();
    let moved = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(x, y)| (x - y).abs() / x.abs().max(y.abs()).max(1e-9)).fold(0.0, f64::max);
    let before = ground(&w);
    let [x0, y0, x1, y1] = w.map.bounds(worldgen::testkit::dry_land(&w));
    let act = Act::Ground { radius_m: 0.4 * w.map.side, height_m: 20.0, stroke_m: 0.0, make: 0 };
    assert!(w.edit(&[Edit { place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], act }])[0]);
    w.settle();
    assert!(moved(&ground(&w), &before) > 1e-6, "the edit moved no ground");
    let mut back = kept;
    assert_eq!(fingerprint(&back), was, "the copy is not the world it copies");
    pcore::flow::ensure(&mut back);
    books.assert_kept(&back, 1e-9);
    assert!(moved(&ground(&back), &before) < 1e-9, "the ground is not as it was");
    step(&mut back);
    books.assert_kept(&back, 1e-9);
}

/// A roster run resumed from a snapshot taken before some of its kinds are due places them as the unbroken run does:
/// the snapshot carries the schedule, and both runs end with the same world.
#[test]
fn a_resumed_run_places_the_kinds_still_due() {
    use worldgen::life::{Seeding, ROSTER};
    use worldgen::schedule::Schedule;
    let dir = tmp("resume_plan");
    // The roster from year 0, its second half due at year 1, after the snapshot.
    let mut plan = Schedule::new(Some(0), &ROSTER, Seeding::default());
    plan.kinds.iter_mut().enumerate().for_each(|(n, k)| k.1 = (2 * n >= ROSTER.len()) as u64);
    let late: Vec<usize> = plan.kinds.iter().filter(|k| k.1 > 0).map(|k| k.0).collect();
    let placed = |w: &World, k: usize| pcore::cover::sums(w).get(k).is_some_and(|s| s.slots > 0.0);
    let years = |w: &mut World, plan: &Schedule, n: u64| {
        for _ in 0..n {
            plan.place(w);
            run(w, w.cfg.months_per_year);
        }
    };
    let (mut a, mut whole) = (world(), world());
    years(&mut whole, &plan, 2);
    years(&mut a, &plan, 1);
    assert!(late.iter().all(|&k| !placed(&a, k)), "a later kind placed before the snapshot");
    save_snapshot(&a, &plan, dir.join("s.bin.gz")).unwrap();
    let (mut b, plan): (World, Schedule) = tape::load_snapshot(dir.join("s.bin.gz")).unwrap();
    // (Checked as they are placed: a kind placed in so small a world may die out within the year.)
    plan.place(&mut b);
    assert!(late.iter().all(|&k| placed(&b, k)), "the resumed run placed the later kinds");
    let months = b.cfg.months_per_year;
    run(&mut b, months);
    assert_eq!(fingerprint(&b), fingerprint(&whole));
}

/// The viewer file holds its header (the layers, the frames, the events) and a byte per cell, layer and frame.
#[test]
fn frames_file_round_trip() {
    let dir = tmp("frames");
    // (Flow's state of its ground first, as `ew run` builds a new world's: the frames draw the ground by it.)
    let mut w = world();
    pcore::flow::state(&mut w, true);
    let mut rec = tape::Recorder::new(&w, 1, 1);
    common::record(&mut rec, &mut w);
    run(&mut w, 1);
    common::record(&mut rec, &mut w);
    rec.finish(&dir).unwrap();

    let mut raw = vec![];
    GzDecoder::new(std::fs::File::open(dir.join("world.ewf.gz")).unwrap()).read_to_end(&mut raw).unwrap();
    assert_eq!(&raw[..4], b"EWF2");
    let n = u32::from_le_bytes(raw[4..8].try_into().unwrap()) as usize;
    let meta: serde_json::Value = serde_json::from_slice(&raw[8..8 + n]).unwrap();
    let (cells, layers, frames) = (SIDE * SIDE, meta["layers"].as_array().unwrap().len(), meta["frames"].as_array().unwrap().len());
    assert_eq!((meta["w"].as_u64(), frames, meta["globe"].as_bool()), (Some(SIDE as u64), 2, Some(false)));
    assert_eq!(raw.len() - 8 - n, cells * layers * frames);
    // Layer "z" of frame 0 is the first layer: check one square, which shows the cell that holds it.
    let z = &tape::LAYERS[0];
    assert_eq!(z.name, meta["layers"][0]["name"].as_str().unwrap());
    let mut w0 = world();
    pcore::flow::state(&mut w0, true);
    let first = tape::quantise(z, w0.scratch.surface(tape::pixels(&w0)[100]).expect("Flow's state")[0]);
    assert_eq!(raw[8 + n + 100], first);
    assert!(meta["events"].as_array().unwrap().iter().any(|e| e["text"].as_str().unwrap().contains("first appears")));
}

/// A window of the map is a raster of the cell that holds each pixel's centre (`tape::raster`): over the whole map at
/// one pixel a square it is the squares of the frames (`tape::pixels`).
#[test]
fn a_window_of_the_whole_map_shows_the_frames_squares() {
    let mut w = world();
    run(&mut w, 1);
    w.drain_events();
    let (across, down) = (w.map.w, w.map.h);
    assert_eq!(
        tape::raster(&w, [0.0, 0.0, across as f64, down as f64], across, down),
        tape::pixels(&w),
        "the whole map is the frames' squares"
    );
}

/// The viewer file says whether the world is a globe and the latitudes of its edges, and the world's means of a globe are
/// by area (its rows narrow toward the poles): `t_ground` is the area-weighted mean of the cells' ground temperature.
#[test]
fn a_globe_file_names_its_shape_and_its_means_are_by_area() {
    let dir = tmp("globe");
    let (rows, mut w) = (8, worldgen::terrain::new_globe(1, 8, [0; 4]));
    let mut rec = tape::Recorder::new(&w, 1, 0);
    common::record(&mut rec, &mut w);
    for _ in 0..w.cfg.months_per_year {
        step(&mut w);
        common::record(&mut rec, &mut w);
    }
    rec.finish(&dir).unwrap();
    let mut raw = vec![];
    GzDecoder::new(std::fs::File::open(dir.join("world.ewf.gz")).unwrap()).read_to_end(&mut raw).unwrap();
    let n = u32::from_le_bytes(raw[4..8].try_into().unwrap()) as usize;
    let meta: serde_json::Value = serde_json::from_slice(&raw[8..8 + n]).unwrap();
    assert_eq!((meta["globe"].as_bool(), meta["w"].as_u64(), meta["h"].as_u64()), (Some(true), Some(2 * rows), Some(rows)));
    assert_eq!((meta["lat_north"].as_f64(), meta["lat_south"].as_f64()), (Some(90.0), Some(-90.0)));
    let (t, area) = (tape::fields(&w).t, w.mesh.cells().area());
    let by_area = t.iter().zip(area).map(|(t, a)| t * a).sum::<f64>() / area.iter().sum::<f64>();
    assert!((rec.last("t_ground") - by_area).abs() < 1e-9, "{} against {by_area}", rec.last("t_ground"));
}

/// The recording the series tests read: `world` with the soil and the life of `fed`, recorded month by month for three
/// years, with the reaction that breaks the fixed mineral down (`MINERAL_BREAKS`) off, so that the mineral in all stays
/// what the soil gave; its folder, and the area of the land and of the low ground at each yearly row, m².
struct Recording {
    w: World,
    dir: std::path::PathBuf,
    areas: Vec<[f64; 2]>,
}

fn recording() -> &'static Recording {
    static RECORDING: OnceLock<Recording> = OnceLock::new();
    RECORDING.get_or_init(|| {
        let dir = tmp("series");
        let mut w = world();
        w.chem.reactions[worldgen::testkit::MINERAL_BREAKS].k = 0.0;
        worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
        // (No cover fixes: the mineral's whole is then kept.)
        fed(&mut w);
        let areas = |w: &World| {
            let area = w.mesh.cells().area();
            let land: f64 = (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).map(|i| area[i]).sum();
            [land, area.iter().sum::<f64>() - land]
        };
        let mpy = w.cfg.months_per_year;
        let mut rec = tape::Recorder::new(&w, 0, 0);
        common::record(&mut rec, &mut w);
        let mut at = vec![areas(&w)];
        for m in 1..=3 * mpy {
            run(&mut w, 1);
            common::record(&mut rec, &mut w);
            if m % mpy == 0 {
                at.push(areas(&w));
            }
        }
        rec.finish(&dir).unwrap();
        Recording { w, dir, areas: at }
    })
}

/// The series has a column for each heat-absorbing gas of the air.
#[test]
fn yearly_series_names_the_gases() {
    let Recording { w, dir, .. } = recording();
    let csv = std::fs::read_to_string(dir.join("series.csv")).unwrap();
    let head: Vec<&str> = csv.lines().next().unwrap().split(',').collect();
    let gases = (0..w.chem.ns()).filter(|&k| w.chem.absorbs_heat(k)).count();
    assert!(gases > 0 && head.contains(&"absorber"));
    assert_eq!(head.iter().filter(|h| h.starts_with("air_")).count(), gases);
}

/// The per-kind columns of the cover (`root_<k>_*`) are in the series, the cover of the kinds adds up to the cover of
/// the world, the land's summer is not colder than its winter, and the run's numbers are written beside the series.
#[test]
fn yearly_series_has_the_measures_per_starting_kind() {
    let Recording { w, dir, .. } = recording();
    let csv = std::fs::read_to_string(dir.join("series.csv")).unwrap();
    let mut lines = csv.lines();
    let head: Vec<&str> = lines.next().unwrap().split(',').collect();
    let rows: Vec<Vec<f64>> = lines.map(|l| l.split(',').map(|v| v.parse().unwrap()).collect()).collect();
    assert_eq!(rows.len(), 4);
    let col = |n: &str, r: &Vec<f64>| r[head.iter().position(|h| *h == n).unwrap_or_else(|| panic!("no column {n}"))];
    let kinds: Vec<usize> = (0..16).filter(|k| head.contains(&format!("root_{k}_slots").as_str())).collect();
    assert!(!kinds.is_empty());
    for k in &kinds {
        assert!(["slots", "cover_kg", "cover_area", "cover_light", "cover_frost"]
            .iter()
            .all(|c| head.contains(&format!("root_{k}_{c}").as_str())));
    }
    for r in &rows {
        let sprouts = col("seeds_sprouted", r);
        let losses = col("cover_died_crowded", r);
        assert!((sprouts - col("seeds_established", r) - col("seeds_failed", r)).abs() <= 1e-9 * sprouts);
        assert_eq!(losses, col("thinned_before_light_kg", r) + col("thinned_after_growth_kg", r));
        let plants = col("thinned_before_light_plants", r) + col("thinned_after_growth_plants", r);
        assert_eq!(plants > 0., losses > 0.);
    }
    let last = rows.last().unwrap();
    let sum: f64 = kinds.iter().map(|k| col(&format!("root_{k}_cover_kg"), last)).sum();
    assert!((sum - col("cover_kg", last)).abs() <= 1e-9 * sum, "the kinds' cover {sum}, the world's {}", col("cover_kg", last));
    assert!(col("t_land_summer", last) >= col("t_land_winter", last));
    let doc: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join("physics.json")).unwrap()).unwrap();
    assert_eq!(doc["physics"]["alike"].as_f64().map(|x| x as f32), Some(w.cfg.phys.alike));
    assert_eq!(doc["config"]["days_per_month"].as_u64(), Some(w.cfg.days_per_month as u64));
    assert!(doc["config"].get("phys").is_none());
}

/// What a tape folder holds: the viewer file's header and frame bytes, the series rows (as text) and the (year, month) of
/// each of its months.
fn read_tape(dir: &std::path::Path) -> (serde_json::Value, usize, Vec<String>, Vec<(u64, u64)>) {
    let mut raw = vec![];
    GzDecoder::new(std::fs::File::open(dir.join("world.ewf.gz")).unwrap()).read_to_end(&mut raw).unwrap();
    let n = u32::from_le_bytes(raw[4..8].try_into().unwrap()) as usize;
    let meta: serde_json::Value = serde_json::from_slice(&raw[8..8 + n]).unwrap();
    let series = std::fs::read_to_string(dir.join("series.csv")).unwrap().lines().map(String::from).collect();
    let months = meta["months"].as_array().unwrap().iter().map(|m| (m["year"].as_u64().unwrap(), m["month"].as_u64().unwrap())).collect();
    (meta, raw.len() - 8 - n, series, months)
}

/// A run with life written for 4 years and resumed from its year 1 snapshot into the same folder keeps the years 0..1
/// it had and replays 2 to 4 as the unbroken run wrote them: series rows, months, frames and events, with no gap and no
/// repeat (the snapshot carries what the recorder keeps across years: the substances seen). A kind seeded after the
/// snapshot has no columns until then, as in the unbroken run.
#[test]
fn resume_into_the_same_folder_continues_the_tape() {
    let dir = tmp("resume");
    let mut w = two_kinds();
    let (mpy, dpy) = (w.cfg.months_per_year as u64, w.days_per_year());
    let mut rec = tape::Recorder::new(&w, 1, 0);
    common::record(&mut rec, &mut w);
    // The third kind comes at the end of year 2, after the snapshot of year 1, in both runs.
    for m in 1..=4 * mpy {
        run(&mut w, 1);
        common::record(&mut rec, &mut w);
        if m == mpy {
            save_snapshot(&w, &rec.kept(), dir.join("snap.bin.gz")).unwrap();
        }
        if m == 2 * mpy {
            late(&mut w);
        }
    }
    rec.finish(&dir).unwrap();
    let whole = read_tape(&dir);

    let (mut w, kept) = tape::load_snapshot(dir.join("snap.bin.gz")).unwrap();
    let mut rec = tape::Recorder::new(&w, 1, 0);
    rec.resume(&w, kept, &dir).unwrap();
    common::record(&mut rec, &mut w);
    for m in mpy + 1..=4 * mpy {
        run(&mut w, 1);
        common::record(&mut rec, &mut w);
        if m == 2 * mpy {
            late(&mut w);
        }
    }
    rec.finish(&dir).unwrap();

    let (meta, bytes, series, months) = read_tape(&dir);
    let years: Vec<&str> = series[1..].iter().map(|r| r.split(',').next().unwrap()).collect();
    assert_eq!(years, ["0", "1", "2", "3", "4"]);
    for (row, (resumed, unbroken)) in series.iter().zip(&whole.2).enumerate() {
        let diff: Vec<&str> =
            series[0].split(',').zip(resumed.split(',').zip(unbroken.split(','))).filter(|(_, (a, b))| a != b).map(|(h, _)| h).collect();
        assert_eq!(resumed, unbroken, "series row {row}: {diff:?}");
    }
    assert_eq!(months, (0..=4 * mpy).map(|i| (i / mpy, i % mpy)).collect::<Vec<_>>());
    let days: Vec<u64> = meta["frames"].as_array().unwrap().iter().map(|f| f["day"].as_u64().unwrap()).collect();
    assert_eq!(days, (0..5).map(|y| y * dpy).collect::<Vec<_>>());
    assert_eq!(bytes, 5 * SIDE * SIDE * tape::LAYERS.len());
    assert_eq!((meta["events"].clone(), meta["series_units"].clone()), (whole.0["events"].clone(), whole.0["series_units"].clone()));
}

/// A tape that stops before the snapshot it is resumed from (a run that ended between the two writes) is refused, not
/// continued with a gap.
#[test]
fn a_tape_that_stops_before_the_snapshot_is_refused() {
    let dir = tmp("stale");
    let mut w = two_kinds();
    let mpy = w.cfg.months_per_year as u64;
    let mut rec = tape::Recorder::new(&w, 1, 0);
    common::record(&mut rec, &mut w);
    for m in 1..=2 * mpy {
        run(&mut w, 1);
        common::record(&mut rec, &mut w);
        if m == mpy {
            rec.finish(&dir).unwrap();
        }
    }
    save_snapshot(&w, &rec.kept(), dir.join("snap.bin.gz")).unwrap();
    let (w, kept) = tape::load_snapshot(dir.join("snap.bin.gz")).unwrap();
    let e = tape::Recorder::new(&w, 1, 0).resume(&w, kept, &dir).expect_err("refused");
    assert!(e.to_string().contains("no month at the snapshot"), "{e}");
}

/// A tape written at the end of each year (the CSV file then gets only its new rows) leaves the same CSV file as one
/// written once at the end, also when a kind that comes late gives it new columns.
#[test]
fn csv_files_grown_year_by_year_are_those_written_at_once() {
    let (by_year, at_once) = (tmp("csv_by_year"), tmp("csv_at_once"));
    let mut label = String::new();
    for (dir, each_year) in [(&by_year, true), (&at_once, false)] {
        let mut w = two_kinds();
        let mpy = w.cfg.months_per_year as u64;
        let (mut rec, mut written) = (tape::Recorder::new(&w, 0, 0), tape::Written::default());
        common::record(&mut rec, &mut w);
        for m in 1..=3 * mpy {
            run(&mut w, 1);
            common::record(&mut rec, &mut w);
            if each_year && m % mpy == 0 {
                rec.tape().write(dir, &mut written).unwrap();
            }
            if m == mpy {
                label = late(&mut w);
            }
        }
        if each_year {
            rec.tape().write(dir, &mut written).unwrap();
        } else {
            rec.finish(dir).unwrap();
        }
    }
    let (a, b) =
        (std::fs::read_to_string(by_year.join("series.csv")).unwrap(), std::fs::read_to_string(at_once.join("series.csv")).unwrap());
    assert!(a == b, "series.csv differs");
    assert!(a.lines().next().unwrap().contains(&label), "the late kind has columns");
}

/// The minerals: the series has each mineral (`min0_`, the mineral of the fixing reaction's gas, the one counted here; `min1_`, the dissolved mineral its rock weathers to) in the ground
/// per m² of land and of sea, and where it is in all (dead matter on land and sea, the cover, the bed's stores), which
/// with the ground's stays what the soil gave the world (no cover fixes, and the reaction that breaks it down is off).
#[test]
fn yearly_series_counts_the_minerals() {
    let Recording { w, dir, areas: at } = recording();
    let csv = std::fs::read_to_string(dir.join("series.csv")).unwrap();
    let mut lines = csv.lines();
    let head: Vec<&str> = lines.next().unwrap().split(',').collect();
    let rows: Vec<Vec<f64>> = lines.map(|l| l.split(',').map(|v| v.parse().unwrap()).collect()).collect();
    assert_eq!(rows.len(), 4);
    let col = |n: &str, r: &Vec<f64>| r[head.iter().position(|h| *h == n).unwrap_or_else(|| panic!("no column {n}"))];
    // The soil: 0.357 mol of the mineral (80 g) in a m2 of land is 28.6 g; of the cells whose mean ground lies under the
    // level only the land of those on the shore gets it, so less per m2 of them than the land's.
    let first = &rows[0];
    assert!(col("min0_land", first) > 0.015 && col("min0_land", first) <= 0.0286 + 1e-6, "{}", col("min0_land", first));
    assert!(col("min0_sea", first) > 0.0 && col("min0_sea", first) < col("min0_land", first), "{}", col("min0_sea", first));
    // (A column of each mineral of growth: the fixed one first, then the dissolved one its rock weathers to.)
    assert_eq!(head.iter().filter(|h| h.ends_with("_deep") && h.starts_with("min")).count(), w.chem.minerals().len());
    let mm = w.chem.subs[w.chem.minerals()[0].0].molar_mass;
    let all = |r: &Vec<f64>, a: [f64; 2]| {
        let ground = (col("min0_land", r) * a[0] + col("min0_sea", r) * a[1]) / mm / 1e9;
        ground + ["min0_dead_land", "min0_dead_sea", "min0_cover", "min0_deep"].iter().map(|c| col(c, r)).sum::<f64>()
    };
    for (r, &c) in rows.iter().zip(at) {
        assert!((all(r, c) / all(first, at[0]) - 1.0).abs() < 1e-6, "the mineral in all: {} against {}", all(r, c), all(first, at[0]));
    }
    let last = rows.last().unwrap();
    assert!(col("min0_land", last) > 0.0 && col("min0_dead_land", last) > 0.0 && col("min0_cover", last) > 0.0);
}

/// What a flood left (`World::aftermath`) is saved with the world: a world loaded while its sheet stands and its streams
/// run draws the same flood (`flow::flood_channels`) and keeps the same sheet, and a month on they are still the same.
#[test]
fn a_flood_saved_mid_way_is_drawn_again() {
    use pcore::edit::{Act, Edit, Source};
    let mut w = worldgen::testkit::small_world();
    let coast = (0..w.mesh.cells().n())
        .find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize)))
        .expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let surge = Edit {
        place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
        act: Act::Surge { radius_m: 0.3 * w.map.side, depth_m: 0.1 * high, source: Source::Open },
    };
    assert_eq!(w.edit(&[surge]), [true]);
    // (The channels' sizes are read from Flow's caches, which a loaded world finds again: they match to a few parts in 10^6.)
    let drawn = |w: &World| (pcore::flow::flood_channels(w), format!("{:?}", w.aftermath));
    type Drawn = (Vec<(u32, pcore::flow::Channel, pcore::flow::FloodFlow)>, String);
    let alike = |a: &Drawn, b: &Drawn| {
        a.1 == b.1
            && a.0.len() == b.0.len()
            && a.0
                .iter()
                .zip(&b.0)
                .all(|(x, y)| x.0 == y.0 && (x.1.width / y.1.width - 1.0).abs() < 1e-4 && (x.1.depth / y.1.depth - 1.0).abs() < 1e-4)
    };
    let was = drawn(&w);
    assert!(!was.0.is_empty() && !w.aftermath.flood.is_empty(), "the surge left a flood");
    let mut bytes = vec![];
    tape::snapshot_bytes(&w, &(), &mut bytes).unwrap();
    let (mut b, ()) = tape::read_snapshot(&bytes[..]).unwrap();
    let now = drawn(&b);
    assert_eq!(now.1, was.1, "the flood left, loaded");
    assert!(alike(&now, &was), "the flood loaded");
    step(&mut w);
    step(&mut b);
    assert!(alike(&drawn(&b), &drawn(&w)), "the flood a month on");
}
