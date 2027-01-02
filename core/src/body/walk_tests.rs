//! The choice of a place and the memory of places (laws.md 3b), within the crate: what a record goes to by what it
//! remembers, and what it then learns there.

use super::larder::Larder;
use super::month::Lived;
use super::pile;
use super::pile_tests::world;
use super::place::learn;
use super::plan::{adult, ones, records, usable};
use super::sight::Sight;
use super::tests::record;
use super::walk::{recalled, worth};
use crate::body::{plan, reach};
use crate::fauna::{self, group_tests};
use crate::life::holding::{self, SORTS};
use crate::life::{LastMonth, Parts, Place, CARE_YOUNG, FUEL, NP};
use crate::rng::{Purpose, Rng};
use crate::World;
use worldgen::testkit;

/// The plans of the month of `w`.
fn planned(w: &mut World) {
    crate::contract::ways_to_liquid(w);
    let found = reach(w);
    fauna::sense(w, &found.seen);
    plan(w, found);
}

/// A world with one record on a bare cell that remembers a great pile at a place out of its sight, that is not there:
/// the world, in its third month, the record's cell and that place. Where `lived` is given it remembers a month on its
/// own cell, so many months ago, that left it so much over what it burned, J. It sees the cells as they are.
fn ready(lived: Option<(u64, f64)>) -> (World, usize, [f64; 2]) {
    let mut w = group_tests::world();
    w.cfg.phys.misjudge = 0.0;
    w.mesh = std::sync::Arc::new(World::mesh_of(&w.map, &w.cfg));
    crate::contract::stands(&mut w);
    crate::month_start(&mut w);
    crate::contract::ways_to_liquid(&mut w);
    let mut one = record(&w, 1, 2.0);
    one.genes[fauna::ROAM] = -4.0;
    // (It has stores to live the months on, on bare ground.)
    one.adults.mol[fauna::STORE] *= 4.0;
    let dry: Vec<usize> = (0..w.mesh.cells().n()).filter(|&c| crate::contract::dry_place(&w, c, 0.5).is_some()).collect();
    let own = dry[0];
    one.at = crate::contract::dry_place(&w, own, 0.5).expect("dry ground");
    let seen = fauna::within(&w, own, &one.genes);
    let ways = crate::contract::ways_within(&w, own, 1e9);
    let beyond = ways.iter().rev().map(|x| x.0 as usize).find(|c| !seen.contains(c) && dry.contains(c)).expect("a far cell");
    let far = crate::contract::dry_place(&w, beyond, 0.5).expect("dry ground");
    let pile = Place {
        at: far,
        month: w.month(),
        worth: 6e9,
        own: 2.0,
        others: 0.0,
        kg: [1e4, 0.0],
        diet: [(8e6, 2e6); SORTS],
        chew: [10.0; SORTS],
    };
    one.places.push(pile);
    w.time += 2 * w.cfg.calendar().month;
    if let Some((ago, worth)) = lived {
        one.last = Some(LastMonth { at: one.at, month: w.month() - ago, worth });
        one.places.push(Place { at: one.at, month: w.month() - ago, worth, ..Place::default() });
    }
    w.life.cells[own].situated.push(one);
    w.life.numbered = 1;
    (w, own, far)
}

/// Lays a sward of `kg` a m² on each of the cells `on` of `w`: by the kit, which is built against the other build of
/// the crate.
fn swards(w: &mut World, on: &[usize], kg: f64) {
    let mut kit = testkit::small_world();
    on.iter().for_each(|&c| testkit::cover(&mut kit, c, kg));
    let laid: World = bincode::deserialize(&bincode::serialize(&kit).expect("a world serialises")).expect("the same layout");
    on.iter().for_each(|&c| w.life.cells[c] = laid.life.cells[c].clone());
    crate::contract::stands(w);
}

/// A record on a bare cell that remembers a far better place goes there where its last month on its own cell brought
/// less than it burned; it stays where that month brought more, where it lived none there (it has just come) and where
/// what it remembers of the cell is older.
#[test]
fn only_a_record_that_is_short_looks_for_another_place() {
    for (lived, goes) in [(Some((1, -1e8)), true), (Some((1, 1e8)), false), (Some((2, -1e8)), false), (None, false)] {
        let (mut w, _, far) = ready(lived);
        planned(&mut w);
        assert_eq!(w.life.gather.plans[0].to, goes.then_some(far), "a month ago and what it brought: {lived:?}");
    }
}

/// A record on a bare cell remembers a great pile far off, out of its sight, that is no longer there: it goes, finds
/// nothing, and what it remembers of the place is then what it found.
#[test]
fn a_pile_emptied_out_of_sight_is_still_gone_to_and_the_memory_corrected() {
    let (mut w, _, far) = ready(Some((1, -3e8)));
    let beyond = w.cell_under(far);
    planned(&mut w);
    assert_eq!(w.life.gather.plans[0].to, Some(far), "it goes to what it remembers");
    crate::life::month(&mut w);
    assert_eq!(w.life.cells[beyond].situated[0].at, far);
    w.time += w.cfg.calendar().month;
    crate::month_start(&mut w);
    crate::life::month(&mut w);
    let g = w.life.cells.iter().find_map(|c| c.situated.first()).expect("the record lives");
    let there = g.places.iter().find(|x| w.cell_under(x.at) == beyond).expect("it remembers the place");
    assert_eq!((there.month, there.kg), (w.month(), [0.0; SORTS]), "seen is true: {there:?}");
    assert!(there.worth < 6e9, "{there:?}");
}

/// Two records alike on a bare cell among swards as good, each short there: seeing it as it is, both go to the one
/// best place; misjudging it much, they go to different places.
#[test]
fn records_that_misjudge_the_cells_do_not_all_go_to_one_place() {
    let places = |misjudge: f64| {
        let (mut w, own, _) = ready(Some((1, -1e8)));
        w.cfg.phys.misjudge = misjudge;
        let mut one = w.life.cells[own].situated[0].clone();
        one.genes[fauna::ROAM] = 3.5;
        one.places.retain(|x| w.cell_under(x.at) == own);
        let around = fauna::within(&w, own, &one.genes);
        swards(&mut w, &around.into_iter().filter(|&c| c != own).collect::<Vec<_>>(), 0.5);
        let mut two = one.clone();
        two.id = 2;
        w.life.cells[own].situated = vec![one, two];
        w.life.numbered = 2;
        planned(&mut w);
        [w.life.gather.plans[0].to, w.life.gather.plans[1].to]
    };
    let [a, b] = places(0.0);
    assert!(a.is_some() && a == b, "{a:?} and {b:?}");
    let [a, b] = places(0.2);
    assert!(a != b, "both go to {a:?}");
}

/// Two places that live of the same one cell, that cell and a bare one beside it, share the mistake made of it: however
/// it is judged, the place on it stays the better.
#[test]
fn places_that_live_of_one_cell_share_its_mistake() {
    let (mut w, own, _) = ready(None);
    let dry = |c: &usize| crate::contract::dry_place(&w, *c, 0.5).is_some();
    let there = w.mesh.cells().around(own).1.iter().map(|&c| c as usize).find(dry).expect("a dry cell beside it");
    swards(&mut w, &[there], 0.5);
    // (It walks its day out to it.)
    w.life.cells[own].situated[0].genes[fauna::ROAM] = 3.5;
    crate::contract::ways_to_liquid(&mut w);
    let found = reach(&w);
    fauna::sense(&mut w, &found.seen);
    let (p, tables) = (Parts::of(&w.chem).expect("life's parts"), found.tables.expect("a record lives"));
    let g = &w.life.cells[own].situated[0];
    let adults = adult(&w, &p, &tables, g, own);
    let wants = usable(&w, g, crate::contract::place(&w, own).t);
    let mut cells: Vec<u32> = [own, there].iter().flat_map(|&x| tables.ways(&w, x).iter().map(|x| x.0)).collect();
    cells.sort_unstable();
    cells.dedup();
    let sight = Sight::weigh(&w, &p, &tables, (g, &adults), cells, |_| [], &Sight::default());
    let mut on_it = std::collections::BTreeSet::new();
    for id in 0..20 {
        let judged = sight.clone().misjudged(1.0, &mut Rng::new(7, 3, id, Purpose::Judge));
        let of = |x: usize| worth(&w, &p, &tables, &judged, (x, g, &adults), (0.0, &wants), (wants.stays(), 0.0));
        let (near, beside) = (of(there), of(own));
        assert!(near >= beside, "draw {id}: {near} on it, {beside} beside it");
        let x = judged.gets(there as u32).1;
        eprintln!(
            "E there {there} own {own} land {} layers {:?} seen {} cover {}",
            crate::contract::land(&w, there),
            (0..4).map(|l| crate::fauna::layer_kg(&w, there, l)).collect::<Vec<_>>(),
            found.seen.contains(&(there as u32)),
            w.life.cells[there].cover.patches.len()
        );
        eprintln!("D {near} {beside} gets {} {}", x.all.fuel, x.all.matter);
        on_it.insert(near.to_bits());
    }
    assert!(on_it.len() > 1, "the draws move nothing");
}

/// One that has just grown up looks though it is not short. It stays where the record of its line went short last month
/// and its care (c) counts that; at c = 0, or where that one lived on the month, it goes to the better place in sight.
#[test]
fn who_has_just_grown_up_stays_only_where_its_line_went_short() {
    // (`told`: what the first was told of the month by a neighbour, beside its own.)
    let goes = |c: f32, worth: f64, told: Option<f64>| {
        let (mut w, own, _) = ready(None);
        let dry = |x: &usize| crate::contract::dry_place(&w, *x, 0.5).is_some();
        let there = w.mesh.cells().around(own).1.iter().map(|&x| x as usize).find(dry).expect("a dry cell beside it");
        swards(&mut w, &[own], 0.01);
        swards(&mut w, &[there], 0.5);
        let mut grown = record(&w, 2, 1.0);
        grown.at = crate::contract::dry_place(&w, own, 0.5).expect("dry ground");
        (grown.line, grown.care[CARE_YOUNG], grown.genes[fauna::ROAM]) = (1, c, 3.5);
        // (It eats what grows.)
        (grown.genes[fauna::REACH], grown.genes[fauna::ENZYME]) = (-1.0, -5.0);
        let mut first = record(&w, 1, 1.0);
        first.at = grown.at;
        first.last = Some(LastMonth { at: grown.at, month: w.month() - 1, worth });
        let of = |worth: f64| Place { at: grown.at, month: w.month() - 1, worth, ..Place::default() };
        first.places = told.into_iter().chain([worth]).map(of).collect();
        w.life.cells[own].situated = vec![first, grown];
        w.life.numbered = 2;
        planned(&mut w);
        let plan = w.life.gather.plans.iter().find(|x| x.id == 2).expect("its plan");
        plan.to.is_some()
    };
    assert!(!goes(1.0, -2e8, None), "it left a line that went short");
    assert!(goes(0.0, -2e8, None), "at c = 0 it stayed by the worse place");
    assert!(goes(1.0, 2e8, None), "it stayed by a line that lived on its month");
    assert!(goes(1.0, 2e8, Some(-2e8)), "it stayed for what a neighbour of its line went short");
}

/// A gain over staying that is under its own mistake on what a place would bring moves nobody; one above it does. Told
/// exactly, the small gain moves it too.
#[test]
fn only_a_gain_over_its_own_mistake_moves_a_record() {
    let goes = |misjudge: f64, worth: f64| {
        let (mut w, own, far) = ready(Some((1, -1e8)));
        w.cfg.phys.misjudge = misjudge;
        swards(&mut w, &[own], 0.5);
        // (One that has just grown up looks, and what it remembers of the far place is all it knows of it.)
        let mut one = record(&w, 1, 2.0);
        one.at = crate::contract::dry_place(&w, own, 0.5).expect("dry ground");
        (one.line, one.places) = (2, vec![Place { at: far, month: w.month() - 1, worth, own: 2.0, ..Place::default() }]);
        // (A month usually left it what that one did: doubt takes nothing from the memory.)
        one.usual = worth;
        w.life.cells[own].situated = vec![one];
        planned(&mut w);
        w.life.gather.plans[0].to.is_some()
    };
    let (small, large) = (-1.31e8, -1.1e8);
    assert!(goes(0.0, small), "told exactly, any gain moves it");
    assert!(!goes(0.108, small), "it went for a gain under its own mistake");
    assert!(goes(0.108, large), "it stayed with a gain over its own mistake");
}

/// A load counts at a remembered place as each adult's part of it over the days: one of two days of its need adds no
/// more than those two days to what a month there left, and the record does not go; one of more than a month of it feeds
/// the whole month there.
#[test]
fn a_load_feeds_a_remembered_place_no_longer_than_it_lasts() {
    // (With a pile of `days` days of its adults' need at its own place: what a month at the remembered place is worth,
    // whether the record goes there, and what an adult needs a day.)
    let with = |days: f64| {
        let (mut w, own, far) = ready(Some((1, -1e8)));
        w.cfg.phys.situated_load = 1000.0;
        // (Where it stands a sward feeds it better than the remembered place did.)
        let there = w.life.cells[own].situated.clone();
        swards(&mut w, &[own], 0.5);
        w.life.cells[own].situated = there;
        let now = w.month();
        w.life.cells[own].situated[0].places[0] = Place { at: far, month: now, worth: -3e8, own: 2.0, ..Place::default() };
        let g = &w.life.cells[own].situated[0];
        let (at, adults) = (g.at, g.adults.n);
        let need = usable(&w, g, crate::contract::place(&w, own).t).usable.energy;
        if days > 0.0 {
            let p = Parts::of(&w.chem).expect("life's parts");
            let (mm, mut mol) = (p.mm(&w.chem), [0.0; NP]);
            mol[FUEL] = 1.0 / mm[FUEL];
            holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
            let g = &w.life.cells[own].situated[0];
            let tables = reach(&w).tables.expect("a record lives");
            let (energy, _) = pile::lying(&w, &p, &tables.gut, &adult(&w, &p, &tables, g, own), at).diet[0];
            mol[FUEL] *= days * adults * need / energy - 1.0;
            holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
        }
        crate::contract::ways_to_liquid(&mut w);
        let found = reach(&w);
        fauna::sense(&mut w, &found.seen);
        let (p, tables) = (Parts::of(&w.chem).expect("life's parts"), found.tables.as_ref().expect("a record lives"));
        let records = records(&w);
        let mut all = ones(&w, &p, tables, &records);
        all[0].wants.part = pile::parts(&w, &p, &records, &[[0.0; SORTS]])[0];
        let worth = recalled(&w, &all[0], &[own])[0].0;
        plan(&mut w, found);
        (worth, w.life.gather.plans[0].to, need)
    };
    let (none, short, long) = (with(0.0), with(2.0), with(45.0));
    let (two, month) = (short.0 - none.0, long.0 - none.0);
    assert!(two <= 2.0 * none.2, "a load of two days adds {two} J, its need a day is {} J", none.2);
    assert_eq!(short.1, None, "it went for a load of two days");
    assert!(month > 10.0 * none.2, "a load of a month and a half adds {month} J, its need a day is {} J", none.2);
}

/// What a month usually left is the mean of the months a record lived, the late ones counting more: the first is usual
/// alone, and each later one moves it as far as it no longer trusts a memory a month old. Who grew up in the month has
/// its record's.
#[test]
fn a_record_remembers_what_a_month_usually_left_it() {
    let mut w = world();
    w.cfg.phys.memory_half = 1.0;
    let mut g = record(&w, 1, 2.0);
    let grown = record(&w, 2, 1.0);
    for (digested, due, usual) in [(10.0, 4.0, 3.0), (2.0, 4.0, 1.0), (4.0, 4.0, 0.5)] {
        let mut out = Lived { digested, due, left: vec![grown.clone()], ..Lived::default() };
        learn(&w, &mut g, (2.0, 3.0), &mut out);
        assert_eq!((g.usual, out.left[0].usual), (usual, usual), "{digested} digested of {due}");
        let last = g.last.map(|x| (x.month, x.worth));
        assert_eq!((last, out.left[0].last), (Some((w.month(), (digested - due) / 2.0)), g.last), "its last month");
        let kept = out.left[0].places.last().map(|x| (x.own, x.others));
        assert_eq!(kept, Some((2.0, 3.0)), "who lived there: its own adults and the others");
    }
}

/// Only a month a record lived itself is its last: one that has just come does not look for what it was told of a hunger
/// where it stands, and one told of places before it lived a month takes its own first month as usual.
#[test]
fn what_a_record_is_told_is_not_what_it_lived() {
    let (mut w, own, _) = ready(None);
    let mut told = w.life.cells[own].situated[0].clone();
    // (Beside the great pile far off, a neighbour's hungry month where it stands.)
    told.places.push(Place { at: told.at, month: w.month() - 1, worth: -1e8, ..Place::default() });
    w.life.cells[own].situated[0] = told.clone();
    planned(&mut w);
    assert_eq!(w.life.gather.plans[0].to, None, "it looked for a hunger it was told of");
    w.cfg.phys.memory_half = 1.0;
    learn(&w, &mut told, (2.0, 0.0), &mut Lived { digested: 10.0, due: 4.0, ..Lived::default() });
    assert_eq!(told.usual, 3.0);
}

/// What a month at a remembered place is worth an adult of a record of `adults` that remembers it as `memory` says (its
/// place and month are set here), taking along `load` kg of fuel.
fn weighed(adults: f64, memory: Place, load: f64) -> f64 {
    let (mut w, own, far) = ready(None);
    let mut one = record(&w, 1, adults);
    one.at = w.life.cells[own].situated[0].at;
    one.genes[fauna::ROAM] = -4.0;
    one.places = vec![Place { at: far, month: w.month(), ..memory }];
    w.life.cells[own].situated = vec![one];
    crate::contract::ways_to_liquid(&mut w);
    let found = reach(&w);
    fauna::sense(&mut w, &found.seen);
    let (p, tables) = (Parts::of(&w.chem).expect("life's parts"), found.tables.expect("a record lives"));
    let records = records(&w);
    let mut all = ones(&w, &p, &tables, &records);
    let kg = [load, 0.0];
    all[0].wants.pile = Larder { kg, diet: [(8e6, 2e6); SORTS], chew: [10.0; SORTS] };
    all[0].wants.part = pile::Part { eats: kg, takes: kg, load };
    recalled(&w, &all[0], &[own])[0].0
}

/// A memory of a place where `others` adults of other records lived beside one of its own, where `kg` of fuel lay, and
/// where a month left so much, J.
fn shared(others: f64, kg: f64, worth: f64) -> Place {
    let (diet, chew) = ([(8e6, 2e6); SORTS], [10.0; SORTS]);
    Place { worth, own: 1.0, others, kg: [kg, 0.0], diet, chew, ..Place::default() }
}

/// Where many others lived, a large record comes to a smaller part of what was digested there than a small one, and of
/// what lay there.
#[test]
fn a_remembered_place_is_shared_with_those_who_lived_there() {
    // (A good month there and nothing lying; a hungry one and a pile.)
    for memory in [shared(10.0, 0.0, 1e8), shared(10.0, 200.0, -3e8)] {
        let (small, large) = (weighed(1.0, memory, 0.0), weighed(4.0, memory, 0.0));
        assert!(large < small - 1e7, "{large} J for four, {small} J for one: {memory:?}");
    }
}

/// The load a record takes along is its own: it adds the same where many others lived as where none did.
#[test]
fn the_load_is_not_shared() {
    let adds = |others: f64| {
        let memory = Place { own: 2.0, ..shared(others, 0.0, -3e8) };
        weighed(2.0, memory, 40.0) - weighed(2.0, memory, 0.0)
    };
    let (alone, many) = (adds(0.0), adds(1000.0));
    assert!(alone > 1e7 && (many - alone).abs() < 1.0, "{alone} J alone, {many} J among many");
}
