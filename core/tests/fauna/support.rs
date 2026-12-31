//! What the tests of this file share.

use pcore::fauna::{self, take, Fauna, CROWD, FAITH, FORAGE, KEEP, REPAIR, WARM};
use pcore::life::Parts;
use pcore::units::DAY;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// The row of the starting kind that keeps no heat of its own (`TAKER_KINDS`).
pub(crate) const COLD_ROW: usize = 4;

/// Members of the slot the law of the store is read on: real counts (over `N_WHOLE`).
pub(crate) const MANY: f64 = 1000.0;

/// Members so few that what they take leaves the cover as it was, to within a millionth of what they take.
pub(crate) const FEW: f64 = 0.01;

/// The light-eaters placed beside a walker's cell, kg per m²: far more than the cover round it, so its forage is the
/// most of the cells it may step to.
pub(crate) const LUSH_KG: f64 = 5.0;

/// The light-eaters placed on the cell of a test that feeds takers, kg per m² (`testkit::cover`): the cover of a cell
/// of ground wet through its growing season; the test world's mildest cell is dry for months and holds far less.
pub(crate) const FED_KG: f64 = 1.0;

/// A small world with no life after a month, and its mildest dry land cell, a pond standing on it (a metre: liquid for
/// any thirst) and no snow: takers there find nothing to take.
pub(crate) fn start() -> (World, usize) {
    let mut w = testkit::small_world();
    let i = testkit::mild_land(&w);
    w.life.env[i][1] = 1.0;
    w.life.env[i][3] = 0.0;
    (w, i)
}

/// The takers of cell `i`.
pub(crate) fn of(w: &World, i: usize) -> &Fauna {
    &w.life.cell_at(i).fauna
}

/// The energy a member of the starting kind of row `row` burns in a day on ground at `t` K, finding nothing, by the
/// law of upkeep, the walk and the heat, J, its living mass `m` kg: at rest Kleiber's (`c_basal` + `c_muscle`)
/// m^`upkeep_exp` in its tissue's share (`fauna::tissue`) and its gut's capacity (`c_capacity` of the fuel it could free), at the pace of its burning at its
/// body's temperature, times its repair factor, and the field activity
/// (`fauna::field_activity`, in its tissue's share, less the walk's power); the walk of its day range over its working
/// time (`fauna::day_range`, at `c_move` (m / `move_ref`)^`move_exp` J per kg and m); no less than its coat loses to
/// colder ground.
pub(crate) fn burnt_a_day(w: &World, row: usize, m: f64, t: f64) -> f64 {
    let (ph, g, chem) = (&w.cfg.phys, &TAKER_KINDS[row].genes, &w.chem);
    let p = Parts::of(chem).expect("life's parts");
    let rx = &chem.reactions[p.burn];
    let tb = (g[KEEP] as f64).max(t);
    let pace = rx.arrhenius(tb) / rx.arrhenius(ph.t_cat);
    let rest = rest_a_day(w, row, m, t);
    let work = (rx.arrhenius(tb) / rx.arrhenius(fauna::WORK_T)).min(1.0);
    let tissue = fauna::tissue(ph, g[KEEP] as f64);
    let walking = fauna::day_range(ph, m) / (ph.busy * DAY) * work;
    let walk = walking * ph.busy * DAY * ph.c_move * (m / ph.move_ref).powf(ph.move_exp) * m;
    let field = (tissue * fauna::field_activity(ph, m, (pace, work), 1.0) * DAY - walk).max(0.0);
    let coat = ph.meeh * m.powf(2.0 / 3.0) / (ph.r_air + g[fauna::COAT] as f64 * ph.r_coat);
    (rest + field + walk).max(coat * (g[KEEP] as f64 - t).max(0.0) * DAY)
}

/// The energy a member of row `row` of the kinds, of living mass `m` kg, spends a day at rest on ground at `t` K, J:
/// Kleiber's (`c_basal` + `c_muscle`) m^`upkeep_exp` and its gut's capacity (`c_capacity` of the fuel it could free), at
/// the pace of its burning at its body's temperature, times its repair factor; the energy its wear counts.
pub(crate) fn rest_a_day(w: &World, row: usize, m: f64, t: f64) -> f64 {
    let (ph, g, chem) = (&w.cfg.phys, &TAKER_KINDS[row].genes, &w.chem);
    let p = Parts::of(chem).expect("life's parts");
    let rx = &chem.reactions[p.burn];
    let pace = rx.arrhenius((g[KEEP] as f64).max(t)) / rx.arrhenius(ph.t_cat);
    let makes = |v: &[(u16, u16)], k: usize| v.iter().any(|q| q.0 as usize == p.sub[k]);
    let split = chem
        .reactions
        .iter()
        .find(|r| makes(&r.inputs, pcore::life::WALL) && makes(&r.outputs, pcore::life::FUEL))
        .expect("walls split into fuel");
    let fuel_a_wall = split.outputs.iter().find(|q| q.0 as usize == p.sub[pcore::life::FUEL]).map_or(0.0, |q| q.1 as f64)
        * per_kg(w)
        * chem.subs[p.sub[pcore::life::FUEL]].molar_mass;
    let gut = ph.c_capacity * 10f64.powf(g[fauna::ENZYME] as f64) * m * fuel_a_wall * DAY;
    ((ph.c_basal + ph.c_muscle) * m.powf(ph.upkeep_exp) * fauna::tissue(ph, g[KEEP] as f64) + gut) * pace * ph.repair(g[REPAIR] as f64)
}

/// The energy a kg of the takers' store frees when burnt, J.
pub(crate) fn per_kg(w: &World) -> f64 {
    let p = Parts::of(&w.chem).expect("life's parts");
    let rx = &w.chem.reactions[p.burn];
    let per = rx.inputs.iter().find(|q| q.0 as usize == p.sub[pcore::life::FUEL]).map_or(1.0, |q| q.1 as f64);
    -w.chem.dh(p.burn) / per / w.chem.subs[p.sub[pcore::life::FUEL]].molar_mass
}

/// The energy a kg of a layer of the scheme's tests gives, J: layers alike in it are taken by their handling alone.
pub(crate) const ENERGY: f64 = 1e6;

/// The scheme's take of `eaters` over `days` days of layers `(stock kg, breaking J a kg)` that each hold `ENERGY` J a kg
/// and no walls.
pub(crate) fn scheme(eaters: &[take::Eater], layers: &[(f64, f64)], area: f64, days: f64) -> (Vec<Vec<f64>>, Vec<f64>, Vec<f64>) {
    let (stock, breaking): (Vec<f64>, Vec<f64>) = layers.iter().cloned().unzip();
    let (energy, walls) = (vec![ENERGY; layers.len()], vec![0.0; layers.len()]);
    take::scheme(
        eaters,
        &take::Forage {
            prey: &vec![None; stock.len()],
            screen: &vec![0.0; stock.len()],
            stock: &stock,
            breaking: &breaking,
            energy: &energy,
            matter: &vec![0.0; stock.len()],
            walls: &walls,
            per_wall: 0.0,
            chewed: 0.0,
            opened: 0.5,
        },
        area,
        days,
    )
}

/// A use of `energy` J a day and no body matter, of a gut with no limit.
pub(crate) fn could(energy: f64) -> fauna::Use {
    fauna::Use { energy, matter: 0.0, most: f64::INFINITY }
}

/// Members `n` of one eater of the scheme, searching `search` m²/s for `busy` s a day, chewing at `chew` W, reaching
/// all of `layers` layers.
pub(crate) fn eater(n: f64, (search, busy, chew): (f64, f64, f64), layers: usize) -> take::Eater {
    take::Eater {
        n,
        search,
        hunt: 0.0,
        sight: 0.0,
        busy,
        chew,
        gut: 0.0,
        usable: could(f64::INFINITY),
        reach: vec![1.0; layers],
        kill: vec![0.0; layers],
    }
}

/// A big kind of takers (`TAKER_KINDS[3]`, 400 kg) of the weights given, `MANY` members in cell `i` with a store, in the
/// world `w`.
pub(crate) fn walkers(w: &mut World, i: usize, (forage, crowd, warm): (f32, f32, f32)) {
    let mut genes = TAKER_KINDS[3].genes;
    (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH]) = (forage, crowd, warm, 0.0);
    assert!(fauna::introduce(w, i, (genes, 3), (MANY, 0.1 * fauna::adult(&genes))));
}

/// A dry land cell beside the mildest one (`testkit::mild_land`).
pub(crate) fn neighbour(w: &World) -> usize {
    let (dry, i) = (testkit::dry_lands(w), testkit::mild_land(w));
    w.mesh.cells().around(i).1.iter().map(|&j| j as usize).find(|j| dry.contains(j)).expect("dry land beside the mildest")
}

/// The row of the starting kind that takes prey and weighs 5 kg (`TAKER_KINDS`), and the rows of the kinds that are
/// its prey: a 3 kg plant-eater and a 400 kg one.
pub(crate) const HUNTER_ROW: usize = 5;

pub(crate) const SMALL_PREY_ROW: usize = 1;

/// The living mass of prey on a m² of the cell of a test of the kill, kg: far above what a cell's cover feeds, so the
/// hunters find it at once.
pub(crate) const PREY_KG_M2: f64 = 1e-3;

/// Hunters of the test of the kill: members of the 5 kg kind.
pub(crate) const HUNTERS: f64 = 50.0;

/// A world of the kill: the mildest land cell `i` with a pond on it, `HUNTERS` of the starting kind `HUNTER_ROW` with
/// `strength` of `STRENGTH` and a store of a month, and prey of the starting kind of row `prey`, `prey_kg_m2` of living
/// mass a m² of the cell's land.
pub(crate) fn hunt(prey: usize, (strength, prey_kg_m2): (f32, f64)) -> (World, usize) {
    let (mut w, i) = start();
    let mut genes = TAKER_KINDS[HUNTER_ROW].genes;
    genes[fauna::STRENGTH] = strength;
    let m = fauna::adult(&genes);
    assert!(fauna::introduce(&mut w, i, (genes, HUNTER_ROW as u32), (HUNTERS, 0.1 * m)));
    let m_prey = fauna::adult(&TAKER_KINDS[prey].genes);
    let members = prey_kg_m2 * pcore::contract::land(&w, i) / m_prey;
    testkit::takers(&mut w, i, prey, (members, 0.1 * m_prey));
    (w, i)
}

/// What a month of `hunt` did: the members of the prey slot before and after, and the members that died eaten and of all
/// causes, the hunters' deaths among them.
pub(crate) fn a_hunt(prey: usize, (strength, prey_kg_m2): (f32, f64)) -> (f64, f64, f64, f64) {
    let (mut w, i) = hunt(prey, (strength, prey_kg_m2));
    let (books, before) = (Books::now(&w), of(&w, i).members(1));
    testkit::takers_month(&mut w, i);
    books.assert_kept(&w, 1e-9);
    let after = if of(&w, i).root[1] == prey as u32 { of(&w, i).members(1) } else { 0.0 };
    (before, after, w.counts.takers_died[pcore::life::TAKEN as usize], w.counts.takers_died.iter().sum())
}

/// Two dry land cells beside the mildest one, the same way off (`Cells::dist`), and the mildest one.
pub(crate) fn twin_neighbours(w: &World) -> (usize, usize, usize) {
    let (dry, i) = (testkit::dry_lands(w), testkit::mild_land(w));
    let cells = w.mesh.cells();
    let (links, around) = cells.around(i);
    let near: Vec<(usize, f64)> =
        links.iter().zip(around).map(|(&l, &j)| (j as usize, cells.dist()[l as usize])).filter(|(j, _)| dry.contains(j)).collect();
    let pair = near
        .iter()
        .enumerate()
        .find_map(|(a, p)| near[a + 1..].iter().find(|q| (q.1 - p.1).abs() < 1e-9 * p.1).map(|q| (p.0, q.0)))
        .expect("two dry cells the same way off the mildest");
    (i, pair.0, pair.1)
}
