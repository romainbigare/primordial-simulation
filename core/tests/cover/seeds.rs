//! Seeds lots and what lies on the ground.

use crate::support::{genes, shown, start, TREE, TREE_ROW};
use pcore::contract::{self, Layer};
use pcore::cover::{self};
use pcore::store::Class;
use pcore::World;
use worldgen::testkit::{self, small_world, Books, Taker};

/// Seeds keep the books: elements and energy over two years of a living world, which sends seeds every month.
#[test]
fn seeds_keep_the_books() {
    let mut w = testkit::living(8, 0);
    let books = Books::now(&w);
    (0..24).for_each(|_| pcore::step(&mut w));
    books.assert_kept(&w, 1e-9);
}

/// A taker on the contract takes from the seeds lying on a cell's ground (`Layer::Seeds`): what it takes is what they
/// lose, to rounding, and is counted as seeds taken; every element and the energy are kept.
#[test]
fn what_a_taker_takes_of_the_seeds_lying_they_lose() {
    let mut w = testkit::living(8, 12);
    let books = Books::now(&w);
    let lying = cover::lying(&w);
    let i = (0..lying.len()).max_by(|&a, &b| lying[a].total_cmp(&lying[b])).expect("cells");
    let before = shown(&w, i, Layer::Seeds);
    assert!(before.kg > 0.0, "no seeds lie on the ground after a year");
    w.take_counters();
    let mut taker = Taker::new(w.chem.ns(), i, Layer::Seeds, 0.5);
    let took = taker.month(&mut w);
    let after = shown(&w, i, Layer::Seeds);
    for (k, &t) in took.iter().enumerate() {
        let lost = before.mol[k] - after.mol[k];
        assert!((lost - t).abs() <= 1e-12 * before.mol[k], "substance {k}: took {t:e} mol, the seeds lost {lost:e}");
    }
    let kg: f64 = took.iter().zip(&w.chem.subs).map(|(m, s)| m * s.molar_mass).sum();
    let counted = w.take_counters().seeds[cover::TAKEN_LYING];
    assert!(kg > 0.0 && (counted - kg).abs() <= 1e-9 * kg, "took {kg} kg, counted {counted} kg as taken");
    books.assert_kept(&w, 1e-9);
}

/// Snow hides what lies under it (`contract::above`): of a slot whose crown is h deep under snow to half its depth, a taker
/// sees and takes half; the seeds lying show nothing under any snow.
#[test]
fn snow_hides_what_lies_under_it() {
    let mut w = testkit::living(8, 12);
    let lying = cover::lying(&w);
    let i = (0..lying.len()).max_by(|&a, &b| lying[a].total_cmp(&lying[b])).expect("cells");
    let (layer, (base, top)) = *contract::slots(&w, i, w.life.cell_at(i))
        .iter()
        .max_by(|a, b| (a.1 .1 - a.1 .0).total_cmp(&(b.1 .1 - b.1 .0)))
        .expect("a slot with a crown");
    let h = top - base;
    let open = shown(&w, i, layer);
    w.life.env[i][3] = base + 0.5 * h;
    let hidden = shown(&w, i, layer);
    assert!((hidden.kg - 0.5 * open.kg).abs() <= 1e-9 * open.kg, "under snow half its height a slot shows {} of {} kg", hidden.kg, open.kg);
    assert_eq!(shown(&w, i, Layer::Seeds).kg, 0.0, "seeds show under snow");
    let took: f64 = Taker::new(w.chem.ns(), i, layer, 1.0).month(&mut w).iter().zip(&w.chem.subs).map(|(m, s)| m * s.molar_mass).sum();
    assert!(took <= 0.5 * open.kg * (1.0 + 1e-9) && took > 0.0, "a taker took {took} kg of the {} kg above the snow", hidden.kg);
}

/// A taker's vapour (`contract::vapour`): of the key liquid a cell shows (`contract::liquid`, its parts adding to what
/// its ground holds), what it sheds as vapour leaves the ground for the aside node, and the taker pays its heat of
/// vaporisation; with that heat taken back from the ground every element and the energy are kept.
#[test]
fn a_takers_vapour_leaves_the_ground_for_the_air() {
    let (mut w, i) = start();
    let (k, n, books) = (cover::Parts::of(&w.chem).expect("the cover's parts").liquid, w.mesh.cells().n(), Books::now(&w));
    let (ground, aside) = (|w: &World| w.store.amounts(Class::Ground)[k * n + i], |w: &World| w.store.amounts(Class::Aside)[k * n + i]);
    // (A pond stands on it: a metre deep.)
    w.life.env[i][1] = 1.0;
    let found = w.in_cell(i, |w, d| contract::liquid(w, d, i));
    let all = found.open + found.pores + found.soft + found.frozen;
    assert!((all - ground(&w)).abs() <= 1e-12 * all && found.open > 0.0, "the key liquid shows {found:?} of {} mol", ground(&w));
    let (g0, a0, mol) = (ground(&w), aside(&w), 0.5 * found.open);
    let paid = w.in_cell(i, |w, d| {
        let paid = contract::vapour(w, d, i, [mol, 0.0]);
        contract::give(w, d, i, [], -paid);
        paid
    });
    assert!(
        (g0 - ground(&w) - mol).abs() <= 1e-9 * mol && (aside(&w) - a0 - mol).abs() <= 1e-9 * mol,
        "{mol} mol of vapour moved {} from the ground, {} to the air",
        g0 - ground(&w),
        aside(&w) - a0
    );
    let lv = mol * w.chem.subs[k].lv;
    assert!((paid - lv).abs() <= 1e-9 * lv, "the taker paid {paid} J for vapour whose heat of vaporisation is {lv} J");
    books.assert_kept(&w, 1e-9);
}

/// The cover of a cell lives on the cell's land (`contract::land`, `cover::ground`): the same kg per m² placed on a
/// whole land cell and on a shore cell whose land is a part of it stands as the same kg per m² of their land.
#[test]
fn the_cover_lives_on_its_cells_land() {
    let mut w = small_world();
    pcore::step(&mut w);
    let area = w.mesh.cells().area().to_vec();
    let land = |w: &World, i: usize| contract::land(w, i);
    let whole = (0..area.len()).find(|&i| land(&w, i) == area[i]).expect("a whole land cell");
    let shore = (0..area.len()).find(|&i| land(&w, i) > 0.0 && land(&w, i) < 0.9 * area[i]).expect("a shore cell with land");
    for i in [whole, shore] {
        assert!(pcore::cover::place(&mut w, i, 0, genes(), 0, 0.1));
    }
    let kg = cover::per_m2(&w, |c, mm, x| c.kg(mm, x));
    let [a, b] = [whole, shore].map(|i| kg[i] * area[i] / land(&w, i));
    assert!((a / b - 1.0).abs() < 1e-9, "{a} kg per m2 of land on the whole cell, {b} on the shore cell");
}

/// Plants do not move (`cover::footing`): a stand holds its cell's ground above its line (`Cover::line`). Its plants on
/// ground under the liquid past their roots' reach gain nothing and live on their store (`cover::upkeep`): a flood
/// shorter than their store kills none of them, and once a longer one has spent it they die, drowned, as whole plants
/// of every group alike, and the line rises to where none stands so. Ground the liquid leaves is taken by seedlings
/// only: a month with no seeds leaves the stand's line and its large plants as they were, and seeds of its kind that
/// wake there lower its line.
#[test]
fn plants_under_the_liquid_live_on_their_store_and_seedlings_take_the_ground_it_leaves() {
    let (mut w, _) = start();
    let area = w.mesh.cells().area().to_vec();
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let shore = (0..area.len())
        .find(|&j| (0.3..0.9).contains(&(contract::land(&w, j) / area[j])) && cover::soak(&w, &p, j, w.g(p.liquid, j)).1.loose > 0.0)
        .expect("a shore cell");
    // A store of 0.4 kg of fuel a kg built: the flood is a month the tree's leaves are built anew through (`leaf_life`).
    let mut genes = TREE.genes;
    genes[cover::STORE] = -0.4;
    assert!(pcore::cover::place(&mut w, shore, 0, genes, TREE_ROW as u32, 2.0));
    let (mm, month, drowned) = (p.mm(&w.chem), w.cfg.calendar().month as f64, pcore::life::DROWNED as usize);
    let mut c = w.life.cover(shore).clone();
    let x = c.held().next().expect("the stand");
    // The flood, in a cool season: its line at the cell's lowest ground, and its roots get no gas under any liquid (the
    // garden's soak).
    c.line[x] = 0.0;
    let flood = testkit::garden(&w, &c, (273.0, 1.0, 200.0, 0));
    let mut aired = flood.clone();
    aired.soak.breath = 1e6;
    let month_of = |c: &mut cover::Cover, a: &cover::Around| {
        let mut counts = w.counts.clone();
        let _ = cover::live(&w, c, &p, a, (shore, month), &mut counts);
        counts.cover_lost[drowned]
    };
    assert!(
        month_of(&mut c, &flood) == 0.0 && c.airless[x] > 0.0 && (0.0..1.0).contains(&c.drained[x]),
        "a month's flood: airless {}, drained {}",
        c.airless[x],
        c.drained[x]
    );
    assert!(month_of(&mut c, &aired) == 0.0 && c.airless[x] == 0.0 && c.drained[x] == 0.0, "the flood is over: none drowned, none drained");
    let (mut months, mut died) = (0, 0.0);
    let mut was = c.clone();
    while died == 0.0 {
        assert!(months < 600, "a flood of {months} months spent no store");
        was = c.clone();
        (months, died) = (months + 1, month_of(&mut c, &flood));
    }
    println!("a flood killed the plants under the liquid after {months} months: {died:.3e} kg, line {} m", c.line[x]);
    assert!(c.line[x] > 0.0, "line {}", c.line[x]);
    let kept: Vec<f64> = (0..was.sizes(&w.cfg.phys, &mm, x).held).map(|g| c.plants[x][g] / was.plants[x][g]).collect();
    assert!(
        kept.iter().all(|k| (k / kept[0] - 1.0).abs() < 1e-9 && *k < 1.0 - 0.5 * was.airless[x] as f64),
        "each group kept {kept:?} of its plants"
    );
    let soak = cover::soak(&w, &p, shore, w.g(p.liquid, shore)).1;
    let foot = cover::footing(
        &w,
        shore,
        &c.genes[x],
        w.cfg.phys.root_least,
        &cover::Soak { breath: 0.0, ..soak },
        Some((c.line[x] as f64, c.strip[x] as f64)),
    );
    assert!(foot.airless == 0.0, "after the line rose, {} of the stand is still under the liquid past its reach", foot.airless);
    // The liquid leaves: its roots get the gas everywhere, the ground below its line is free.
    let (line, large) = (c.line[x], c.sizes(&w.cfg.phys, &mm, x));
    let _ = month_of(&mut c, &aired);
    let now = c.sizes(&w.cfg.phys, &mm, x);
    assert!(
        c.line[x] == line && now.count[now.large()] <= large.count[large.large()],
        "no seeds: line {} from {line}, large plants {} from {}",
        c.line[x],
        now.count[now.large()],
        large.count[large.large()]
    );
    let seeds = cover::sown(&w.chem, &w.cfg.phys, &p, (shore, cover::ground(&w, shore), 290.0), TREE.genes, TREE_ROW as u32, 1e-3);
    c.lying.lodge(&mm, &seeds, w.cfg.phys.alike);
    let large = c.sizes(&w.cfg.phys, &mm, x);
    let _ = month_of(&mut c, &aired);
    let now = c.sizes(&w.cfg.phys, &mm, x);
    assert!(
        c.line[x] < line && now.count[now.large()] <= large.count[large.large()],
        "seedlings: line {} from {line}, large plants {} from {}",
        c.line[x],
        now.count[now.large()],
        large.count[large.large()]
    );
    // A cell all under the liquid past the kind's reach: a stand founded there still holds ground (its highest floor,
    // `Shore::found`), all of it without the gas, and dies whole, drowned, once its store is spent.
    let deep = |j: usize| {
        let s = cover::Soak { breath: 0.0, ..cover::soak(&w, &p, j, w.g(p.liquid, j)).1 };
        let f = cover::footing(&w, j, &TREE.genes, w.cfg.phys.root_least, &s, None);
        f.share > 0.0 && f.airless == 1.0 && s.loose > 0.0
    };
    let under = (0..area.len()).find(|&j| j != shore && deep(j)).expect("a cell all under the liquid");
    // A line over all the ground (the ground worn below it) holds the cell's highest ground.
    let over = cover::footing(
        &w,
        under,
        &TREE.genes,
        w.cfg.phys.root_least,
        &cover::soak(&w, &p, under, w.g(p.liquid, under)).1,
        Some((1e6, 0.0)),
    );
    assert!(over.share > 0.0 && over.work.is_finite(), "a line over all the ground: {over:?}");
    let mut c = w.life.cover(shore).clone();
    let x = c.held().next().expect("the stand");
    let kg = c.kg(&mm, x);
    let mut counts = w.counts.clone();
    let flood = testkit::garden(&w, &c, (273.0, 1.0, 200.0, 0));
    c.line[x] = cover::UNSET;
    for months in 0.. {
        assert!(months < 600, "a stand all under the liquid lives {months} months");
        let _ = cover::live(&w, &mut c, &p, &flood, (under, month), &mut counts);
        assert!(c.mol.iter().flatten().all(|m| m.is_finite()) && c.stands.iter().all(|s| s.is_finite()), "month {months}: {:?}", c.mol[x]);
        if c.held().next().is_none() {
            break;
        }
    }
    let drowned = counts.cover_lost[pcore::life::DROWNED as usize] - w.counts.cover_lost[pcore::life::DROWNED as usize];
    assert!(drowned > 0.5 * kg, "{drowned} kg of {kg} drowned");
}
