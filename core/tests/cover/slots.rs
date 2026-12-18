//! Slots of cover what takers and seeds do to them and how stands thin.

use crate::support::{genes, shown, start, tree_genes, TREE, TREE_ROW};
use pcore::contract::{self, Layer};
use pcore::cover::{self, FROST};
use pcore::life::{Parts, BROKEN, FUEL, MATTER, WALL};
use pcore::store::Class;
use pcore::World;
use worldgen::testkit::{self, dry_lands, Books};

/// Latitudes of the south and north edges of the frost test's island, degrees: it reaches from the warm latitudes to
/// the cold, so its air brings every latitude the heat of the lower ones, as a real place gets.
const FROST_WORLD_LAT: [f64; 2] = [20.0, 82.3];

/// The fewest land cells of the frost test's island its winters kill the tender variant in, and spare it in.
const FROST_CELLS: usize = 5;

/// A month's frost kills the tender variant in a cell where it would kill more than this share of it (`cover::frozen`).
const KILLS: f64 = 0.5;

/// The last years of the frost test's run, over which a cell's winters and its cover are weighed.
const LAST_YEARS: usize = 10;

/// The two frost genes of the selection test, K, three steps (15 K) apart: the tender one survives the coldest nights
/// of the island's warm end and not those of its cold end (`Physics::coldest_night`).
const FROST_GENES: [f32; 2] = [258.0, 243.0];

/// A leaf holds `leaf_walls` of its dry mass as walls (laws.md 3): the soft part a taker meets (`Layer::Soft`) holds that
/// share in walls, of the body matter and those walls, in what is sown and after a year of growth, shedding and seeds
/// (they come and go with the body matter); the frame holds the rest, and the walls are kept (the books, every element).
#[test]
fn a_leaf_holds_its_share_of_walls() {
    let (mut w, i) = start();
    assert!(pcore::cover::place(&mut w, i, 0, genes(), 0, 1.0));
    let p = Parts::of(&w.chem).expect("the cover's parts");
    let books = Books::now(&w);
    let walls = |w: &pcore::World| {
        let (soft, frame) = (shown(w, i, Layer::Soft(0, 0)), shown(w, i, Layer::Frame(0, 0)));
        let (matter, leaf) =
            (soft.mol[p.sub[MATTER]] * w.chem.subs[p.sub[MATTER]].molar_mass, soft.mol[p.sub[WALL]] * w.chem.subs[p.sub[WALL]].molar_mass);
        assert!(frame.mol[p.sub[MATTER]] == 0.0 && frame.mol[p.sub[FUEL]] == 0.0, "the frame holds only walls");
        (leaf / (matter + leaf), frame.kg)
    };
    let (share, _) = walls(&w);
    assert!((share - w.cfg.phys.leaf_walls).abs() < 1e-9, "a sown leaf holds {share} walls, not {}", w.cfg.phys.leaf_walls);
    for _ in 0..12 {
        pcore::step(&mut w);
    }
    let (share, frame) = walls(&w);
    assert!(frame > 0.0, "a kind of stems holds a frame");
    assert!((share - w.cfg.phys.leaf_walls).abs() < 1e-6, "a leaf holds {share} walls after a year, not {}", w.cfg.phys.leaf_walls);
    books.assert_kept(&w, 1e-9);
}

/// Low and high cohorts of one starting kind offer their own crowns. A bite of the low
/// crown leaves the tissues of the high one in place, and transfers what it takes.
#[test]
fn low_crowns_remain_available_beside_tall_plants_of_the_same_kind() {
    let (mut w, i) = start();
    let g = tree_genes(&w);
    assert!(cover::place(&mut w, i, 0, g, 0, 1.0));
    assert!(cover::set_plants(&mut w, i, 0, &[(10_000.0, 1.0), (1.0, 1.0)]));
    w.life.env[i][3] = 0.0;
    let low = Layer::Soft(0, 0);
    let tall = Layer::Soft(0, 1);
    let cell = w.life.cell_at(i);
    let layers = contract::slots(&w, i, cell);
    let span = |layer| layers.iter().find(|(part, _)| *part == layer).expect("cohort crown").1;
    let (low_span, high_span) = (span(low), span(tall));
    assert!(low_span.1 > 0.0 && low_span.1 < high_span.1);
    let band = (0.0, low_span.1);
    assert_eq!(contract::reached(band, 0.0, low_span), 1.0);
    assert!(contract::reached(band, 0.0, high_span) < 1.0);
    let crowns = contract::leaf_by_crown(&w, i, cell);
    assert!(crowns.iter().any(|&(leaf, span)| leaf > 0.0 && span == low_span));
    let p = Parts::of(&w.chem).unwrap();
    let mm = p.mm(&w.chem);
    let fuel = p.sub[FUEL];
    let tall_before = shown(&w, i, tall);
    let frame = shown(&w, i, Layer::Frame(0, 1));
    let tall_built = tall_before.mol[p.sub[MATTER]] * mm[MATTER] + (tall_before.mol[p.sub[WALL]] + frame.mol[p.sub[WALL]]) * mm[WALL];
    let low_before = shown(&w, i, low);
    assert!(tall_before.kg > 0.0 && low_before.kg > 0.0);

    let books = Books::now(&w);
    w.in_cell(i, |w, d| {
        let bite = contract::take(w, d, i, low, 0.5 * low_before.kg);
        for (component, stock) in bite.mol.iter().zip(&low_before.mol) {
            assert!((component - 0.5 * stock).abs() <= 1e-12 * stock);
        }
        contract::give(w, d, i, bite.mol.iter().copied().enumerate().filter(|(_, mol)| *mol > 0.0), bite.heat);
    });
    let after = shown(&w, i, tall);
    // The tall crown keeps its own tissues. The remaining fuel is a shared reserve per kg built.
    let reserve = tall_before.mol[fuel] + 0.5 * low_before.mol[fuel];
    let expected_fuel = reserve * tall_built / w.life.cover(i).built(&mm, 0);
    for (k, (&before, &after)) in tall_before.mol.iter().zip(&after.mol).enumerate() {
        let expected = if k == fuel { expected_fuel } else { before };
        assert!((expected - after).abs() <= 1e-9 * expected, "part {k}: expected {expected}, found {after}");
    }
    assert!((frame.kg - shown(&w, i, Layer::Frame(0, 1)).kg).abs() <= 1e-9 * frame.kg);
    books.assert_kept(&w, 1e-9);
}

/// Work pressed on a cell of cover breaks it (`contract::press`): what it loses of each substance its ground gains, to
/// rounding; what it lost is counted as broken; the books are kept; and work enough to break all of it breaks all of it.
#[test]
fn what_is_pressed_loose_the_ground_gains() {
    let (mut w, i) = start();
    assert!(pcore::cover::place(&mut w, i, 0, genes(), 0, 1.0));
    let (n, books) = (w.mesh.cells().n(), Books::now(&w));
    let ground = |w: &World, k: usize| w.store.amounts(Class::Ground)[k * n + i];
    // (In the open: no snow hides any of it.)
    w.life.env[i][3] = 0.0;
    let all = shown(&w, i, Layer::Cover);
    let breaking = all.breaking;
    w.take_counters();
    let before: Vec<f64> = (0..w.chem.ns()).map(|k| ground(&w, k)).collect();
    w.in_cell(i, |w, d| contract::press(w, d, i, 0.25 * breaking));
    let after = shown(&w, i, Layer::Cover);
    for (k, &g) in before.iter().enumerate() {
        let (lost, gained) = (all.mol[k] - after.mol[k], ground(&w, k) - g);
        assert!(
            (lost - gained).abs() <= 1e-9 * all.mol[k].max(g),
            "substance {k}: the cover lost {lost:e} mol, its ground gained {gained:e}"
        );
    }
    let broken = w.take_counters().cover_lost[BROKEN as usize];
    assert!(
        (after.kg - 0.75 * all.kg).abs() <= 1e-9 * all.kg && (broken - 0.25 * all.kg).abs() <= 1e-9 * all.kg,
        "a quarter of the work broke {broken} of {} kg",
        all.kg
    );
    w.in_cell(i, |w, d| contract::press(w, d, i, 2.0 * breaking));
    assert!(shown(&w, i, Layer::Cover).kg <= 1e-9 * all.kg, "work enough to break all of it left some");
    books.assert_kept(&w, 1e-9);
}

/// The slots of cover in cell `i`: each one's genes and built cover, kg.
fn slots_of(w: &pcore::World, i: usize) -> Vec<([f32; cover::NG], f64)> {
    let Some(p) = cover::Parts::of(&w.chem) else { return Vec::new() };
    let (c, mm) = (w.life.cover(i), p.mm(&w.chem));
    c.held().map(|x| (c.genes[x], c.built(&mm, x))).collect()
}

/// Seeds land by their kind and genes (`seed::settle`): cover of the starting kind placed where that kind grows joins
/// its slot when within `APART` x `alike` steps (one slot, the genes the mean by built cover), and a variant farther
/// away founds a slot of its own and keeps it through a month (slots merge only within the same distance). The books
/// are kept.
#[test]
fn seeds_join_their_kind_or_found_a_slot() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    let (g, step) = (genes(), cover::RANGE[FROST].0);
    assert!(slots_of(&w, i).is_empty(), "the cell starts bare");
    assert!(pcore::cover::place(&mut w, i, 0, g, 0, 0.1));
    let mut near = g;
    near[FROST] -= step;
    assert!(pcore::cover::place(&mut w, i, 0, near, 0, 0.1));
    let one = slots_of(&w, i);
    assert_eq!(one.len(), 1, "a seed one step away joins: {one:?}");
    assert!((one[0].0[FROST] - (g[FROST] - 0.5 * step)).abs() < 1e-3 * step, "the joined frost gene {} is not the mean", one[0].0[FROST]);
    let mut far = g;
    far[FROST] -= 4.0 * step;
    assert!(pcore::cover::place(&mut w, i, 0, far, 0, 0.1));
    assert_eq!(slots_of(&w, i).len(), 2, "a seed farther than {} steps founds its own slot", cover::APART * w.cfg.phys.alike);
    pcore::step(&mut w);
    let two = slots_of(&w, i);
    assert_eq!(two.len(), 2, "the variant was merged within its month: {two:?}");
    books.assert_kept(&w, 1e-9);
}

/// A kind new to a cell takes hold where variants of another kind hold every slot its world uses (`Config::variety`,
/// here 3) and all pay their way (`seed::lodge`): the two nearest each other by their genes join to make room, the cell
/// never holds more slots than its world's setting, and the cover keeps its mass.
#[test]
fn a_new_kind_enters_a_full_cell() {
    let (mut w, i) = start();
    w.cfg.variety = 3;
    let (g, step) = (genes(), cover::RANGE[FROST].0);
    for k in 0..w.cfg.variety {
        let mut v = g;
        v[FROST] -= 3.0 * step * k as f32;
        assert!(pcore::cover::place(&mut w, i, 0, v, 0, 0.1));
    }
    let before: f64 = slots_of(&w, i).iter().map(|s| s.1).sum();
    assert_eq!(slots_of(&w, i).len(), w.cfg.variety, "the variants hold every slot");
    assert!(pcore::cover::place(&mut w, i, 0, g, 1, 0.01), "seeds of a second kind find no room");
    assert_eq!(slots_of(&w, i).len(), w.cfg.variety, "the cell holds more slots than its world's setting");
    let c = w.life.cover(i);
    assert_eq!(c.held().filter(|&x| c.root[x] == 1).count(), 1, "the new kind holds a slot");
    let after: f64 = slots_of(&w, i).iter().map(|s| s.1).sum();
    assert!(after > before, "the joined variants lost cover: {before} kg, then {after} kg");
}

/// A stand of the tree kind sown on bare ground as seedlings (0.001 kg per m²) grows over two years of light: it never
/// holds more plants than the self-thinning law allows for its mass (`thin_kg`), its large plants grow taller
/// (`Cover::height`), and the books are kept.
#[test]
fn a_stand_never_passes_the_thinning_law_as_it_grows_tall() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    let genes = tree_genes(&w);
    assert!(pcore::cover::place(&mut w, i, 0, genes, TREE_ROW as u32, 0.001));
    let p = cover::Parts::of(&w.chem).expect("cover parts");
    let (mm, area, rho) = (p.mm(&w.chem), w.mesh.cells().area()[i], w.chem.subs[p.sub[cover::WALL]].density[0]);
    let stand = |w: &pcore::World| {
        let c = w.life.cover(i);
        let x = c.held().next().expect("the stand lives");
        (c.built(&mm, x) / area, c.count(x) / area, c.height(&w.cfg.phys, &mm, rho, x))
    };
    let first = stand(&w);
    for _ in 0..24 {
        pcore::step(&mut w);
        let (kg, plants, _) = stand(&w);
        assert!(plants <= (w.cfg.phys.thin_kg / kg).powi(2) * (1.0 + 1e-9), "{plants} plants a m² on {kg} kg/m²");
    }
    let last = stand(&w);
    println!("kg/m², plants a m², height m: {first:?} then {last:?}");
    assert!(last.2 > 2.0 * first.2, "the plants did not grow tall: {first:?} then {last:?}");
    books.assert_kept(&w, 1e-9);
}

/// A kind's plants hold the share of their cell whose loose ground reaches their roots' need (`Cover::rooted`): on the
/// land cell of the thinnest loose ground, tall plants (the tree kind placed as a stand of 10 kg per m²) hold less of
/// it than low ones (the starting cover at 0.1 kg per m²), and less than all of it.
#[test]
fn tall_plants_hold_less_of_thin_ground() {
    let (mut w, _) = start();
    let mean = |b: &[f32; cover::BINS]| b.iter().enumerate().map(|(k, &s)| s as f64 * k as f64).sum::<f64>();
    let i = dry_lands(&w).into_iter().min_by(|&a, &b| mean(&w.loose_bins[a]).total_cmp(&mean(&w.loose_bins[b]))).expect("dry land");
    assert!(pcore::cover::place(&mut w, i, 0, genes(), 0, 0.1) && pcore::cover::place(&mut w, i, 0, TREE.genes, TREE_ROW as u32, 10.0));
    pcore::step(&mut w);
    let c = w.life.cover(i);
    let held = |root: u32| c.held().find(|&x| c.root[x] == root).map(|x| c.rooted[x]).expect("the kind lives");
    let (low, tall) = (held(0), held(TREE_ROW as u32));
    println!("rooted share of the low kind {low:.3}, of the tall kind {tall:.3}");
    assert!(tall < low && tall < 1.0, "the tall kind holds {tall} of the cell, the low kind {low}");
}

/// Seeds of a new kind arriving in a cell whose slots are all held take the slot in deficit (`Cover::net` below zero,
/// the worst), whose cover dies (`seed::lodge` returns it), and no other: the slots that pay their way keep their cover.
#[test]
fn seeds_take_the_slot_in_deficit() {
    let (chem, _) = worldgen::chemistry0();
    let (p, cfg) = (cover::Parts::of(&chem).expect("chemistry 0 has cover"), pcore::Config::default());
    let ph = &cfg.phys;
    let (mm, g, step) = (p.mm(&chem), genes(), cover::RANGE[FROST].0);
    let seeds = |v, root, kg| cover::sown(&chem, ph, &p, (0, 1.0, 280.0), v, root, kg);
    let mut c = cover::Cover::default();
    for k in 0..cfg.variety {
        let mut v = g;
        v[FROST] -= 3.0 * step * k as f32;
        assert!(matches!(
            cover::lodge(&mut c, &mm, (&seeds(v, k as u32, 0.5), None), &cfg, (1.0, 1.0, 0.0, 1.0), &mut [0.0; cover::SLOTS], 0),
            cover::Landed::In
        ));
    }
    (c.net[1], c.net[2]) = (-1.0, -3.0);
    let (held, worst) = (c.clone(), c.mol[2]);
    let cover::Landed::Out(died) =
        cover::lodge(&mut c, &mm, (&seeds(g, 9, 0.01), None), &cfg, (1.0, 1.0, 0.0, 1.0), &mut [0.0; cover::SLOTS], 0)
    else {
        panic!("the seeds took no slot in deficit")
    };
    assert_eq!(died, worst, "the worst in deficit gave way");
    assert_eq!(c.root[2], 9, "the new kind holds the slot");
    for x in [0, 1, 3] {
        assert_eq!((c.root[x], c.mol[x]), (held.root[x], held.mol[x]), "slot {x} lost its cover");
    }
}

/// Frost selects the hardy where it kills the tender (laws.md 3): two variants of the starting cover, of frost genes
/// `FROST_GENES`, sown on every land cell of an island from the warm latitudes to the cold (`FROST_WORLD_LAT`), compete
/// for 60 years. In each cell the frost law says each month what share of the tender variant its ground's cold would
/// kill (`cover::frozen` at the tender gene and the month's coldest night), whatever lives
/// there. Where it kills most of it in some month of the last `LAST_YEARS` years, the hardy variant (the lower gene,
/// dearer to keep: `c_firm`) holds most of the built cover over those years; where it never kills any of it, the
/// tender variant does. The scene's premise is asserted: the island holds cells of both.
#[test]
#[ignore = "slow: a 60-year run of a 16 x 16 world"]
fn frost_selects_the_hardy_where_it_kills_the_tender() {
    let cfg = pcore::Config { lat_south: FROST_WORLD_LAT[0], lat_north: FROST_WORLD_LAT[1], ..Default::default() };
    let (mut w, ()) = testkit::island_in_with(1, cfg, |w| (0..w.mesh.cells().n()).any(|i| w.is_land(i)).then_some(()));
    pcore::step(&mut w);
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let (mut tender, mut hardy) = (genes(), genes());
    (tender[FROST], hardy[FROST]) = (FROST_GENES[0], FROST_GENES[1]);
    let land: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect();
    for &i in &land {
        pcore::cover::place(&mut w, i, 0, tender, 0, 0.05);
        pcore::cover::place(&mut w, i, 0, hardy, 0, 0.05);
    }
    let parts = cover::Parts::of(&w.chem).expect("cover parts");
    let mm = parts.mm(&w.chem);
    // The share of the tender variant a month's frost kills in cell `i`, by the frost law alone.
    let kills =
        |w: &pcore::World, i: usize| cover::frozen(&w.cfg.phys, w.chem.subs[parts.liquid].melt, tender[FROST] as f64, w.t_ground_last(i));
    // The share of the built cover of cell `i` whose frost gene lies nearer the hardy variant's (NaN where none stands).
    let middle = (FROST_GENES[0] + FROST_GENES[1]) / 2.0;
    let hardy_share = |w: &pcore::World, i: usize| {
        let c = w.life.cover(i);
        let all: f64 = c.held().map(|x| c.built(&mm, x)).sum();
        c.held().filter(|&x| c.genes[x][FROST] < middle).map(|x| c.built(&mm, x)).sum::<f64>() / all
    };
    let n = w.mesh.cells().n();
    let (months, last) = (60 * 12, LAST_YEARS * 12);
    let (mut killed_late, mut killed_ever, mut share) = (vec![0.0f64; n], vec![0.0f64; n], vec![0.0f64; n]);
    for m in 0..months {
        pcore::step(&mut w);
        for &i in &land {
            let k = kills(&w, i);
            killed_ever[i] = killed_ever[i].max(k);
            if m >= months - last {
                killed_late[i] = killed_late[i].max(k);
                share[i] += hardy_share(&w, i) / last as f64;
            }
        }
    }
    let mean = |cells: &[usize]| cells.iter().map(|&i| share[i]).sum::<f64>() / cells.len() as f64;
    let killing: Vec<usize> = land.iter().copied().filter(|&i| killed_late[i] > KILLS && share[i].is_finite()).collect();
    let sparing: Vec<usize> = land.iter().copied().filter(|&i| killed_ever[i] == 0.0 && share[i].is_finite()).collect();
    let (where_killed, where_spared) = (mean(&killing), mean(&sparing));
    println!("the hardy variant holds {where_killed:.2} of the cover in the {} cells whose winters kill the tender, {where_spared:.2} in the {} that spare it", killing.len(), sparing.len());
    assert!(
        killing.len() >= FROST_CELLS && sparing.len() >= FROST_CELLS,
        "cells whose winters kill the tender: {}, that spare it: {}",
        killing.len(),
        sparing.len()
    );
    assert!(where_killed > 0.5, "where frost kills the tender, the hardy holds {where_killed} of the cover");
    assert!(where_spared < 0.5, "where frost spares the tender, the hardy holds {where_spared} of the cover");
}
