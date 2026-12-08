//! The takers (laws.md 3b): slots of members that pay their upkeep from their store and die by what they cannot pay,
//! keeping the books, their counts whole when few.

use pcore::fauna::{self, take, Fauna, BODY, CROWD, FAITH, FORAGE, FS, KEEP, N_WHOLE, REPAIR, ROAM, STORE, WARM};
use pcore::life::{Parts, NO_ROOT, WET_TISSUE};
use pcore::units::DAY;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// The row of the starting kind that keeps no heat of its own (`TAKER_KINDS`).
const COLD_ROW: usize = 4;
/// Members of the slot the law of the store is read on: real counts (over `N_WHOLE`).
const MANY: f64 = 1000.0;
/// Members so few that what they take leaves the cover as it was, to within a millionth of what they take.
const FEW: f64 = 0.01;
/// The share of a month's upkeep its store holds (within the most a taker stores, `store_most`).
const STORE_MONTHS: f64 = 0.6;
/// The months of upkeep a store holds for the test of the walk's pay: the month's upkeep and the work of a walk with room.
const WALK_STORE_MONTHS: f64 = 1.1;
/// The light-eaters placed beside a walker's cell, kg per m²: far more than the cover round it, so its forage is the
/// most of the cells it may step to.
const LUSH_KG: f64 = 5.0;
/// The light-eaters placed on the cell of a test that feeds takers, kg per m² (`testkit::cover`): the cover of a cell
/// of ground wet through its growing season; the test world's mildest cell is dry for months and holds far less.
const FED_KG: f64 = 1.0;

/// A small world with no life after a month, and its mildest dry land cell, a pond standing on it (a metre: liquid for
/// any thirst) and no snow: takers there find nothing to take.
fn start() -> (World, usize) {
    let mut w = testkit::small_world();
    let i = testkit::mild_land(&w);
    w.life.env[i][1] = 1.0;
    w.life.env[i][3] = 0.0;
    (w, i)
}

/// The takers of cell `i`.
fn of(w: &World, i: usize) -> &Fauna {
    &w.life.cell_at(i).fauna
}

/// The energy a member of the starting kind of row `row` burns in a day on ground at `t` K, finding nothing, by the
/// law of upkeep, the walk and the heat, J, its living mass `m` kg: at rest Kleiber's (`c_basal` + `c_muscle`)
/// m^`upkeep_exp` in its tissue's share (`fauna::tissue`) and its gut's capacity (`c_capacity` of the fuel it could free), at the pace of its burning at its
/// body's temperature, times its repair factor, and the field activity
/// (`fauna::field_activity`, in its tissue's share); the walk of its whole working time searching, bite by bite (speed
/// (`walk_froude` g L)^0.5, slowed by the clipping of its bites, at `c_move` (m / `move_ref`)^`move_exp` J per kg and m); no less than its coat loses to
/// colder ground.
fn burnt_a_day(w: &World, row: usize, m: f64, t: f64) -> f64 {
    let (ph, g, chem) = (&w.cfg.phys, &TAKER_KINDS[row].genes, &w.chem);
    let p = Parts::of(chem).expect("life's parts");
    let rx = &chem.reactions[p.burn];
    let tb = (g[KEEP] as f64).max(t);
    let pace = rx.arrhenius(tb) / rx.arrhenius(ph.t_cat);
    let rest = rest_a_day(w, row, m, t);
    let (work, len) = ((rx.arrhenius(tb) / rx.arrhenius(fauna::WORK_T)).min(1.0), (m / ph.rho_body).cbrt());
    let tissue = fauna::tissue(ph, g[KEEP] as f64);
    let field = tissue * fauna::field_activity(ph, m, (pace, work)) * DAY;
    let speed = (ph.walk_froude * w.cfg.gravity * fauna::height(ph, len)).sqrt() * work;
    let bite = (ph.bite_breadth * m.powf(ph.bite_exp)).powi(2);
    let walking = 1.0 / (1.0 / (speed * len) + ph.bite_time / work / bite) / len;
    let walk = walking * ph.busy * DAY * ph.c_move * (m / ph.move_ref).powf(ph.move_exp) * m;
    let coat = ph.meeh * m.powf(2.0 / 3.0) / (ph.r_air + g[fauna::COAT] as f64 * ph.r_coat);
    (rest + field + walk).max(coat * (g[KEEP] as f64 - t).max(0.0) * DAY)
}

/// The energy a member of row `row` of the kinds, of living mass `m` kg, spends a day at rest on ground at `t` K, J:
/// Kleiber's (`c_basal` + `c_muscle`) m^`upkeep_exp` and its gut's capacity (`c_capacity` of the fuel it could free), at
/// the pace of its burning at its body's temperature, times its repair factor; the energy its wear counts.
fn rest_a_day(w: &World, row: usize, m: f64, t: f64) -> f64 {
    let (ph, g, chem) = (&w.cfg.phys, &TAKER_KINDS[row].genes, &w.chem);
    let p = Parts::of(chem).expect("life's parts");
    let rx = &chem.reactions[p.burn];
    let pace = rx.arrhenius((g[KEEP] as f64).max(t)) / rx.arrhenius(ph.t_cat);
    let makes = |v: &[(u16, u16)], k: usize| v.iter().any(|q| q.0 as usize == p.sub[k]);
    let split = chem.reactions.iter().find(|r| makes(&r.inputs, pcore::life::WALL) && makes(&r.outputs, pcore::life::FUEL)).expect("walls split into fuel");
    let fuel_a_wall = split.outputs.iter().find(|q| q.0 as usize == p.sub[pcore::life::FUEL]).map_or(0.0, |q| q.1 as f64) * per_kg(w) * chem.subs[p.sub[pcore::life::FUEL]].molar_mass;
    let gut = ph.c_capacity * 10f64.powf(g[fauna::ENZYME] as f64) * m * fuel_a_wall * DAY;
    ((ph.c_basal + ph.c_muscle) * m.powf(ph.upkeep_exp) * fauna::tissue(ph, g[KEEP] as f64) + gut) * pace * ph.repair(g[REPAIR] as f64)
}

/// The energy a kg of the takers' store frees when burnt, J.
fn per_kg(w: &World) -> f64 {
    let p = Parts::of(&w.chem).expect("life's parts");
    let rx = &w.chem.reactions[p.burn];
    let per = rx.inputs.iter().find(|q| q.0 as usize == p.sub[pcore::life::FUEL]).map_or(1.0, |q| q.1 as f64);
    -w.chem.dh(p.burn) / per / w.chem.subs[p.sub[pcore::life::FUEL]].molar_mass
}

/// A slot with no cover to take starves by the law of upkeep: a store of three fifths of a month of its upkeep and
/// its walk (a kind that keeps no heat, on ground warm enough that it neither freezes nor sheds vapour) pays three
/// fifths of its first month, its members falling by their wear (1 − e^-wear) and by the two fifths unpaid, and none of
/// the second, when all die; their remains reach the ground and the books are kept. For every starting kind the month its store first runs short is the one the
/// law of upkeep and heat gives.
#[test]
fn a_slot_that_takes_nothing_starves_as_its_upkeep_says() {
    let (w0, i) = start();
    let (t, days) = (pcore::contract::place(&w0, i).t, w0.cfg.days_per_month as f64);
    let m = fauna::adult(&TAKER_KINDS[COLD_ROW].genes);
    let month = burnt_a_day(&w0, COLD_ROW, m, t) * days;
    let mut w = w0.clone();
    let books = Books::now(&w);
    let store = STORE_MONTHS * month / per_kg(&w);
    testkit::takers(&mut w, i, COLD_ROW, (MANY, store));
    let wear = 1.0 - (-rest_a_day(&w, COLD_ROW, m, t) * days / (m * w.cfg.phys.e_life * fauna::tissue(&w.cfg.phys, TAKER_KINDS[COLD_ROW].genes[KEEP] as f64) * pcore::cover::dec(TAKER_KINDS[COLD_ROW].genes[REPAIR]))).exp();
    let mut n = MANY;
    let store_most = w.cfg.phys.store_most * m;
    assert!(store <= store_most, "a store of {store} kg is over the most a member stores, {store_most} kg");
    for k in 1..=2 {
        testkit::takers_month(&mut w, i);
        n = if k == 1 { n * (1.0 - wear) * STORE_MONTHS } else { 0.0 };
        let f = of(&w, i);
        assert!((f.n[0] - n).abs() <= 1e-9 * n, "month {k}: {} members, the law says {n} (at {t} K)", f.n[0]);
        println!("month {k}: {:.3} members", f.n[0]);
    }
    books.assert_kept(&w, 1e-9);
    for (row, kind) in TAKER_KINDS.iter().enumerate() {
        let mut w = w0.clone();
        let m = fauna::adult(&kind.genes);
        let store = worldgen::life::START_STORE * m;
        let lasts = store * per_kg(&w) / burnt_a_day(&w, row, m, t);
        testkit::takers(&mut w, i, row, (MANY, store));
        let mut short = None;
        for k in 1..=12 {
            testkit::takers_month(&mut w, i);
            let f = of(&w, i);
            if f.root[0] == NO_ROOT || f.mol[0][STORE] <= 0.0 {
                short = Some(k);
                break;
            }
        }
        println!("{}: the start's store lasts {lasts:.1} days at {t:.0} K; it ran out in month {short:?}", kind.name);
        assert_eq!(short, Some((lasts / days).floor() as u64 + 1), "{}: its store of {lasts:.1} days ran out in another month", kind.name);
    }
}

/// Matter and energy are kept with takers: the starting kinds placed on all the open land of a small world, a year:
/// they pay their upkeep, shed their heat and die, and every element and the energy of the world are kept.
#[test]
fn matter_and_energy_are_kept_with_takers() {
    let mut w = testkit::living(8, 1);
    let books = Books::now(&w);
    let said = [0, worldgen::life::PREY_TAKERS_AFTER].map(|after| worldgen::life::place_takers(&mut w, after)).concat();
    assert!(said.len() == TAKER_KINDS.len() && (0..w.mesh.cells().n()).any(|i| of(&w, i).any()), "no takers placed");
    for _ in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
    }
    books.assert_kept(&w, 1e-9);
}

/// Counts are never rounded up: slots of few members, and one of a real count just over `N_WHOLE`, over 50 months
/// with stores for all of them: every count under `N_WHOLE` is whole, no count grows (no births), a slot of none is
/// empty and its matter is on the ground, and the books are kept.
#[test]
fn counts_are_never_rounded_up() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    let t = pcore::contract::place(&w, i).t;
    for (row, n) in [(0, 3.0), (1, 9.0), (COLD_ROW, N_WHOLE + 0.5)] {
        let m = fauna::adult(&TAKER_KINDS[row].genes);
        let store = 60.0 * burnt_a_day(&w, row, m, t) * w.cfg.days_per_month as f64 / per_kg(&w);
        testkit::takers(&mut w, i, row, (n, store));
    }
    let mut was = of(&w, i).n;
    for k in 0..50 {
        testkit::takers_month(&mut w, i);
        let f = of(&w, i);
        for (g, &n) in f.n.iter().enumerate() {
            assert!(n <= was[g], "month {k}, group {g}: {n} members after {}", was[g]);
            assert!(n >= N_WHOLE || n.fract() == 0.0, "month {k}, group {g}: {n} members, not whole");
            assert!(n > 0.0 || f.mol[g] == [0.0; 2], "month {k}, group {g}: a group of none holds {:?}", f.mol[g]);
            assert!(n == 0.0 || f.mol[g][BODY] > 0.0, "month {k}, group {g}: members with no body");
        }
        assert!((0..FS).all(|x| f.members(x) > 0.0 || f.root[x] == NO_ROOT), "month {k}: a slot of none is held");
        was = f.n;
    }
    let left: f64 = of(&w, i).n.iter().sum();
    println!("members left after 50 months: {left}; living kg {:.3e}", (0..FS).map(|x| of(&w, i).mol[x][BODY]).sum::<f64>() * w.chem.subs[10].molar_mass / (1.0 - WET_TISSUE));
    books.assert_kept(&w, 1e-9);
}

/// The energy a kg of a layer of the scheme's tests gives, J: layers alike in it are taken by their handling alone.
const ENERGY: f64 = 1e6;

/// The scheme's take of `eaters` over `days` days of layers `(stock kg, breaking J a kg)` that each hold `ENERGY` J a kg
/// and no walls.
fn scheme(eaters: &[take::Eater], layers: &[(f64, f64)], area: f64, days: f64) -> (Vec<Vec<f64>>, Vec<f64>, Vec<f64>) {
    let (stock, breaking): (Vec<f64>, Vec<f64>) = layers.iter().cloned().unzip();
    let (energy, walls) = (vec![ENERGY; layers.len()], vec![0.0; layers.len()]);
    take::scheme(eaters, &take::Forage { prey: &vec![None; stock.len()], screen: &vec![0.0; stock.len()], stock: &stock, breaking: &breaking, energy: &energy, walls: &walls, per_wall: 0.0, chewed: 0.0, opened: 0.5 }, area, days)
}

/// Members `n` of one eater of the scheme, searching `search` m²/s for `busy` s a day, chewing at `chew` W, reaching
/// all of `layers` layers.
fn eater(n: f64, (search, busy, chew): (f64, f64, f64), layers: usize) -> take::Eater {
    take::Eater { n, search, hunt: 0.0, sight: 0.0, busy, chew, gut: 0.0, most: f64::INFINITY, reach: vec![1.0; layers], kill: vec![0.0; layers] }
}

/// The take in steps meets the exact answer (Holling's disk law over a month): one eater on one layer falls as
/// ln(D/D0) + a h (D − D0) = −(N/A) T a t (D the layer per m², a the area searched a s, h the handling time a kg, T the
/// working time a day, t in days), found by halving, within 1%; and with two layers the eater switches: of a hard
/// layer it reaches little of it takes far more once the one that filled its time runs out than the month's first rates
/// would give.
#[test]
fn the_take_in_steps_meets_the_exact_answer() {
    let (area, days, a, busy, chew) = (4e6, 30.0, 0.5, 43_200.0, 30.0);
    let (n, d0, breaking) = (200.0, 0.05, 4e4);
    let (taken, ..) = scheme(&[eater(n, (a, busy, chew), 1)], &[(d0 * area, breaking)], area, days);
    let h = breaking / chew;
    let gap = |d: f64| (d / d0).ln() + a * h * (d - d0) + n / area * busy * a * days;
    let (mut lo, mut hi) = (0.0, d0);
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        if gap(mid) > 0.0 { hi = mid } else { lo = mid }
    }
    let exact = (d0 - lo) * area;
    println!("one layer: the steps take {:.4e} kg, the exact answer {exact:.4e} kg (left {:.1}%)", taken[0][0], 100.0 * lo / d0);
    assert!((taken[0][0] - exact).abs() <= 0.01 * exact && lo < 0.8 * d0, "the steps took {} kg, the exact answer is {exact} kg", taken[0][0]);
    // A layer that fills its handling time (a D h = 10) and runs out in about ten days, and one it reaches a tenth of.
    let (first_layer, second, w2) = ((0.2 * area, 3e3), (0.01 * area, 3e3), 0.1);
    let mut both = eater(n, (a, busy, chew), 2);
    both.reach[1] = w2;
    let (taken, ..) = scheme(&[both], &[first_layer, second], area, days);
    let slow = 1.0 + a * (first_layer.0 * first_layer.1 + w2 * second.0 * second.1) / area / chew;
    let first = n * busy * a * w2 * second.0 / area / slow * days;
    println!("two layers: the first {:.3e} of {:.3e} kg taken; of the second {:.3e} kg, at the month's first rates {first:.3e} kg", taken[0][0], first_layer.0, taken[0][1]);
    assert!(taken[0][0] > 0.9 * first_layer.0 && taken[0][1] > 2.0 * first, "the eater did not switch: {:?}", taken[0]);
}

/// An eater's time out eating is its search and its handling (laws.md 3b, `Rate::out`): on a layer its few members
/// barely thin, its searching time and the handling time of what it takes, h a kg, add up to its time out, all of its
/// working time where it may digest all it finds, and the share of it that digests its most where that is less.
#[test]
fn the_time_out_eating_is_search_and_handling() {
    let (area, days, a, busy, chew, breaking) = (4e6, 30.0, 0.5, 43_200.0, 30.0, 4e4);
    let h = breaking / chew;
    for most in [f64::INFINITY, 1e7] {
        let mut x = eater(FEW, (a, busy, chew), 1);
        x.most = most;
        let (taken, searching, eating) = scheme(&[x], &[(0.05 * area, breaking)], area, days);
        let handling = taken[0][0] / (FEW * days) * h;
        println!("most {most:e} J a day: out {:.0} s a day, searching {:.0} s and handling {handling:.0} s", eating[0], searching[0]);
        assert!((eating[0] - (searching[0] + handling)).abs() <= 1e-4 * eating[0], "out {} s a day is not search {} s and handling {handling} s", eating[0], searching[0]);
        assert!(if most.is_finite() { eating[0] < 0.9 * busy } else { (eating[0] - busy).abs() <= 1e-9 * busy }, "out {} s a day of {busy} s working", eating[0]);
    }
}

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
    let layers = take::Forage { prey: &[None; 2], screen: &[0.0; 2], stock: &stock, breaking: &breaking, energy: &energy, walls: &walls, per_wall, chewed: 0.0, opened: 0.5 };
    let eat = |gut: f64| {
        let mut x = eater(n, (a, busy, chew), 2);
        x.gut = gut;
        take::scheme(&[x], &layers, area, days).0[0].clone()
    };
    let (small, large) = (eat(1e-4), eat(1.0));
    println!("a small gut takes {:.3e} kg of soft, {:.3e} kg of walls; a large one {:.3e} and {:.3e}", small[0], small[1], large[0], large[1]);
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
        pcore::contract::slots(&w, i, w.life.cell_at(i)).iter().map(|&(l, h)| (l, shown(&w, i, l), pcore::contract::reached(band, ph.bite_floor * len, h))).collect()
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
    let (speed, per_m) = ((ph.walk_froude * w.cfg.gravity * fauna::height(ph, len)).sqrt(), ph.c_move * (m / ph.move_ref).powf(ph.move_exp) * m);
    let (n, short, mm, days) = (10.0, 3e4, 0.018, 30.0);
    let at = |way: f64| fauna::way::fetch((n, m, speed, per_m), (short, mm, days), way, ph.dry_most);
    let (near, far) = (at(1e3), at(2e3));
    let trips = short * mm / (n * days) / (ph.dry_most * m);
    println!("{trips:.2} trips a day; 1 km: {near:?}; 2 km: {far:?}");
    assert!((near.mol - short).abs() <= 1e-9 * short && (far.work - 2.0 * near.work).abs() <= 1e-9 * far.work, "the walks' work does not go as the way: {near:?}, {far:?}");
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
    let need = (0..pcore::contract::LEVELS as i32).map(|k| 10f64.powi(k)).find(|&x| mixed(&field(x))).expect("a field of ways with some cells at the liquid and some off it");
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
        println!("{m:.2} kg: open {:.3} W; in 0, 10 g, 100 g, 1 kg, 1000 t of remains {losses:.3?} W; a shell without end {:.3} W", coat * dt, floor * dt);
        assert!((losses[0] - coat * dt).abs() <= 1e-12 * coat * dt, "with nothing lying a body loses {} W, in the open {} W", losses[0], coat * dt);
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
        println!("{m:.2} kg: a jaw of {force:.0} N cuts stems up to {:.2} mm, {:.1}% of a frame whose main stem is 0.2 m wide", d * 1e3, share * 100.0);
        assert!((widest - d).abs() <= 1e-12 * d && (share - (d / 0.2).powf(ph.thin_exp)).abs() <= 1e-12 && share > last, "{m} kg: a share {share} of the frame");
        assert_eq!(pcore::contract::cut(&w, 0.5 * d, widest), 1.0, "a frame thinner than d was not taken whole");
        last = share;
    }
}

/// The newborn mass a mother bears a unit of time over her cap, where her newborns hold the share `child` of her mass:
/// her unborn grow from nothing by dm/dt = a m^(3/4) (1 − (m/M)^(1/4)) (West, Brown and Enquist 2001), found here step
/// by step in u = (m/M)^(1/4), du/dt = a (1 − u) / (4 M^(1/4)), with a = M = 1; each burns a m^(3/4) = u³, all paid by
/// her; her cap feeds at once the litter whose greatest burning over its growth is her cap; she bears litter after
/// litter.
fn bearing(child: f64) -> f64 {
    let (end, steps) = (child.powf(0.25), 100_000);
    let (mut t, mut most) = (0.0, 0.0f64);
    for k in 0..steps {
        let u = (k as f64 + 0.5) / steps as f64 * end;
        t += 4.0 / (1.0 - u) * end / steps as f64;
        let at = (k + 1) as f64 / steps as f64 * end;
        most = most.max(at.powi(3));
    }
    child / most / t
}

/// The share of a kind's adults that bear: half, a sex ratio of 1 : 1.
const MOTHERS: f64 = 0.5;

/// The living mass, kg, that `n` adults of the starting kind of row `row` bear in a month at their cap (`bearing`, of the
/// `MOTHERS` of them; the cap: Kleiber's rest (`c_basal` + `c_muscle`) m^`upkeep_exp` at the pace of its body's temperature over the energy a kg
/// of living tissue holds and costs, `Parts::living_cost`).
fn litter(w: &World, row: usize, n: f64) -> f64 {
    let (ph, g) = (&w.cfg.phys, &TAKER_KINDS[row].genes);
    let m = fauna::adult(g);
    let p = Parts::of(&w.chem).expect("life's parts");
    let rx = &w.chem.reactions[p.burn];
    let pace = rx.arrhenius(g[KEEP] as f64) / rx.arrhenius(ph.t_cat);
    let cap = (ph.c_basal + ph.c_muscle) * m.powf(ph.upkeep_exp) * pace / p.living_cost(&w.chem, ph);
    cap * bearing(10f64.powf(g[fauna::CHILD] as f64)) * MOTHERS * n * w.cfg.days_per_month as f64
}

/// Newborns grow at the law every body grows by, and the books are kept through births and growth: a slot of adults
/// with a store over the most it keeps, on a cell of cover rich in body matter, bears in its first month the living mass
/// its adults' cap feeds litter after litter (`litter`), as newborns of `CHILD` of their mass; over the next months its
/// young grow and join its adults, every count under `N_WHOLE` is whole, and every element and the energy are kept.
#[test]
fn newborns_grow_by_the_law_of_growth_and_the_books_are_kept() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    let (row, ph) = (1, w.cfg.phys);
    let g = TAKER_KINDS[row].genes;
    let (m, child) = (fauna::adult(&g), fauna::adult(&g) * 10f64.powf(g[fauna::CHILD] as f64));
    let books = Books::now(&w);
    testkit::takers(&mut w, i, row, (MANY, 2.0 * ph.store_most * m));
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = fauna::mm(&w.chem, &p);
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let (built, law) = (f.living_of(&mm, FS), litter(&w, row, f.n[0]));
    println!("month 1: {:.1} adults bore {:.1} young, {built:.4e} kg; the law {law:.4e} kg (the share {:.4} of their cap)", f.n[0], f.n[FS], bearing(child / m));
    assert!((built - law).abs() <= 1e-6 * law, "the newborns hold {built} kg, the law of growth gives {law} kg");
    assert!((f.n[FS] - built / child).abs() <= 1e-9 * f.n[FS], "{} newborns of {built} kg at {child} kg each", f.n[FS]);
    for k in 2..=6 {
        testkit::takers_month(&mut w, i);
        let f = of(&w, i);
        println!("month {k}: {:.1} adults, {:.1} young", f.n[0], f.n[FS]);
        assert!(f.n.iter().all(|&n| n >= N_WHOLE || n.fract() == 0.0), "month {k}: a count under {N_WHOLE} not whole: {:?}", f.n);
    }
    assert!(of(&w, i).n[0] > 0.0 && of(&w, i).n[FS] > 0.0, "no adults or no young after six months");
    books.assert_kept(&w, 1e-9);
}

/// A newborn carries the store its mother holds per kg of her living mass (laws.md 3b): a slot of adults with a store at
/// the most it keeps bears young in its first month whose store per kg of living mass is its adults', within a twentieth
/// (the month's returns to the stores fill both to the most), and the books are kept.
#[test]
fn a_newborn_carries_its_mothers_store_per_kg() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    let (row, ph) = (1, w.cfg.phys);
    let m = fauna::adult(&TAKER_KINDS[row].genes);
    let books = Books::now(&w);
    testkit::takers(&mut w, i, row, (MANY, 2.0 * ph.store_most * m));
    let mm = fauna::mm(&w.chem, &Parts::of(&w.chem).expect("life's parts"));
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let per_kg = |g: usize| f.mol[g][STORE] / f.living_of(&mm, g);
    let (old, young) = (per_kg(0), per_kg(FS));
    println!("store per kg of living mass: adults {old:.4e} mol, newborns {young:.4e} mol");
    assert!(f.n[FS] > 0.0 && young > 0.0, "no young, or young with no store");
    assert!((young - old).abs() <= 0.05 * old, "the newborns hold {young} mol of store a kg, their mothers {old}");
    books.assert_kept(&w, 1e-9);
}

/// What a taker digests beyond its need builds young whatever its form (laws.md 3b): a slot of adults with no store at all,
/// on a cell of cover rich in body matter, bears the same living mass in its first month as one with a store over the most
/// it keeps (`litter`) where its members digest more than their need and their cap of growth: the work of building is paid
/// by burning body matter where the fuel it took is spent on its upkeep and its digesting; the books are kept.
#[test]
fn a_slot_with_no_store_builds_young_of_the_matter_it_takes() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    // A world whose members chew twice as fast, so that they digest more than their need and their cap of growth.
    w.cfg.phys.chew *= 2.0;
    let (row, books) = (1, Books::now(&w));
    testkit::takers(&mut w, i, row, (MANY, 0.0));
    let mm = fauna::mm(&w.chem, &Parts::of(&w.chem).expect("life's parts"));
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let (built, law) = (f.living_of(&mm, FS), litter(&w, row, f.n[0]));
    println!("{:.1} adults bore {built:.4e} kg of young; the law {law:.4e} kg", f.n[0]);
    assert!((built - law).abs() <= 1e-6 * law, "the young hold {built} kg of a slot with no store, the law of growth gives {law} kg");
    books.assert_kept(&w, 1e-9);
}

/// A taker keeps the body matter it took and neither burnt nor built in its store (laws.md 3b): of a slot that digests
/// more than its need and its growth (members that chew twice as fast), its store holds fuel at the end of the month,
/// no more than `store_most` of its living mass, and the books are kept: the reverse of growth gave back the fuel, its
/// minerals and liquid with the ground, and its work was burnt.
#[test]
fn a_surplus_of_body_matter_is_kept_in_the_store() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    w.cfg.phys.chew *= 2.0;
    let books = Books::now(&w);
    testkit::takers(&mut w, i, 1, (MANY, 0.0));
    let mm = fauna::mm(&w.chem, &Parts::of(&w.chem).expect("life's parts"));
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let (held, most) = ((0..2 * FS).map(|x| f.mol[x][STORE]).sum::<f64>(), w.cfg.phys.store_most * (0..2 * FS).map(|g| f.living_of(&mm, g)).sum::<f64>() / mm[STORE]);
    println!("the stores hold {held:.4e} mol of fuel, at most {most:.4e}");
    assert!(held > 0.0 && held <= most * (1.0 + 1e-9), "the stores hold {held} mol of fuel, the most is {most}");
    books.assert_kept(&w, 1e-9);
}

/// Digesting heats the body (laws.md 3b): two slots alike that take the same, one in a world whose digesting gives no heat
/// (`feeding_heat` 0) and one in a world where it gives the share 0.25 of the energy digested, burn more in the second, so
/// what they keep (`Fauna::net`) is less; the books are kept in both.
#[test]
fn digesting_heats_the_body() {
    let nets: Vec<f32> = [0.0, 0.25]
        .into_iter()
        .map(|feeding_heat| {
            let mut w = testkit::living(8, 12);
            let i = testkit::mild_land(&w);
            testkit::cover(&mut w, i, FED_KG);
            (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
            w.cfg.phys.feeding_heat = feeding_heat;
            let books = Books::now(&w);
            testkit::takers(&mut w, i, 1, (MANY, 0.0));
            testkit::takers_month(&mut w, i);
            books.assert_kept(&w, 1e-9);
            of(&w, i).net[0]
        })
        .collect();
    println!("what they keep a kg a month: {} with no digesting heat, {} with it", nets[0], nets[1]);
    assert!(nets[1] < nets[0], "digesting heated the body, yet it kept {} against {}", nets[1], nets[0]);
}

/// A free-living body burns the field metabolic rate of mammals in the share its tissue burns (laws.md 3b; Nagy, Girard
/// and Brown 1999; Nagy 2005): for each starting kind, its rest at its pace and its field activity together are the line
/// `c_field` m^`field_exp` a day at its pace over that at `WORK_T`, less the share `feeding_heat` its digesting makes,
/// times its tissue's share; where its rest alone passes the line it has no field activity. A body that keeps no heat
/// burns the share `c_ecto` of the line at its own pace, a body that keeps `WORK_T` the whole of it.
#[test]
fn a_free_living_body_burns_the_field_rate_in_its_tissues_share() {
    let w = testkit::small_world();
    let (ph, p) = (&w.cfg.phys, Parts::of(&w.chem).expect("life's parts"));
    let rx = &w.chem.reactions[p.burn];
    assert_eq!(fauna::tissue(ph, ph.t_cat), ph.c_ecto, "a body that keeps no more than t_cat has the tissue of the cold-bodied line");
    assert_eq!(fauna::tissue(ph, fauna::WORK_T), 1.0, "a body that keeps WORK_T has a mammal's tissue");
    assert_eq!(fauna::tissue(ph, 250.0), ph.c_ecto);
    assert!(fauna::tissue(ph, 300.0) > ph.c_ecto && fauna::tissue(ph, 300.0) < 1.0);
    for kind in TAKER_KINDS.iter().filter(|kind| kind.genes[fauna::STRENGTH] <= 0.0) {
        let (m, keep) = (fauna::adult(&kind.genes), kind.genes[KEEP] as f64);
        let tb = keep.max(ph.t_cat);
        let (pace, work) = (rx.arrhenius(tb) / rx.arrhenius(ph.t_cat), (rx.arrhenius(tb) / rx.arrhenius(fauna::WORK_T)).min(1.0));
        let tissue = fauna::tissue(ph, keep);
        let (rest, field) = (tissue * (ph.c_basal + ph.c_muscle) * m.powf(ph.upkeep_exp) * pace / DAY, tissue * fauna::field_activity(ph, m, (pace, work)));
        let line = tissue * (1.0 - ph.feeding_heat) * ph.c_field * m.powf(ph.field_exp) * work / DAY;
        println!("{}: rest {rest:.3e} W, field activity {field:.3e} W, the line {line:.3e} W: {:.2} times its rest with its digesting", kind.name, (rest + field) / (1.0 - ph.feeding_heat) / rest);
        assert!(field > 0.0, "{}: a free-living body burns more than its rest", kind.name);
        assert!((rest + field - line).abs() <= 1e-9 * line, "{}: rest and field activity make {} W, the line {line} W", kind.name, rest + field);
        assert_eq!(fauna::field_activity(ph, m, (pace, 0.0)), 0.0, "{}: no field activity where its rest passes the line", kind.name);
    }
}

/// A body works at the pace of its own temperature (laws.md 3b): of two kinds alike but for the heat they keep, one at
/// its ground's temperature and one held at `WORK_T` in a thick coat, on the same cell, the cold one takes the share
/// pace(t) / pace(`WORK_T`) of what the warm one takes, the share its upkeep is of the warm one's: being cold does
/// not multiply what it takes over what it burns. The members start with no store, so the most they can use is far over
/// what they take.
#[test]
fn a_cold_body_takes_in_the_proportion_it_burns() {
    let mut w0 = testkit::living(8, 12);
    let i = testkit::mild_land(&w0);
    testkit::cover(&mut w0, i, FED_KG);
    (w0.life.env[i][1], w0.life.env[i][3]) = (1.0, 0.0);
    let t = pcore::contract::place(&w0, i).t;
    let cover = |w: &World| pcore::cover::per_m2(w, pcore::cover::Cover::kg)[i] + pcore::cover::lying(w)[i];
    let taken = |keep: f32, coat: f32| {
        let mut w = w0.clone();
        let mut genes = TAKER_KINDS[COLD_ROW].genes;
        (genes[KEEP], genes[fauna::COAT]) = (keep, coat);
        assert!(fauna::place(&mut w, i, (genes, COLD_ROW as u32), (FEW, 0.0)));
        let before = cover(&w);
        testkit::takers_month(&mut w, i);
        before - cover(&w)
    };
    let (cold, warm) = (taken(250.0, 0.0), taken(fauna::WORK_T as f32, 2.0));
    let p = Parts::of(&w0.chem).expect("life's parts");
    let rx = &w0.chem.reactions[p.burn];
    let law = rx.arrhenius(t) / rx.arrhenius(fauna::WORK_T);
    println!("at {t:.1} K a cold body took {cold:.4e} kg/m2, a warm one {warm:.4e}: {:.4} of it; its upkeep is {law:.4} of the warm one's", cold / warm);
    assert!(warm > 0.0 && (cold / warm - law).abs() <= 1e-6 * law, "a cold body took {} of a warm one's take, its upkeep is {law} of the warm one's", cold / warm);
}

/// Kinds keep apart by the slot rule (`life::kin`): two kinds of takers far apart in the heights they search and the
/// heat they keep, placed on every land cell of a small world, 20 years with their newborns mutating every month
/// (`fauna::RANGE`, `mut_size`) and no dispersal: while they share cells no slot ever holds genes between them (every
/// slot within `APART` × `alike` steps of one of the two in every gene), and the books are kept.
#[test]
fn kinds_keep_apart_by_the_slot_rule() {
    let mut w = testkit::living(8, 12);
    let (mut low, mut high) = (TAKER_KINDS[1].genes, TAKER_KINDS[1].genes);
    (low[fauna::REACH], high[fauna::REACH], high[KEEP]) = (-1.5, -0.5, 300.0);
    let books = Books::now(&w);
    let cells: Vec<usize> = (0..w.mesh.cells().n()).filter(|&i| w.is_land(i)).collect();
    for &i in &cells {
        for (root, g) in [(0, low), (1, high)] {
            let m = fauna::adult(&g);
            assert!(fauna::place(&mut w, i, (g, root), (N_WHOLE, 0.1 * m)));
        }
    }
    let (within, mut shared) = (pcore::life::kin::APART * w.cfg.phys.alike, 0);
    for month in 0..20 * w.cfg.months_per_year {
        pcore::step(&mut w);
        for &i in &cells {
            let f = of(&w, i);
            for x in f.held() {
                let near = fauna::distance(&f.genes[x], &low).min(fauna::distance(&f.genes[x], &high));
                assert!(near <= within, "month {month}, cell {i}, slot {x}: genes {:?} lie {near} steps from both kinds", f.genes[x]);
            }
            shared += (f.held().any(|x| f.root[x] == 0) && f.held().any(|x| f.root[x] == 1)) as u32;
        }
    }
    println!("cell-months in which both kinds lived: {shared}");
    assert!(shared > 0, "the two kinds never shared a cell");
    books.assert_kept(&w, 1e-9);
}

/// The young leave (laws.md 3b): takers placed on one cell of a small world, its land fed (`FED_KG`), spread to other
/// cells by the kernel of the seeds as their young mature, and every element and the energy are kept across the cells
/// they leave and reach.
#[test]
fn the_young_leave_and_the_books_are_kept() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::dry_lands(&w).into_iter().for_each(|j| testkit::cover(&mut w, j, FED_KG));
    let books = Books::now(&w);
    testkit::takers(&mut w, i, 1, (MANY, 0.1 * fauna::adult(&TAKER_KINDS[1].genes)));
    let held = |w: &World| (0..w.mesh.cells().n()).filter(|&j| of(w, j).any()).count();
    let mut most = 1;
    for _ in 0..3 * w.cfg.months_per_year {
        pcore::step(&mut w);
        most = most.max(held(&w));
    }
    println!("cells with takers: at most {most}, at the end {}", held(&w));
    assert!(most > 1, "no young left the cell they were born in");
    books.assert_kept(&w, 1e-9);
}

/// A member takes what it eats bite by bite (laws.md 3b): the ground it clips a s is 1 / (1 / (v L) + `bite_time` / A),
/// A = (`bite_breadth` m^`bite_exp`)² its bite's area. On thin cover the take grows as the cover (twice the cover, twice
/// the take) and stays under the bites a day can clip, (T / `bite_time`) A D; a larger body clips more ground a day, as
/// its bite's area is larger.
#[test]
fn a_member_takes_what_it_eats_bite_by_bite() {
    let ph = pcore::Config::default().phys;
    let (area, days, busy, n) = (4e6, 30.0, ph.busy * DAY, 1.0);
    let clipped = |m: f64, d: f64| {
        let len = (m / ph.rho_body).cbrt();
        let speed = (ph.walk_froude * 9.81 * fauna::height(&ph, len)).sqrt();
        let bite = (ph.bite_breadth * m.powf(ph.bite_exp)).powi(2);
        let search = 1.0 / (1.0 / (speed * len) + ph.bite_time / bite);
        let chew = ph.chew * m.powf(ph.upkeep_exp) / DAY;
        let (taken, ..) = scheme(&[eater(n, (search, busy, chew), 1)], &[(d * area, 3e3)], area, days);
        (taken[0][0] / (n * days), busy / ph.bite_time * bite * d)
    };
    let thin = 1e-4;
    for m in [3.0, 400.0] {
        let ((once, most), (twice, _)) = (clipped(m, thin), clipped(m, 2.0 * thin));
        println!("{m} kg on {thin} kg/m2: {once:.4e} kg a day, its bites clip at most {most:.4e}; on twice the cover {twice:.4e}");
        assert!(once <= most && (twice / once - 2.0).abs() <= 0.01, "{m} kg: {once} kg a day against at most {most}, {twice} on twice the cover");
    }
    let (small, large) = (clipped(3.0, thin).0, clipped(400.0, thin).0);
    assert!(large > small, "a body of 400 kg clips {large} kg a day, one of 3 kg {small}");
}

/// A slot's soft part stands in its crown (`contract::crown`): of a crown from 15 to 20 m a mouth whose band ends at
/// 2 m reaches nothing, one whose band holds the crown reaches it whole and one reaching to 17.5 m half of it; a short
/// plant whose leaves fill its whole height is reached as before, and on the cover of a small world a herb's crown
/// reaches the ground (a slot with no capture area has its crown at its top).
#[test]
fn the_soft_part_stands_in_the_crown() {
    let reached = pcore::contract::reached;
    let tree = (15.0, 20.0);
    assert_eq!(reached((0.1, 2.0), 0.05, tree), 0.0, "a mouth under the crown reached its soft part");
    assert_eq!(reached((0.1, 25.0), 0.05, tree), 1.0, "a mouth over all the crown did not reach it whole");
    assert!((reached((0.1, 17.5), 0.05, tree) - 0.5).abs() < 1e-12, "a mouth up to half the crown's depth");
    let young = (0.0, 1.5);
    assert!((reached((0.1, 0.9), 0.05, young) - 0.8 / 1.5).abs() < 1e-12, "a young plant is not reached over its whole height");
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    let slots = pcore::contract::slots(&w, i, w.life.cell_at(i));
    slots.iter().for_each(|(layer, (base, top))| println!("{layer:?}: crown from {base:.3} to {top:.3} m"));
    assert!(slots.iter().any(|s| s.1 .0 == 0.0 && s.1 .1 > 0.0), "no herb's crown reaches the ground: {slots:?}");
}

/// A big kind of takers (`TAKER_KINDS[3]`, 400 kg) of the weights given, `MANY` members in cell `i` with a store, in the
/// world `w`.
fn walkers(w: &mut World, i: usize, (forage, crowd, warm): (f32, f32, f32)) {
    let mut genes = TAKER_KINDS[3].genes;
    (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (forage, crowd, warm, 0.0);
    assert!(fauna::place(w, i, (genes, 3), (MANY, 0.1 * fauna::adult(&genes))));
}

/// A dry land cell beside the mildest one (`testkit::mild_land`).
fn neighbour(w: &World) -> usize {
    let (dry, i) = (testkit::dry_lands(w), testkit::mild_land(w));
    w.mesh.cells().around(i).1.iter().map(|&j| j as usize).find(|j| dry.contains(j)).expect("dry land beside the mildest")
}

/// The living mass of the takers of cell `i`, kg.
fn kg_in(w: &World, i: usize) -> f64 {
    let (p, f) = (Parts::of(&w.chem).expect("life's parts"), of(w, i));
    let mm = fauna::mm(&w.chem, &p);
    f.held().map(|x| f.living(&mm, x)).sum()
}

/// The takers walk by what they sense (laws.md 3b, movement): a big kind in the mildest cell, beside a cell of lush
/// cover, ends its month mostly in the lush cell when it weighs forage (`FORAGE` 4), and spreads over the cells round
/// by their distance alone when all its weights are 0, the lush cell's share then no more than the cells' share of it
/// by their distance (at most a third of the mass); and the books are kept across the cells it leaves and reaches.
#[test]
fn takers_walk_toward_forage_and_the_books_are_kept() {
    let after = |weights: (f32, f32, f32)| {
        let mut w = testkit::living(8, 12);
        let (i, j) = (testkit::mild_land(&w), neighbour(&w));
        let books = Books::now(&w);
        testkit::cover(&mut w, j, LUSH_KG);
        walkers(&mut w, i, weights);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let all: f64 = (0..w.mesh.cells().n()).map(|k| kg_in(&w, k)).sum();
        // (The lots that landed are counted for the tape, each from the cell they left.)
        let landed: f64 = w.counts.taker_flows.iter().inspect(|t| assert_eq!(t.from, i as u32)).map(|t| t.members).sum();
        assert!(landed > 0.0 || w.counts.takers_moved[0] == 0.0, "{} members sent, none landed", w.counts.takers_moved[0]);
        (kg_in(&w, j) / all, kg_in(&w, i) / all, w.counts.takers_moved[0])
    };
    let ((lush, stay, sent), (spread_lush, spread_stay, spread_sent)) = (after((4.0, 0.0, 0.0)), after((0.0, 0.0, 0.0)));
    println!("weighing forage: {lush:.2} of the mass in the lush cell, {stay:.2} in its cell, {sent:.0} members sent; weighing nothing: {spread_lush:.2}, {spread_stay:.2}, {spread_sent:.0}");
    assert!(lush > 0.8, "a kind that weighs forage left {lush} of its mass in the lush cell");
    assert!(spread_lush < 0.35 && spread_stay < 0.5 && spread_sent > 0.0, "a kind that weighs nothing: {spread_lush} in the lush cell, {spread_stay} in its cell, {spread_sent} sent");
}

/// How far a kind walks is its `ROAM` gene (laws.md 3b): a 30 g kind (a spread of 17 m a month, no step to a cell 2 km
/// off is tried) keeps every member in its cell, and the same kind given the spread of a 400 kg kind (2 km) has members
/// in other cells after a month.
#[test]
fn a_small_range_keeps_a_kind_in_its_cell() {
    let cells_held = |roam: f32| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        let mut genes = TAKER_KINDS[0].genes;
        (genes[ROAM], genes[FAITH]) = (roam, 0.0);
        assert!(fauna::place(&mut w, i, (genes, 0), (MANY, 0.1 * fauna::adult(&genes))));
        pcore::step(&mut w);
        (0..w.mesh.cells().n()).filter(|&k| of(&w, k).any()).count()
    };
    let (small, large) = (cells_held(TAKER_KINDS[0].genes[ROAM]), cells_held(TAKER_KINDS[3].genes[ROAM]));
    println!("cells held after a month: {small} of the kind's own spread, {large} at the spread of a big kind");
    assert!(small == 1 && large > 1, "{small} cells held at a spread of 17 m, {large} at 2 km");
}

/// The walk is paid (laws.md 3b): a kind that has a month's upkeep and a little over in store, with no forage, burns its
/// store for the walk as for any work: the store of the takers after a month falls by `c_move` (m / `move_ref`)^`move_exp`
/// J per kg and m of the living kg m walked (`Counters::takers_moved`) over what a kg of store frees burnt, more than it
/// does where the same members stand still, to a few parts in a hundred (the wear of walkers differs a little).
#[test]
fn the_walk_is_paid_from_the_store() {
    let (w0, i) = start();
    let (t, days) = (pcore::contract::place(&w0, i).t, w0.cfg.days_per_month as f64);
    let (m, ph) = (fauna::adult(&TAKER_KINDS[COLD_ROW].genes), &w0.cfg.phys);
    let store = WALK_STORE_MONTHS * burnt_a_day(&w0, COLD_ROW, m, t) * days / per_kg(&w0);
    assert!(store <= ph.store_most * m, "a store of {store} kg is over the most a member stores");
    let month = |roam: f32| {
        let mut w = w0.clone();
        let books = Books::now(&w);
        let mut genes = TAKER_KINDS[COLD_ROW].genes;
        (genes[ROAM], genes[FAITH]) = (roam, 0.0);
        assert!(fauna::place(&mut w, i, (genes, COLD_ROW as u32), (MANY, store)));
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let kept: f64 = (0..w.mesh.cells().n()).map(|k| of(&w, k).mol.iter().map(|g| g[STORE]).sum::<f64>()).sum();
        (kept * w.chem.subs[Parts::of(&w.chem).expect("life's parts").sub[pcore::life::FUEL]].molar_mass, w.counts.takers_moved, w.counts.takers_died[pcore::life::SPENT as usize])
    };
    let ((still, none, unpaid_still), (walked, moved, unpaid_walked)) = (month(0.0), month(TAKER_KINDS[3].genes[ROAM]));
    let work = moved[1] * ph.c_move * (m / ph.move_ref).powf(ph.move_exp);
    let law = work / per_kg(&w0);
    println!("still: {still:.4e} kg of store; walked {:.3e} kg m, {work:.3e} J: {walked:.4e} kg of store, {:.4e} kg less, the law says {law:.4e}", moved[1], still - walked);
    assert!(none == [0.0; 2] && unpaid_still == 0.0 && unpaid_walked == 0.0 && moved[1] > 0.0, "{none:?} {moved:?} {unpaid_still} {unpaid_walked}");
    assert!((still - walked - law).abs() <= 0.02 * law, "the store fell by {} kg more for the walk, the law says {law}", still - walked);
}

/// A member keeps to its range by `FAITH` (laws.md 3b) while its store is full: the 400 kg kind, which spreads over a cell and its neighbours
/// in a month, sends half its members or more to other cells at `FAITH` 0, and a few in a hundred at `FAITH` 4: the
/// worth of its own cell is raised by the weight at every hop, so a cell beats it only by that much more.
#[test]
fn faith_keeps_members_in_their_range() {
    let sent = |faith: f32| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        let mut genes = TAKER_KINDS[3].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (0.0, 0.0, 0.0, faith);
        let full = w.cfg.phys.store_most * fauna::adult(&genes);
        assert!(fauna::place(&mut w, i, (genes, 3), (MANY, full)));
        pcore::step(&mut w);
        w.counts.takers_moved[0] / MANY
    };
    let (free, kept) = (sent(0.0), sent(TAKER_KINDS[3].genes[FAITH]));
    println!("share of the members sent to other cells in a month: {free:.3} at faith 0, {kept:.3} at faith {}", TAKER_KINDS[3].genes[FAITH]);
    assert!(free > 0.5 && kept < 0.1 * free, "{free} sent at faith 0, {kept} at the kind's faith");
}

/// A member that walks takes its kind's crowding with it (laws.md 3b): a lone slot, with every cell round it empty, finds
/// an empty cell as crowded as its own, so a weight on the crowd (`CROWD` -4) sends no more of its members away than no
/// weight does.
#[test]
fn a_walker_takes_its_crowd_along() {
    let sent = |crowd: f32| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        let mut genes = TAKER_KINDS[3].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (0.0, crowd, 0.0, 0.0);
        assert!(fauna::place(&mut w, i, (genes, 3), (MANY, 0.1 * fauna::adult(&genes))));
        pcore::step(&mut w);
        w.counts.takers_moved[0] / MANY
    };
    let (weighed, plain) = (sent(-4.0), sent(0.0));
    println!("share of the members sent away in a month: {weighed:.4} weighing the crowd, {plain:.4} not");
    assert!(plain > 0.5 && (weighed - plain).abs() < 1e-3 * plain, "{weighed} sent weighing the crowd, {plain} not");
}

/// The most a kind's members increase a year, e-folds, from few on rich ground: about M^-0.26 a year for a body of M kg
/// (Fenchel 1974; Hennemann 1983; the line's coefficient from memory). A mother's young cost her the growth of each from
/// nothing to the mass it feeds itself at (laws.md 3b), so her yearly young are limited by her rest, and the kinds grow
/// within a factor of three of the line, not by tens a year.
#[test]
fn few_members_on_rich_ground_grow_near_the_line_of_the_most() {
    for row in [1usize, 2, 3] {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        testkit::cover(&mut w, i, FED_KG);
        (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
        let m = fauna::adult(&TAKER_KINDS[row].genes);
        testkit::takers(&mut w, i, row, (200.0, 0.1 * m));
        let members = |w: &World| fauna::sums(w)[row][0];
        let before = members(&w);
        for _ in 0..12 {
            pcore::step(&mut w);
        }
        let grew = (members(&w) / before).ln();
        let line = m.powf(-0.26);
        println!("a kind of {m:.1} kg: {} members -> {:.0} in a year, {grew:.2} a year, the line {line:.2}", before, members(&w));
        assert!(grew > line / 3.0 && grew < 3.0 * line, "a kind of {m:.1} kg grew {grew:.2} a year, the line is {line:.2}");
    }
}

/// The row of the starting kind that takes prey and weighs 5 kg (`TAKER_KINDS`), and the rows of the kinds that are
/// its prey: a 3 kg plant-eater and a 400 kg one.
const HUNTER_ROW: usize = 5;
const SMALL_PREY_ROW: usize = 1;
const LARGE_PREY_ROW: usize = 3;
/// The living mass of prey on a m² of the cell of a test of the kill, kg: far above what a cell's cover feeds, so the
/// hunters find it at once.
const PREY_KG_M2: f64 = 1e-3;
/// The living mass of prey on a m² of the cell the hunters of a walk are drawn to, kg: its body matter and store are about
/// a third of it, over the lush cover of the test of the walk (`LUSH_KG`) by as much as the cover about it hides (laws.md 3b,
/// concealment).
const PREY_LUSH_KG: f64 = 100.0 * LUSH_KG;
/// Living mass of prey a m² that holds more than the energy a hunter digests of lush cover (`LUSH_KG`) when its gut splits no walls (a
/// fifth of the cover's contents, `Physics::chewed`) and less than what a gut that splits them digests of it.
const PREY_ENERGY_KG: f64 = 5.0;
/// Hunters of the test of the kill: members of the 5 kg kind.
const HUNTERS: f64 = 50.0;

/// A world of the kill: the mildest land cell `i` with a pond on it, `HUNTERS` of the starting kind `HUNTER_ROW` with
/// `strength` of `STRENGTH` and a store of a month, and prey of the starting kind of row `prey`, `prey_kg_m2` of living
/// mass a m² of the cell's land.
fn hunt(prey: usize, (strength, prey_kg_m2): (f32, f64)) -> (World, usize) {
    let (mut w, i) = start();
    let mut genes = TAKER_KINDS[HUNTER_ROW].genes;
    genes[fauna::STRENGTH] = strength;
    let m = fauna::adult(&genes);
    assert!(fauna::place(&mut w, i, (genes, HUNTER_ROW as u32), (HUNTERS, 0.1 * m)));
    let m_prey = fauna::adult(&TAKER_KINDS[prey].genes);
    let members = prey_kg_m2 * pcore::contract::land(&w, i) / m_prey;
    testkit::takers(&mut w, i, prey, (members, 0.1 * m_prey));
    (w, i)
}

/// What a month of `hunt` did: the members of the prey slot before and after, and the members that died eaten and of all
/// causes, the hunters' deaths among them.
fn a_hunt(prey: usize, (strength, prey_kg_m2): (f32, f64)) -> (f64, f64, f64, f64) {
    let (mut w, i) = hunt(prey, (strength, prey_kg_m2));
    let (books, before) = (Books::now(&w), of(&w, i).members(1));
    testkit::takers_month(&mut w, i);
    books.assert_kept(&w, 1e-9);
    let after = if of(&w, i).root[1] == prey as u32 { of(&w, i).members(1) } else { 0.0 };
    (before, after, w.counts.takers_died[pcore::life::TAKEN as usize], w.counts.takers_died.iter().sum())
}

/// The kills the tape holds (`Counters::taker_kills`) are the members that died eaten: one record per cell, prey group and
/// eater group, in that order, and their sum is the deaths by `TAKEN` of the month.
#[test]
fn the_kills_of_the_tape_are_the_members_that_died_eaten() {
    let (mut w, i) = hunt(SMALL_PREY_ROW, (1.0, PREY_KG_M2));
    testkit::takers_month(&mut w, i);
    let (eaten, kills) = (w.counts.takers_died[pcore::life::TAKEN as usize], &w.counts.taker_kills);
    let sum: f64 = kills.iter().map(|k| k.members).sum();
    println!("{eaten:.3} eaten, {sum:.3} in {} records", kills.len());
    assert!(eaten > 0.0 && (sum - eaten).abs() <= 1e-9 * eaten, "{sum} in the records, {eaten} died eaten");
    assert!(kills.iter().all(|k| k.cell == i as u32 && k.prey_group == 1 && k.eater_group == 0), "the records name the cell and the groups");
    assert!(kills.windows(2).all(|p| (p[0].cell, p[0].prey_group, p[0].eater_group) < (p[1].cell, p[1].prey_group, p[1].eater_group)), "one record for each cell, prey group and eater group, in order");
}

/// A record of the tape names prey the eater grips (laws.md 3b): over a few months of hunters of 5 kg with a strength of 1 (5 kg)
/// among a 3 kg kind, for every record the mass a member of its prey group, kg, is no more than the strength times the mass a
/// member of its eater group (the adults and the young of each).
#[test]
fn a_record_names_prey_the_eater_grips() {
    let (mut w, i) = hunt(SMALL_PREY_ROW, (1.0, PREY_KG_M2));
    let (p, mut seen) = (Parts::of(&w.chem).unwrap(), 0);
    for month in 0..RECORD_MONTHS {
        let (before, mm) = (of(&w, i).clone(), fauna::mm(&w.chem, &p));
        testkit::takers_month(&mut w, i);
        let (kg, grip) = (|g: usize| before.living_of(&mm, g) / before.n[g], |e: usize| before.genes[e % FS][fauna::STRENGTH] as f64 * before.living_of(&mm, e) / before.n[e]);
        for k in &w.counts.taker_kills {
            let (g, e) = (k.prey_group as usize, k.eater_group as usize);
            assert!(kg(g) <= grip(e) * (1.0 + 1e-9), "month {month}: prey group {g} of {:.3} kg a member, eater group {e} grips {:.3} kg", kg(g), grip(e));
            seen += 1;
        }
        w.counts.taker_kills.clear();
    }
    println!("{seen} records over {RECORD_MONTHS} months");
    assert!(seen > 0, "no record to check");
}
/// The months of the test of the records.
const RECORD_MONTHS: usize = 6;

/// Takers that take prey kill whole members of it (laws.md 3b, the kill): hunters of the 5 kg kind with a strength of 1
/// in a cell with a 3 kg kind take members of it, the members that die eaten are no more than the prey lost and the
/// prey's deaths of all causes are no fewer, and the books are kept; the same body with a strength below 0, none, takes none.
#[test]
fn a_hunter_kills_members_of_its_prey() {
    let ((before, after, eaten, died), (_, _, none, _)) = (a_hunt(SMALL_PREY_ROW, (1.0, PREY_KG_M2)), a_hunt(SMALL_PREY_ROW, (-0.5, PREY_KG_M2)));
    println!("{before:.0} prey; {after:.0} after a month; {eaten:.0} eaten, {died:.0} died of all causes; with no strength (-0.5) {none:.0} eaten");
    assert!(eaten > 0.0 && none == 0.0, "{eaten} eaten by hunters, {none} eaten by a body of no strength");
    assert!(after <= before - eaten + 1e-6 && after >= before - died - 1e-6, "{before} prey, {after} after, {eaten} eaten, {died} dead of all causes");
}

/// A hunter takes no prey heavier than its strength over its mass (laws.md 3b): of a body of 5 kg, a strength of 1 takes
/// a 3 kg kind but not a 400 kg kind, a strength of 0.5 (it subdues 2.5 kg) takes none of the 3 kg kind, and one of 0.7
/// (3.5 kg) takes it.
#[test]
fn a_hunter_takes_no_prey_beyond_its_strength() {
    let eaten = |prey: usize, strength: f32| a_hunt(prey, (strength, PREY_KG_M2)).2;
    let (light, heavy, weak, enough) = (eaten(SMALL_PREY_ROW, 1.0), eaten(LARGE_PREY_ROW, 1.0), eaten(SMALL_PREY_ROW, 0.5), eaten(SMALL_PREY_ROW, 0.7));
    println!("eaten: {light:.0} of a 3 kg kind, {heavy:.0} of a 400 kg kind (strength 1), {weak:.0} at 0.5, {enough:.0} at 0.7");
    assert!(light > 0.0 && heavy == 0.0 && weak == 0.0 && enough > 0.0, "{light} {heavy} {weak} {enough}");
}

/// A hunter walks to where prey is (laws.md 3b, movement): hunters of the 5 kg kind that weigh forage (`FORAGE` 4) in the
/// mildest cell, beside a cell holding a kind of prey, end the month mostly in the cell of prey; the same body with no
/// strength, which cannot take that prey, does not sense it as forage and spreads by distance alone.
#[test]
fn a_hunter_walks_toward_prey() {
    let share = |strength: f32| {
        let mut w = testkit::living(8, 12);
        let (i, j) = (testkit::mild_land(&w), neighbour(&w));
        let m_prey = fauna::adult(&TAKER_KINDS[SMALL_PREY_ROW].genes);
        let members = PREY_LUSH_KG * pcore::contract::land(&w, j) / m_prey;
        testkit::takers(&mut w, j, SMALL_PREY_ROW, (members, 0.1 * m_prey));
        let mut genes = TAKER_KINDS[HUNTER_ROW].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::STRENGTH]) = (4.0, 0.0, 0.0, 0.0, 3.3, strength);
        assert!(fauna::place(&mut w, i, (genes, HUNTER_ROW as u32), (MANY, 0.1 * fauna::adult(&genes))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let hunters = |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == HUNTER_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        let all: f64 = (0..w.mesh.cells().n()).map(hunters).sum();
        hunters(j) / all
    };
    let (strong, weak) = (share(1.0), share(0.0));
    println!("share of the hunters in the cell of prey: {strong:.2}; with no strength {weak:.2}");
    assert!(strong > 0.8 && weak < 0.4, "{strong} of the hunters in the cell of prey, {weak} of a body that cannot take it");
}

/// Two dry land cells beside the mildest one, the same way off (`Cells::dist`), and the mildest one.
fn twin_neighbours(w: &World) -> (usize, usize, usize) {
    let (dry, i) = (testkit::dry_lands(w), testkit::mild_land(w));
    let cells = w.mesh.cells();
    let (links, around) = cells.around(i);
    let near: Vec<(usize, f64)> = links.iter().zip(around).map(|(&l, &j)| (j as usize, cells.dist()[l as usize])).filter(|(j, _)| dry.contains(j)).collect();
    let pair = near.iter().enumerate().find_map(|(a, p)| near[a + 1..].iter().find(|q| (q.1 - p.1).abs() < 1e-9 * p.1).map(|q| (p.0, q.0))).expect("two dry cells the same way off the mildest");
    (i, pair.0, pair.1)
}

/// A taker fears the danger of a cell (laws.md 3b, movement): a 3 kg kind that weighs nothing else (`FORAGE`, `CROWD`,
/// `WARM`, `FAITH` 0), in the mildest cell, with a cell of hunters that could take it on one side and an equal cell of none
/// on the other, ends the month in the cell with no hunters when it fears (`FEAR` 2), and shares the two cells equally
/// when it does not (`FEAR` 0).
#[test]
fn prey_keep_away_from_predators() {
    let shares = |fear: f32| {
        let mut w = testkit::living(8, 12);
        let (i, danger, safe) = twin_neighbours(&w);
        let mut genes = TAKER_KINDS[SMALL_PREY_ROW].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::FEAR]) = (0.0, 0.0, 0.0, 0.0, 3.3, fear);
        assert!(fauna::place(&mut w, i, (genes, SMALL_PREY_ROW as u32), (MANY, 0.1 * fauna::adult(&genes))));
        let hunter = TAKER_KINDS[HUNTER_ROW].genes;
        let members = PREY_KG_M2 * pcore::contract::land(&w, danger) / fauna::adult(&hunter);
        assert!(fauna::place(&mut w, danger, (hunter, HUNTER_ROW as u32), (members, 0.1 * fauna::adult(&hunter))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let prey = |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == SMALL_PREY_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        (prey(danger), prey(safe))
    };
    let ((feared, free), (care_danger, care_safe)) = (shares(2.0), shares(0.0));
    println!("prey that fear: {feared:.0} in the cell of hunters, {free:.0} in the cell of none; with no fear {care_danger:.0} and {care_safe:.0}");
    assert!(free > 0.0 && feared < 0.05 * free, "prey that fear: {feared} in the cell of hunters, {free} in the other");
    assert!((care_danger - care_safe).abs() < 0.05 * care_safe && care_safe > 0.0, "prey that do not fear: {care_danger} and {care_safe}");
}

/// An eater takes no more than it can use (laws.md 3b, satiety): one that would digest ten times its most in a month of
/// plentiful stock takes that most (within the fall of the stock over a step), and the other eater of a layer too small
/// for both then takes more than it does beside a greedy one.
#[test]
fn an_eater_takes_no_more_than_it_can_use() {
    let (area, days, a, busy, chew, n) = (4e6, 30.0, 0.5, 43_200.0, 30.0, 20.0);
    let plenty = (0.2 * area, 3e3);
    let greedy = scheme(&[eater(n, (a, busy, chew), 1)], &[plenty], area, days).0[0][0];
    let full = || take::Eater { most: 0.1 * greedy * ENERGY / (n * days), ..eater(n, (a, busy, chew), 1) };
    let kept = scheme(&[full()], &[plenty], area, days).0[0][0];
    println!("greedy {greedy:.4e} kg; a tenth of it {:.4e} kg; the eater that can use that took {kept:.4e} kg", 0.1 * greedy);
    assert!((kept - 0.1 * greedy).abs() <= 0.01 * greedy, "an eater that can use {} kg took {kept} kg", 0.1 * greedy);
    let scarce = (0.3 * greedy, 3e3);
    let beside_greedy = scheme(&[eater(n, (a, busy, chew), 1), eater(n, (a, busy, chew), 1)], &[scarce], area, days).0[1][0];
    let beside_full = scheme(&[full(), eater(n, (a, busy, chew), 1)], &[scarce], area, days).0[1][0];
    println!("the second eater takes {beside_greedy:.4e} kg beside a greedy one, {beside_full:.4e} kg beside one that is full");
    assert!(beside_full > 1.2 * beside_greedy, "the other eater took {beside_full} kg beside a full eater, {beside_greedy} kg beside a greedy one");
}

/// Hunters with prey to spare kill what they can use and no more (laws.md 3b, satiety; no overkill): 50 hunters of the 5 kg
/// kind with a month's store, in a cell of prey, kill as many members whether the cell holds one or ten times the prey: what they
/// kill is what they use.
#[test]
fn hunters_with_prey_to_spare_kill_what_they_use() {
    let killed = |prey_kg_m2: f64| a_hunt(SMALL_PREY_ROW, (1.0, prey_kg_m2));
    let (some, more) = (killed(PREY_KG_M2), killed(10.0 * PREY_KG_M2));
    println!("prey {:.0}: {:.0} eaten; prey {:.0}: {:.0} eaten", some.0, some.2, more.0, more.2);
    assert!(some.2 > 0.0 && (more.2 - some.2).abs() <= 0.02 * some.2, "{} eaten of {:.0} prey, {} of {:.0}", some.2, some.0, more.2, more.0);
}

/// A plant-eater takes no more than it can use (laws.md 3b, satiety): a slot of the 3 kg kind with its store full, on
/// plentiful cover, in a world where its members chew four times and eight times as fast, takes the same of it (what it
/// uses), and far less than the cover holds.
#[test]
fn a_plant_eater_with_cover_to_spare_takes_what_it_uses() {
    let taken = |chew: f64| {
        let mut w = testkit::living(8, 12);
        let i = testkit::mild_land(&w);
        testkit::cover(&mut w, i, FED_KG);
        (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
        w.cfg.phys.chew *= chew;
        let m = fauna::adult(&TAKER_KINDS[1].genes);
        let store = w.cfg.phys.store_most * m;
        let books = Books::now(&w);
        testkit::takers(&mut w, i, 1, (MANY, store));
        let cover = |w: &World| pcore::cover::per_m2(w, pcore::cover::Cover::kg)[i] + pcore::cover::lying(w)[i];
        let before = cover(&w);
        testkit::takers_month(&mut w, i);
        books.assert_kept(&w, 1e-9);
        (before, before - cover(&w))
    };
    let (four, eight) = (taken(4.0), taken(8.0));
    println!("chewing 4 times as fast it took {:.4e} kg/m2 of {:.3}; 8 times as fast {:.4e} kg/m2", four.1, four.0, eight.1);
    assert!(four.1 > 0.0 && four.1 < 0.5 * four.0 && (eight.1 - four.1).abs() <= 0.02 * four.1, "took {} of {} kg/m2, then {} kg/m2", four.1, four.0, eight.1);
}

/// Cover hides prey (laws.md 3b, concealment): on the cover of a cell of ground wet through its growing season (a sward
/// about a metre tall of 7 m² of capture area to each m² of ground), a hunter that sees 4 m of open ground finds, in a month
/// of stock that is more than it can find, far fewer members of a small kind (3 kg) than it does on bare ground,
/// and of a large kind (10 t, standing over the cover) a larger share of what it finds there.
#[test]
fn cover_hides_small_prey_from_a_hunter() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    let crowns = pcore::contract::leaf_by_crown(&w, i, w.life.cell_at(i));
    // The capture area per m³ over the height of a member of mass `m` kg: where the cover hides it (`take::Prey::screen`).
    let screen = |m: f64| {
        let height = (m / w.cfg.phys.rho_body).cbrt();
        pcore::contract::leafage(&crowns, (0.0, height), 0.0) / height
    };
    let (area, days, stock) = (4e6, 30.0, 1e4);
    let found = |screen: f64| {
        let layers = take::Forage { prey: &[Some(1)], screen: &[screen], stock: &[stock], breaking: &[3e3], energy: &[ENERGY], walls: &[0.0], per_wall: 0.0, chewed: 0.0, opened: 0.5 };
        let (hunter, prey) = (take::Eater { hunt: 5.0, sight: 4.0, ..eater(1.0, (0.0, 43_200.0, 30.0), 1) }, eater(1.0, (0.0, 43_200.0, 30.0), 1));
        take::scheme(&[hunter, prey], &layers, area, days).0[0][0]
    };
    let (open, small, large) = (found(0.0), found(screen(3.0)), found(screen(1e4)));
    println!("capture area a m³: {:.1} over a 3 kg member, {:.1} over a 10 t one; found on bare ground {open:.1} kg, small {small:.2} kg, large {large:.2} kg", screen(3.0), screen(1e4));
    assert!(open > 0.0 && small < 0.1 * open, "a small kind: {small} kg found in cover, {open} kg on bare ground");
    assert!(large > 2.0 * small && large < open, "a large kind: {large} kg found in cover, a small one {small}, {open} kg on bare ground");
}

/// Prey are found only while they are out (laws.md 3b): a hunter meets the members of a prey layer at its search rate over
/// the share of their working time they are out feeding. Members that feed on a layer of cover (the second eater, over
/// 1 kg of layer 0 in 43,200 s of work) and may digest only a quarter of what they would, are out a quarter of their
/// working time, and a hunter that finds far less than the stock takes a quarter of the members it takes of the same
/// members out all the time.
#[test]
fn prey_are_found_only_while_they_are_out() {
    let (area, days) = (4e6, 30.0);
    let (stock, breaking, energy) = ([1e3, 1e4], [3e3, 3e3], [ENERGY, ENERGY]);
    let layers = take::Forage { prey: &[None, Some(1)], screen: &[0.0, 0.0], stock: &stock, breaking: &breaking, energy: &energy, walls: &[0.0, 0.0], per_wall: 0.0, chewed: 0.0, opened: 0.5 };
    let feeding = |most: f64| take::Eater { reach: vec![1.0, 0.0], most, ..eater(1.0, (1e-4, 43_200.0, 30.0), 2) };
    let hunter = || take::Eater { hunt: 0.2, sight: 4.0, reach: vec![0.0, 1.0], ..eater(1.0, (0.0, 43_200.0, 30.0), 2) };
    let all_day = take::scheme(&[hunter(), feeding(f64::INFINITY)], &layers, area, days).0;
    let a_day = all_day[1][0] * ENERGY / days;
    let quarter = take::scheme(&[hunter(), feeding(a_day / 4.0)], &layers, area, days).0;
    let (open, shy) = (all_day[0][1], quarter[0][1]);
    println!("members found {open:.3} kg out all the time, {shy:.3} kg out a quarter of it (the eater digests {:.3e} of {a_day:.3e} J a day)", quarter[1][0] * ENERGY / days);
    assert!(open > 0.0 && open < 0.1 * stock[1], "the hunter found {open} of {} kg", stock[1]);
    assert!((shy / open - 0.25).abs() < 0.02, "found {shy} kg of prey out a quarter of the time, {open} kg of prey out all of it");
}

/// The steps of a gene walk unbiased about the start, so a plant-eater (strength -0.5, none) does not creep up into a
/// grip: after 5,000 generations of 200 lines of descent few have a strength over 0 and the mean strength read from them (the most of it and 0) is small; a hunter (1.5) stays a
/// hunter.
#[test]
fn a_kind_of_no_strength_does_not_drift_into_a_grip() {
    let size = 0.063;
    let mut r = pcore::rng::Rng::new(1, 1, 1, pcore::rng::Purpose::Fauna);
    let mut descent = |kind: usize| {
        let mut lines = vec![TAKER_KINDS[kind].genes; 200];
        for _ in 0..5000 {
            lines.iter_mut().for_each(|g| *g = pcore::life::kin::mutate(g, &fauna::RANGE, size, &mut r));
        }
        lines.iter().map(|g| g[fauna::STRENGTH]).collect::<Vec<f32>>()
    };
    let (grazers, hunters) = (descent(3), descent(6));
    let strong = grazers.iter().filter(|&&s| s > 0.0).count() as f64 / grazers.len() as f64;
    let mean = grazers.iter().map(|&s| s.max(0.0) as f64).sum::<f64>() / grazers.len() as f64;
    println!("{:.1}% of the plant-eaters' lines over 0, their mean strength {mean:.4}", 100.0 * strong);
    assert!(strong < 0.05, "{strong} of the lines of a plant-eater have a strength over 0 after 5000 generations");
    assert!(mean < 0.01, "the plant-eaters' mean strength after 5000 generations is {mean}");
    assert!(hunters.iter().all(|&s| s > 0.5), "a hunter's strength after 5000 generations: {hunters:?}");
}

/// A kill takes a time (laws.md 3b, Holling 1959): a hunter that meets prey without limit (a search that finds far more than
/// it can handle) kills a member every `take::kill_time` s of its working time at most, so it takes fewer kg of the same
/// stock as the members get smaller (the time is per member, the same stock is more members), and a large hunter
/// kills more members of the same prey than a small one.
#[test]
fn a_kill_takes_a_time() {
    let ph = pcore::Config::default().phys;
    let (area, days, stock, busy) = (4e6, 30.0, 1e6, 43_200.0);
    let kills = |m_hunter: f64, m_prey: f64| {
        let kill = take::kill_time(&ph, m_hunter, m_prey) / m_prey;
        let layers = take::Forage { prey: &[Some(1)], screen: &[0.0], stock: &[stock], breaking: &[1.0], energy: &[ENERGY], walls: &[0.0], per_wall: 0.0, chewed: 0.0, opened: 0.5 };
        let hunter = take::Eater { hunt: 1e6, sight: 1e3, kill: vec![kill], ..eater(1.0, (0.0, busy, 1e9), 1) };
        take::scheme(&[hunter, eater(1.0, (0.0, busy, 30.0), 1)], &layers, area, days).0[0][0] / m_prey
    };
    let limit = |m_hunter: f64, m_prey: f64| busy * days / take::kill_time(&ph, m_hunter, m_prey);
    let (large, small) = (kills(60.0, 60.0), kills(60.0, 0.03));
    println!("a 60 kg hunter kills {large:.0} members of 60 kg, {small:.0} of 30 g in a month (at most {:.0} and {:.0})", limit(60.0, 60.0), limit(60.0, 0.03));
    for (h, p, k) in [(60.0, 60.0, large), (60.0, 0.03, small), (5.0, 3.0, kills(5.0, 3.0))] {
        assert!(k <= limit(h, p) * 1.0001 && k > 0.9 * limit(h, p), "{k} kills of {p} kg by {h} kg; the most is {}", limit(h, p));
    }
    assert!(small * 0.03 < 0.05 * large * 60.0, "{} kg of small members against {} kg of large ones", small * 0.03, large * 60.0);
    assert!(kills(60.0, 3.0) > kills(5.0, 3.0), "a large hunter kills more 3 kg members a month than a small one");
}

/// A taker senses the energy it can digest (laws.md 3b, movement): hunters of the 5 kg kind that weigh forage alone
/// (`FORAGE` 4), in the mildest cell, with lush cover in one cell beside it and prey in an equal cell the same way off, end
/// the month in the cell of prey when their guts split no walls (a kg of leaves gives them only what chewing frees, a kg of
/// prey all of it), and in the cell of cover when their guts split walls fast enough to live on it.
#[test]
fn a_hunter_walks_toward_what_it_can_digest() {
    let shares = |enzyme: f32| {
        let mut w = testkit::living(8, 12);
        let (i, lush, prey) = twin_neighbours(&w);
        testkit::cover(&mut w, lush, LUSH_KG);
        let m_prey = fauna::adult(&TAKER_KINDS[SMALL_PREY_ROW].genes);
        let members = PREY_ENERGY_KG * pcore::contract::land(&w, prey) / m_prey;
        testkit::takers(&mut w, prey, SMALL_PREY_ROW, (members, 0.1 * m_prey));
        let mut genes = TAKER_KINDS[HUNTER_ROW].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::ENZYME]) = (4.0, 0.0, 0.0, 0.0, 3.3, enzyme);
        assert!(fauna::place(&mut w, i, (genes, HUNTER_ROW as u32), (MANY, 0.1 * fauna::adult(&genes))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let hunters = |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == HUNTER_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        (hunters(prey), hunters(lush))
    };
    let ((no_gut_prey, no_gut_lush), (gut_prey, gut_lush)) = (shares(-9.0), shares(-4.0));
    println!("hunters that split no walls: {no_gut_prey:.0} in the cell of prey, {no_gut_lush:.0} in the cell of cover; with a gut that splits them {gut_prey:.0} and {gut_lush:.0}");
    assert!(no_gut_prey > 4.0 * no_gut_lush, "hunters with no gut: {no_gut_prey} in the cell of prey, {no_gut_lush} in the cell of cover");
    assert!(gut_lush > 4.0 * gut_prey, "hunters with a gut: {gut_prey} in the cell of prey, {gut_lush} in the cell of cover");
}

/// A member gives up its range as its store empties (laws.md 3b, movement; Charnov 1976): a 3 kg kind that weighs forage
/// and keeps to its range (`FAITH` 4), in the mildest cell, beside a cell of lush cover, ends the month mostly where it
/// began when its store is full, and leaves it for the cover in far greater share when its store is empty.
#[test]
fn an_empty_member_gives_up_its_range() {
    let stays = |store: f64| {
        let mut w = testkit::living(8, 12);
        let (i, lush, _) = twin_neighbours(&w);
        testkit::cover(&mut w, lush, LUSH_KG);
        let mut genes = TAKER_KINDS[SMALL_PREY_ROW].genes;
        (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::FEAR]) = (1.0, 0.0, 0.0, 4.0, 3.3, 0.0);
        assert!(fauna::place(&mut w, i, (genes, SMALL_PREY_ROW as u32), (MANY, store * fauna::adult(&genes))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let members = |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == SMALL_PREY_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        let all: f64 = (0..w.mesh.cells().n()).map(members).sum();
        members(i) / all
    };
    let (full, empty) = (stays(0.3), stays(0.0));
    println!("share of the members that stay in their cell: {full:.2} with a full store, {empty:.2} with an empty one");
    assert!(full > 0.5 && empty < 0.5 * full, "{full} of the members stay with a full store, {empty} with an empty one");
}
