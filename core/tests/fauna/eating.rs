//! What a taker reaches and takes and the time eating costs.

use crate::support::{eater, scheme, start, ENERGY};
use crate::support::{FED_KG, MANY};
use pcore::fauna::{self, take};
use pcore::life::Parts;
use pcore::store::{Class, Node};
use pcore::units::DAY;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// An eater takes the layers that pay (laws.md 3b, the prey model: MacArthur and Pianka 1966; Charnov 1976): of a rich
/// soft layer and a hard frame whose kg holds as much to digest but takes far longer to break, it takes none of the frame
/// while the soft layer is plentiful (its rate of intake is above what the frame pays), and takes it once the soft layer
/// is gone: the diet widens in the month as the layer that pays runs low.
#[test]
fn an_eater_leaves_the_frame_while_the_soft_layer_is_plentiful() {
    let (area, a, busy, chew, n) = (4e6, 0.5, 43_200.0, 30.0, 20.0);
    let (plenty, little, frame) = (0.2 * area, 0.01 * area, (0.5 * area, 8e4));
    let eat = |days: f64, soft_kg: f64| scheme(&[eater(n, (a, busy, chew), 2)], &[(soft_kg, 3e3), frame], area, days).0[0].clone();
    let early = eat(1.0, plenty);
    println!("a day on a plentiful soft layer: {:.3e} kg of soft, {:.3e} kg of frame", early[0], early[1]);
    assert!(early[0] > 0.0 && early[1] == 0.0, "the frame was taken while the soft layer was plentiful: {early:?}");
    let bare = eat(30.0, 0.0);
    assert!(bare[1] > 0.0, "the frame was not taken when the soft layer was gone: {bare:?}");
    let month = eat(30.0, little);
    println!("a month: {:.3e} of {little:.3e} kg of soft, {:.3e} kg of frame", month[0], month[1]);
    assert!(month[0] > 0.5 * little && month[1] > 0.0, "the diet did not widen as the soft layer ran out: {month:?}");
}

/// A gut counts the walls of a layer only as far as it can split them (laws.md 3b): of a layer whose walls would pay
/// more than a soft layer if split, and that soft layer, both plentiful and as quick to break, an eater whose gut splits
/// little of the walls takes the soft layer alone, and one whose gut splits what it takes of them takes the layer of walls.
#[test]
fn a_gut_that_cannot_split_walls_does_not_take_a_layer_for_them() {
    let (area, days, a, busy, chew, n) = (4e6, 30.0, 0.5, 43_200.0, 30.0, 20.0);
    let (stock, breaking) = ([0.2 * area, 0.2 * area], [3e3, 3e3]);
    // The soft layer holds `ENERGY` J a kg; the other holds 5 mol of walls a kg, each freeing 4e5 J: twice as much.
    let (energy, walls, per_wall) = ([ENERGY, 0.0], [0.0, 5.0], 4e5);
    let layers = take::Forage {
        prey: &[None; 2],
        screen: &[0.0; 2],
        stock: &stock,
        breaking: &breaking,
        energy: &energy,
        matter: &vec![0.0; walls.len()],
        walls: &walls,
        per_wall,
        chewed: 0.0,
        opened: 0.5,
    };
    let eat = |gut: f64| {
        let mut x = eater(n, (a, busy, chew), 2);
        x.gut = gut;
        take::scheme(&[x], &layers, area, days).0[0].clone()
    };
    let (small, large) = (eat(1e-4), eat(1.0));
    println!(
        "a small gut takes {:.3e} kg of soft, {:.3e} kg of walls; a large one {:.3e} and {:.3e}",
        small[0], small[1], large[0], large[1]
    );
    assert!(small[0] > 0.0 && small[1] == 0.0, "a gut that splits little took the layer of walls: {small:?}");
    assert!(large[1] > 0.0, "a gut that splits all it takes left the layer of walls: {large:?}");
}

/// The living mass of the slot of takers of `a_taker_takes_no_more_than_it_reaches`, kg: 10,000 of the 400 kg kind, far
/// more than a cell's cover feeds.
const TAKER_SLOT_KG: f64 = 4e6;

/// A taker takes no more than it reaches: a slot of many members asks far more than a cell's cover holds within its
/// band and over its bite's floor; each layer loses no more than that reachable stock (`contract::reached` of what it
/// shows), the cover keeps the rest as a refuge, and the books are kept.
#[test]
fn a_taker_takes_no_more_than_it_reaches() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    let ph = w.cfg.phys;
    // Of each layer of the cell, what it shows and the share of it within the reach of a taker of row `row`.
    let layers = |row: usize| -> Vec<(pcore::contract::Layer, f64, f64)> {
        let (g, m) = (TAKER_KINDS[row].genes, fauna::adult(&TAKER_KINDS[row].genes));
        let len = (m / ph.rho_body).cbrt();
        let reach = 10f64.powf(g[fauna::REACH] as f64);
        let band = (reach / 10f64.powf(fauna::BAND), (reach * 10f64.powf(fauna::BAND)).min(ph.reach_len * len));
        pcore::contract::slots(&w, i, w.life.cell_at(i))
            .iter()
            .map(|&(l, h)| (l, shown(&w, i, l), pcore::contract::reached(band, ph.bite_floor * len, h)))
            .collect()
    };
    // The first kind of taker that reaches a layer of the cell, as many of it as weigh `TAKER_SLOT_KG`.
    let row = (0..TAKER_KINDS.len()).find(|&r| layers(r).iter().any(|b| b.2 > 0.0)).expect("a kind of taker that reaches the cover");
    let (before, m) = (layers(row), fauna::adult(&TAKER_KINDS[row].genes));
    let books = Books::now(&w);
    testkit::takers(&mut w, i, row, (TAKER_SLOT_KG / m, 0.1 * m));
    testkit::takers_month(&mut w, i);
    // Each layer as it stands now, by itself (their order by height changes as they are eaten).
    let after: Vec<f64> = before.iter().map(|&(l, ..)| shown(&w, i, l)).collect();
    assert!(before.iter().any(|b| b.2 > 0.0), "no layer within reach: {before:?}");
    for ((_, kg, r), now) in before.iter().zip(&after) {
        println!("a layer of {kg:.3e} kg, {:.0}% within reach: {now:.3e} kg left", 100.0 * r);
        assert!(*now >= kg * (1.0 - r) * (1.0 - 1e-9), "a layer of {kg} kg, {r} of it within reach, kept {now} kg");
    }
    assert!(after.iter().zip(&before).any(|(a, b)| *a < b.1), "nothing was taken");
    books.assert_kept(&w, 1e-9);
}

/// The kg that `layer` of cell `i` shows.
fn shown(w: &World, i: usize, layer: pcore::contract::Layer) -> f64 {
    pcore::contract::shown(w, i, w.life.cell_at(i), layer).map_or(0.0, |s| s.kg)
}

/// The way to the liquid (`fauna::way::fetch`, `contract::ways_to_liquid`): a slot short of liquid fetches it from the nearest
/// open liquid at the work of the walks there and back, which grows with the way as the law of walking says (twice
/// the way, twice the work); beyond what the day's hours can walk it fetches less than it is short, and its work is cut
/// for the rest. The field of ways is none at the cells with open liquid and the shortest way along the links over land
/// elsewhere: no land cell's way is longer than a neighbour's and the link between them.
#[test]
fn the_way_to_the_liquid_costs_the_walk() {
    let (w, _) = start();
    let ph = &w.cfg.phys;
    let m = fauna::adult(&TAKER_KINDS[3].genes);
    let len = (m / ph.rho_body).cbrt();
    let (speed, per_m) =
        ((ph.walk_froude * w.cfg.gravity * fauna::height(ph, len)).sqrt(), ph.c_move * (m / ph.move_ref).powf(ph.move_exp) * m);
    let (n, short, mm, days) = (10.0, 3e4, 0.018, 30.0);
    let at = |way: f64| fauna::way::fetch((n, m, speed, per_m), (short, mm, days), way, ph.dry_most);
    let (near, far) = (at(1e3), at(2e3));
    let trips = short * mm / (n * days) / (ph.dry_most * m);
    println!("{trips:.2} trips a day; 1 km: {near:?}; 2 km: {far:?}");
    assert!(
        (near.mol - short).abs() <= 1e-9 * short && (far.work - 2.0 * near.work).abs() <= 1e-9 * far.work,
        "the walks' work does not go as the way: {near:?}, {far:?}"
    );
    assert!((near.work - trips * 2e3 * per_m * n * days).abs() <= 1e-9 * near.work, "the walks' work is not the law of walking's");
    let reach = pcore::units::DAY * speed / (2.0 * trips);
    let beyond = at(2.0 * reach);
    println!("its day walks {reach:.0} m to the liquid at most; at twice that it fetches {beyond:?}");
    assert!((beyond.mol - 0.5 * short).abs() <= 1e-9 * short, "beyond its reach a slot fetched {} of {short} mol", beyond.mol);
    // (The ways are found where takers live, who walk them.)
    let mut w = testkit::living(8, 1);
    let land = testkit::dry_land(&w);
    testkit::takers(&mut w, land, 0, (n, 0.1));
    pcore::step(&mut w);
    let cells = w.mesh.cells();
    let field = |need: f64| (0..cells.n()).map(|i| pcore::contract::to_liquid(&w, i, need).0).collect::<Vec<f64>>();
    let mixed = |v: &[f64]| v.contains(&0.0) && v.iter().any(|&d| d > 0.0 && d.is_finite());
    let need = (0..pcore::contract::LEVELS as i32)
        .map(|k| 10f64.powi(k))
        .find(|&x| mixed(&field(x)))
        .expect("a field of ways with some cells at the liquid and some off it");
    let way = field(need);
    println!("ways to {need:e} mol a month: {:?}", way.iter().map(|d| d.round()).collect::<Vec<_>>());
    for i in (0..cells.n()).filter(|&i| w.is_land(i) && way[i] > 0.0) {
        let (links, around) = cells.around(i);
        let best = links.iter().zip(around).map(|(&l, &j)| way[j as usize] + cells.dist()[l as usize]).fold(f64::INFINITY, f64::min);
        assert!((way[i] - best).abs() <= 1e-9 * best.max(1.0), "cell {i}: a way of {} m where a neighbour gives {best} m", way[i]);
    }
}

/// A body at rest sits in a shell of what lies on the ground (`fauna::shell`): a small warm body's loss falls as the
/// remains it gathers grow, toward the loss of a shell without end, 4π k r ΔT; with nothing lying it is the open loss.
/// A large warm body's open loss is already under the heat its rest makes, so a shell changes nothing it burns.
#[test]
fn a_small_body_rests_in_what_lies_on_the_ground() {
    let ph = pcore::Config::default().phys;
    let (dt, four_pi) = (35.0, 4.0 * std::f64::consts::PI);
    for row in [0, 1] {
        let g = TAKER_KINDS[row].genes;
        let m = fauna::adult(&g);
        let area = ph.meeh * m.powf(2.0 / 3.0);
        let coat = area / (ph.r_air + g[fauna::COAT] as f64 * ph.r_coat);
        let floor = four_pi * ph.litter_k * (area / four_pi).sqrt();
        let losses: Vec<f64> = [0.0, 0.01, 0.1, 1.0, 1e6].iter().map(|&kg| fauna::shell(&ph, area, coat, kg) * dt).collect();
        println!(
            "{m:.2} kg: open {:.3} W; in 0, 10 g, 100 g, 1 kg, 1000 t of remains {losses:.3?} W; a shell without end {:.3} W",
            coat * dt,
            floor * dt
        );
        assert!(
            (losses[0] - coat * dt).abs() <= 1e-12 * coat * dt,
            "with nothing lying a body loses {} W, in the open {} W",
            losses[0],
            coat * dt
        );
        assert!(losses.windows(2).all(|p| p[1] < p[0]), "the loss does not fall as the shell grows: {losses:?}");
        let end = 1.0 / (1.0 / coat + 1.0 / floor) * dt;
        assert!((losses[4] - end).abs() <= 0.01 * end, "a deep shell loses {} W, a shell without end {end} W", losses[4]);
    }
    let g = TAKER_KINDS[3].genes;
    let m = fauna::adult(&g);
    let open = ph.meeh * m.powf(2.0 / 3.0) / (ph.r_air + g[fauna::COAT] as f64 * ph.r_coat) * (g[fauna::KEEP] as f64 - 275.0);
    let chem = worldgen::chemistry0().0;
    let rx = &chem.reactions[Parts::of(&chem).expect("life's parts").burn];
    let pace = rx.arrhenius(g[fauna::KEEP] as f64) / rx.arrhenius(ph.t_cat);
    let rest = m.powf(ph.upkeep_exp) * (ph.c_basal + ph.c_muscle) * pace / DAY;
    println!("{m:.0} kg at 275 K: open loss {open:.0} W, its rest makes {rest:.0} W");
    assert!(rest > open, "a large body loses more in the open than its rest makes: {open} W against {rest} W");
}

/// A mouth breaks what its jaw can rupture (`contract::widest`, `contract::cut`): a jaw of no force cuts nothing; it cuts a stem of width
/// d where its force is the frame's stress for a cut over the solid wall of the stem's section, so of a frame whose main
/// stem is wider it takes the share (d / width)^`thin_exp`, which grows with the jaw's force and so with the body's
/// mass; a frame no wider than d it takes whole.
#[test]
fn a_mouth_cuts_what_its_jaw_can_rupture() {
    let w = testkit::small_world();
    let (ph, p) = (&w.cfg.phys, Parts::of(&w.chem).expect("life's parts"));
    let shear = w.chem.subs[p.sub[pcore::life::WALL]].shear;
    assert_eq!(pcore::contract::cut(&w, 0.1, pcore::contract::widest(&w, &p, 0.0)), 0.0, "a jaw of no force cut something");
    let mut last = 0.0;
    for row in [0, 4, 1, 2, 3] {
        let m = fauna::adult(&TAKER_KINDS[row].genes);
        let force = ph.jaw * m.powf(ph.jaw_exp);
        let d = (4.0 * force / (std::f64::consts::PI * shear * ph.stem_solid)).sqrt();
        let widest = pcore::contract::widest(&w, &p, force);
        let share = pcore::contract::cut(&w, 0.2, widest);
        println!(
            "{m:.2} kg: a jaw of {force:.0} N cuts stems up to {:.2} mm, {:.1}% of a frame whose main stem is 0.2 m wide",
            d * 1e3,
            share * 100.0
        );
        assert!(
            (widest - d).abs() <= 1e-12 * d && (share - (d / 0.2).powf(ph.thin_exp)).abs() <= 1e-12 && share > last,
            "{m} kg: a share {share} of the frame"
        );
        assert_eq!(pcore::contract::cut(&w, 0.5 * d, widest), 1.0, "a frame thinner than d was not taken whole");
        last = share;
    }
}

/// What a month of the 400 kg kind, with no store, did on the cover of the mildest land cell, its ground holding no
/// molten liquid (`frozen`, with soft solid lying to drink; else dry, emptied of its liquid): of its members the number
/// that died unpaid. `split` whether its gut splits walls; `gas` whether its air holds the gas it burns with. The books
/// are asserted kept and the ground's liquid not overdrawn.
fn a_month_on_dry_ground(frozen: bool, split: bool, gas: bool) -> f64 {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    let p = Parts::of(&w.chem).expect("life's parts");
    let ground = p.liquid * w.mesh.cells().n() + i;
    if frozen {
        testkit::hold_ground(&mut w, i, 250.0);
    } else {
        testkit::set_amount(&mut w, Node::ground(i), p.liquid, 0.0);
    }
    if !gas {
        let rx = &w.chem.reactions[p.burn];
        let gases: Vec<usize> = rx.inputs.iter().map(|q| q.0 as usize).filter(|k| !p.sub.contains(k)).collect();
        let j = w.mesh.up(i, 0, pcore::AIR);
        // The air as a body sees it is the air node and what the cells under it hold aside for it (`World::a_seen`).
        let held: Vec<Node> =
            std::iter::once(Node::air(j)).chain(w.mesh.level(pcore::AIR).children(j).iter().map(|&c| Node::aside(c as usize))).collect();
        gases.into_iter().for_each(|k| held.iter().for_each(|&x| testkit::set_amount(&mut w, x, k, 0.0)));
    }
    // What stands where the taker lives, and the air as it sees it, as these changes left them.
    pcore::contract::surroundings(&mut w);
    (w.life.env[i][1], w.life.env[i][3]) = (0.0, if frozen { 0.05 } else { 0.0 });
    let molten = w.in_cell(i, |w, d| {
        let l = pcore::contract::liquid(w, d, i);
        l.open + l.pores
    });
    assert!(molten == 0.0, "{molten} mol of molten liquid on the ground");
    let mut genes = TAKER_KINDS[3].genes;
    if !split {
        genes[fauna::ENZYME] = -9.0;
    }
    assert!(fauna::introduce(&mut w, i, (genes, 3), (MANY, 0.0)));
    let books = Books::now(&w);
    let (before, rounded) = (w.store.amounts(Class::Ground)[ground], w.counts.rounded[0]);
    testkit::takers_month(&mut w, i);
    books.assert_kept(&w, 1e-9);
    let (after, clamped) = (w.store.amounts(Class::Ground)[ground], w.counts.rounded[0] - rounded);
    println!("the ground's liquid {before:.6e} mol before, {after:.6e} after, {clamped:.1e} mol set to zero");
    assert!(after >= 0.0 && clamped < 1e-3, "{after} mol of liquid on the ground, {clamped} mol below zero");
    w.counts.takers_died[pcore::life::SPENT as usize]
}

/// The gut splits walls with the liquid its own burning gives (laws.md 3b): on ground that holds no molten liquid,
/// frozen or dry, with no store, a gut that splits walls pays for far more of its members than one that splits none.
#[test]
fn a_gut_on_frozen_ground_splits_walls_and_lives() {
    for frozen in [true, false] {
        let (unpaid, whole) = (a_month_on_dry_ground(frozen, true, true), a_month_on_dry_ground(frozen, false, true));
        println!("frozen {frozen}: {unpaid:.3e} of {MANY} unpaid; of a gut that splits none, {whole:.1}");
        assert!(unpaid < 1e-9 && whole > 0.1 * MANY, "{unpaid} unpaid, {whole} of a gut that splits none");
    }
}

/// With little gas and no molten liquid the gut's splitting never overdraws the ground (laws.md 3b): what the burning
/// cannot give it does not take, and the books are kept.
#[test]
fn a_gut_short_of_gas_does_not_overdraw_a_dry_ground() {
    for frozen in [true, false] {
        a_month_on_dry_ground(frozen, true, false);
    }
}
