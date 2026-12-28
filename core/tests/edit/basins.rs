//! Basins dug in the ground: what they hold, the ponds they reach and the hills that dam them.

use crate::support::{kept, shape};
use pcore::edit::{Act, Edit, Fill, Undug};
use pcore::job::Job;
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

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
    assert_eq!(w.edit(&[Edit { place, act: act.clone() }]), [true]);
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
        assert_eq!(v.edit(&[Edit { place: at, act: act.clone() }]), [true]);
        books.assert_kept(&v, 1e-9);
        let t = v.terrain_samples();
        let grown = t.pond[centre(&t, at)];
        assert!(grown != NONE, "{apart} radii apart: no pond at the second brush");
        let first = t.pond[members[0]];
        let kept = members.iter().all(|&k| t.pond[k] == first) && (v.pond_levels()[first as usize] - level).abs() < 1e-6;
        assert!(
            kept && (apart > 2.0 || first == grown),
            "{apart} radii apart: the first pond not whole at its level in the grown pond: {} from {level}",
            v.pond_levels()[first as usize]
        );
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
    let shores = |w: &World| {
        pcore::flow::shores(w, &cells)
            .expect("Flow's state")
            .into_iter()
            .flat_map(|(land, parts)| std::iter::once(land).chain(parts))
            .collect::<Vec<f64>>()
    };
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

/// Apply the first month's slow offsets before measuring the hill. Otherwise
/// the first stroke can also change the passes of faraway, nearly flat deltas.
fn settled_channels() -> World {
    let mut w = small_world();
    pcore::flow::build::reshape(&mut w);
    w
}

/// A hill raised across a channel dams it: the yearly flows run down the samples' new ways, and the new pond the hill
/// dams, empty, takes all that comes into it till it fills, passing nothing on from its pass (`flow::build::reroute`),
/// so the inflow lost by the old outlets equals what the new ponds hold back. A stream can end in the open low ground or
/// in an existing pond whose recorded outflow stays put. Exclude strokes that also move or remove an old pass.
#[test]
fn a_hill_that_dams_a_channel_holds_back_what_runs_into_its_pond() {
    use pcore::space::network::NONE;
    let w = settled_channels();
    let s = w.terrain_samples();
    let mut channels: Vec<usize> =
        (0..s.h.len()).filter(|&k| s.pond[k] == NONE && s.to[k] != NONE && s.h[k] > 0.0 && s.up[k] > 1e7).collect();
    channels.sort_by(|&a, &b| s.up[b].total_cmp(&s.up[a]));
    let passes: Vec<u32> = s.ponds.iter().map(|p| p.pass).collect();
    let old_inflow = |world: &World, ground: &pcore::space::samples::Samples| {
        (0..ground.ponds.len())
            .filter(|&p| ground.ponds[p].pass != NONE && passes.contains(&ground.ponds[p].pass))
            .map(|p| into_pond(world, ground, p as u32))
            .sum::<f64>()
    };
    let original = old_inflow(&w, &s);
    let before = to_low(&w, &s);
    let dammed = channels.iter().find_map(|&k| {
        let v = hill_at(&w, k, 0.3 * w.map.side);
        let t = v.terrain_samples();
        let new: Vec<usize> = (0..t.ponds.len()).filter(|&p| t.ponds[p].pass != NONE && !passes.contains(&t.ponds[p].pass)).collect();
        if new.is_empty() || passes.iter().any(|&pass| !t.ponds.iter().any(|pond| pond.pass == pass)) {
            return None;
        }
        let diverted = old_inflow(&v, &t) - original;
        let held = new.iter().map(|&p| into_pond(&v, &t, p as u32)).sum::<f64>();
        Some((to_low(&v, &t), diverted, held))
    });
    let (after, diverted, held) = dammed.expect("a hill that dams a channel");
    assert!(
        before > 0.0 && held > 0.0 && ((after + diverted + held - before) / before).abs() < TO_LOW_SHARE,
        "ran to the low ground {before} mol/s, now {after}, diverted {diverted} to old ponds, the new pond holds back {held}"
    );
}

/// A hill raised on a pond's pass moves its pass higher: its old pass no longer lets it over, and the pond, its liquid
/// now under its new pass, takes all that comes into it till it fills again (`flow::build::reroute`), so what runs
/// into the open low ground is what ran into it before less what comes into the pond, to the rounding of the flows, and
/// no flow is counted twice. Of the closed ponds, those that most comes into
/// first, the first whose pass a hill moves to a new sample out of it while it stays a pond.
#[test]
fn a_hill_on_a_pass_holds_back_what_runs_into_its_pond() {
    use pcore::space::network::NONE;
    let w = settled_channels();
    let s = w.terrain_samples();
    let before = to_low(&w, &s);
    // The closed ponds, by their keys and passes, those that most comes into first.
    let came = |p: usize| (0..s.h.len()).filter(|&k| s.pond[k] == p as u32).map(|k| w.discharge[k] as f64).sum::<f64>();
    let mut closed: Vec<(usize, u32, f64)> = s
        .ponds
        .iter()
        .enumerate()
        .filter(|p| p.1.pass != NONE)
        .filter_map(|(p, pond)| (0..s.h.len()).find(|&k| s.pond[k] == p as u32).map(|k| (k, pond.pass, came(p))))
        .collect();
    closed.sort_by(|a, b| b.2.total_cmp(&a.2));
    let passes: Vec<u32> = s.ponds.iter().map(|p| p.pass).collect();
    let moved = closed.iter().find_map(|&(key, pass, _)| {
        let v = hill_at(&w, pass as usize, PASS_HILL_SHARE * w.map.side);
        let t = v.terrain_samples();
        let p = t.pond[key];
        (p != NONE && t.ponds[p as usize].pass != NONE && !passes.contains(&t.ponds[p as usize].pass) && t.pond[pass as usize] == NONE)
            .then(|| (to_low(&v, &t), into_pond(&v, &t, p)))
    });
    let (after, held) = moved.expect("a hill that moves a pass");
    assert!(
        before > 0.0 && held > 0.0 && ((after + held - before) / before).abs() < TO_LOW_SHARE,
        "ran to the low ground {before} mol/s, now {after}, the pond holds back {held}"
    );
}

/// The radius of the hill raised on a pass, a share of a square's side.
const PASS_HILL_SHARE: f64 = 0.05;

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
    assert_eq!(w.edit(&[Edit { place, act: act.clone() }]), [true]);
    let after = w.terrain_samples();
    let members = |s: &pcore::space::samples::Samples, p: u32| (0..s.h.len()).filter(|&k| s.pond[k] == p).collect::<Vec<usize>>();
    // Each pond of before whose samples are those of a pond after: the same pond, at the same number.
    let same: Vec<u32> = (0..before.ponds.len() as u32)
        .filter(|&p| {
            let m = members(&before, p);
            m.first().is_some_and(|&k| after.pond[k] != NONE && members(&after, after.pond[k]) == m)
        })
        .collect();
    assert!(!same.is_empty(), "ponds away from the basin");
    for p in same {
        let k = members(&before, p)[0];
        assert_eq!(after.pond[k], p, "pond {p}");
    }
    assert!(after.ponds.len() > before.ponds.len(), "the basin's own pond");
    let keys = after.pond_keys(&w.relief.ponds);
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
    let state = |w: &World| {
        (
            w.store.amounts(Class::Ground).iter().chain(w.store.heat(Class::Ground)).map(|x| x.to_bits()).collect::<Vec<u64>>(),
            w.relief.clone(),
        )
    };
    let before = state(&w);
    let acts = [
        Act::Ground { radius_m: 0.4 * w.map.side, height_m: f64::NAN, stroke_m: 0.0, make: 0 },
        Act::Basin { radius_m: f64::INFINITY, depth_m: 5.0 },
        Act::Heat { radius_m: 0.4 * w.map.side, joules_m2: f64::INFINITY },
        Act::Clear { share: f64::NAN, about: place },
    ];
    let edits: Vec<Edit> =
        acts.into_iter().map(|act| Edit { place, act }).chain([Edit { place: [f64::NAN, 1.0], act: Act::Strike }]).collect();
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
    let state =
        |w: &World| w.store.amounts(Class::Ground).iter().chain(w.store.heat(Class::Ground)).map(|x| x.to_bits()).collect::<Vec<u64>>();
    assert!(state(&w) == state(&alone) && w.relief.version == alone.relief.version, "the stroke's ground not settled");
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

/// A basin dug where the ground falls from under its bowl to the open low ground, which its banks do not close, would
/// hold no liquid at its centre: it is refused before the ground is cut (`World::dig`, `World::would_stand`).
#[test]
fn a_basin_that_would_hold_nothing_is_refused() {
    let mut w = worldgen::testkit::living(16, 9);
    let (place, r) = ([1.0, 1.0], 2500.0);
    let make = w.draw_make(1);
    let rise = Act::Ground { radius_m: r, height_m: 3000.0, stroke_m: 0.0, make };
    assert_eq!(w.edit(&[Edit { place, act: rise }]), [true]);
    w.settle();
    let (books, heights) = (Books::now(&w), w.terrain_samples().h.clone());
    let basin = Edit { place, act: Act::Basin { radius_m: r, depth_m: 50.0 } };
    let mut fill = Fill::new(&mut w, basin);
    fill.run(&mut w);
    assert_eq!(fill.refused(), Some(Undug::Drains));
    assert!(!fill.tell(&mut w));
    assert!(w.terrain_samples().h == heights, "a refused basin cut the ground");
    books.assert_kept(&w, 1e-9);
}
