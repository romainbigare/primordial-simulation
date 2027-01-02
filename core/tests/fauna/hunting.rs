//! Hunters their kills and the records of them.

use crate::support::{
    a_hunt, could, eater, hunt, neighbour, of, scheme, twin_neighbours, ENERGY, HUNTER_ROW, LUSH_KG, MANY, PREY_KG_M2, SMALL_PREY_ROW,
};
use pcore::body;
use pcore::fauna::{self, take, CROWD, FAITH, FORAGE, FS, ROAM, WARM};
use pcore::life::{Parts, WALL};
use pcore::store::Class;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

const LARGE_PREY_ROW: usize = 3;

/// The living mass of prey on a m² of the cell the hunters of a walk are drawn to, kg: its body matter and store are about
/// a third of it, over the lush cover of the test of the walk (`LUSH_KG`) by as much as the cover about it hides (laws.md 3b,
/// concealment).
const PREY_LUSH_KG: f64 = 100.0 * LUSH_KG;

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
    assert!(
        kills.iter().all(|k| k.cell == i as u32 && k.prey_group == 1 && k.eater_group == 0),
        "the records name the cell and the groups"
    );
    assert!(
        kills.windows(2).all(|p| (p[0].cell, p[0].prey_group, p[0].eater_group) < (p[1].cell, p[1].prey_group, p[1].eater_group)),
        "one record for each cell, prey group and eater group, in order"
    );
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
        let (kg, grip) = (
            |g: usize| before.groups[g].living(&mm) / before.groups[g].n,
            |e: usize| before.genes[e % FS][fauna::STRENGTH] as f64 * before.groups[e].living(&mm) / before.groups[e].n,
        );
        for k in &w.counts.taker_kills {
            let (g, e) = (k.prey_group as usize, k.eater_group as usize);
            assert!(
                kg(g) <= grip(e) * (1.0 + 1e-9),
                "month {month}: prey group {g} of {:.3} kg a member, eater group {e} grips {:.3} kg",
                kg(g),
                grip(e)
            );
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
    let ((before, after, eaten, died), (_, _, none, _)) =
        (a_hunt(SMALL_PREY_ROW, (1.0, PREY_KG_M2)), a_hunt(SMALL_PREY_ROW, (-0.5, PREY_KG_M2)));
    println!("{before:.0} prey; {after:.0} after a month; {eaten:.0} eaten, {died:.0} died of all causes; with no strength (-0.5) {none:.0} eaten");
    assert!(eaten > 0.0 && none == 0.0, "{eaten} eaten by hunters, {none} eaten by a body of no strength");
    assert!(
        after <= before - eaten + 1e-6 && after >= before - died - 1e-6,
        "{before} prey, {after} after, {eaten} eaten, {died} dead of all causes"
    );
}

/// A hunter takes no prey heavier than its strength over its mass (laws.md 3b): of a body of 5 kg, a strength of 1 takes
/// a 3 kg kind but not a 400 kg kind, a strength of 0.5 (it subdues 2.5 kg) takes none of the 3 kg kind, and one of 0.7
/// (3.5 kg) takes it.
#[test]
fn a_hunter_takes_no_prey_beyond_its_strength() {
    let eaten = |prey: usize, strength: f32| a_hunt(prey, (strength, PREY_KG_M2)).2;
    let (light, heavy, weak, enough) =
        (eaten(SMALL_PREY_ROW, 1.0), eaten(LARGE_PREY_ROW, 1.0), eaten(SMALL_PREY_ROW, 0.5), eaten(SMALL_PREY_ROW, 0.7));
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
        assert!(fauna::introduce(&mut w, i, (genes, HUNTER_ROW as u32), (MANY, 0.1 * fauna::adult(&genes))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let hunters =
            |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == HUNTER_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        let all: f64 = (0..w.mesh.cells().n()).map(hunters).sum();
        hunters(j) / all
    };
    let (strong, weak) = (share(1.0), share(0.0));
    println!("share of the hunters in the cell of prey: {strong:.2}; with no strength {weak:.2}");
    assert!(strong > 0.8 && weak < 0.4, "{strong} of the hunters in the cell of prey, {weak} of a body that cannot take it");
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
        assert!(fauna::introduce(&mut w, i, (genes, SMALL_PREY_ROW as u32), (MANY, 0.1 * fauna::adult(&genes))));
        let hunter = TAKER_KINDS[HUNTER_ROW].genes;
        let members = PREY_KG_M2 * pcore::contract::land(&w, danger) / fauna::adult(&hunter);
        assert!(fauna::introduce(&mut w, danger, (hunter, HUNTER_ROW as u32), (members, 0.1 * fauna::adult(&hunter))));
        let books = Books::now(&w);
        pcore::step(&mut w);
        books.assert_kept(&w, 1e-9);
        let prey =
            |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == SMALL_PREY_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
        (prey(danger), prey(safe))
    };
    let ((feared, free), (care_danger, care_safe)) = (shares(2.0), shares(0.0));
    println!("prey that fear: {feared:.0} in the cell of hunters, {free:.0} in the cell of none; with no fear {care_danger:.0} and {care_safe:.0}");
    assert!(free > 0.0 && feared < 0.05 * free, "prey that fear: {feared} in the cell of hunters, {free} in the other");
    assert!((care_danger - care_safe).abs() < 0.05 * care_safe && care_safe > 0.0, "prey that do not fear: {care_danger} and {care_safe}");
}

/// Situated bodies that take prey are a danger as hunting takers are (laws.md 3b, movement): the 3 kg kind of
/// `prey_keep_away_from_predators`, fearing, with a cell that holds a record of 20 adults on one side and an equal cell
/// of none on the other, ends the month in the cell with no record.
#[test]
fn an_animal_keeps_away_from_situated_bodies_that_take_prey() {
    let mut w = testkit::living(8, 12);
    let (i, danger, safe) = twin_neighbours(&w);
    let mut genes = TAKER_KINDS[SMALL_PREY_ROW].genes;
    (genes[FORAGE], genes[CROWD], genes[WARM], genes[FAITH], genes[ROAM], genes[fauna::FEAR]) = (0.0, 0.0, 0.0, 0.0, 3.3, 2.0);
    assert!(fauna::introduce(&mut w, i, (genes, SMALL_PREY_ROW as u32), (100.0 * MANY, 0.1 * fauna::adult(&genes))));
    let mut hunting = TAKER_KINDS[6].genes;
    (hunting[fauna::STRENGTH], hunting[ROAM]) = (1.0, -3.0);
    let [west, north, east, south] = w.map.bounds(danger);
    let each = body::Each { kg: fauna::adult(&hunting), store: 0.0 };
    let at = [(west + east) / 2.0, (north + south) / 2.0];
    let record = body::Newcomers { at, genes: hunting, care: [1.0, 0.4], root: 6, adults: (20, each), young: &[] };
    assert!(body::introduce(&mut w, &record).is_some());
    let books = Books::now(&w);
    pcore::step(&mut w);
    books.assert_kept(&w, 1e-9);
    let prey =
        |k: usize| of(&w, k).held().filter(|&x| of(&w, k).root[x] == SMALL_PREY_ROW as u32).map(|x| of(&w, k).members(x)).sum::<f64>();
    let (near, free) = (prey(danger), prey(safe));
    assert!(free > 0.0 && near < 0.05 * free, "{near} in the cell of the record, {free} in the other");
}

/// An eater takes no more than it can use (laws.md 3b, satiety): one that would digest ten times its most in a month of
/// plentiful stock takes that most (within the fall of the stock over a step), and the other eater of a layer too small
/// for both then takes more than it does beside a greedy one.
#[test]
fn an_eater_takes_no_more_than_it_can_use() {
    let (area, days, a, busy, chew, n) = (4e6, 30.0, 0.5, 43_200.0, 30.0, 20.0);
    let plenty = (0.2 * area, 3e3);
    let greedy = scheme(&[eater(n, (a, busy, chew), 1)], &[plenty], area, days).0[0][0];
    let full = || take::Eater { usable: could(0.1 * greedy * ENERGY / (n * days)), ..eater(n, (a, busy, chew), 1) };
    let kept = scheme(&[full()], &[plenty], area, days).0[0][0];
    println!("greedy {greedy:.4e} kg; a tenth of it {:.4e} kg; the eater that can use that took {kept:.4e} kg", 0.1 * greedy);
    assert!((kept - 0.1 * greedy).abs() <= 0.01 * greedy, "an eater that can use {} kg took {kept} kg", 0.1 * greedy);
    let scarce = (0.3 * greedy, 3e3);
    let beside_greedy = scheme(&[eater(n, (a, busy, chew), 1), eater(n, (a, busy, chew), 1)], &[scarce], area, days).0[1][0];
    let beside_full = scheme(&[full(), eater(n, (a, busy, chew), 1)], &[scarce], area, days).0[1][0];
    println!("the second eater takes {beside_greedy:.4e} kg beside a greedy one, {beside_full:.4e} kg beside one that is full");
    assert!(
        beside_full > 1.2 * beside_greedy,
        "the other eater took {beside_full} kg beside a full eater, {beside_greedy} kg beside a greedy one"
    );
}

/// Prey that ate in the month it is killed in (laws.md 3b, the kill): what the dead had taken lies with the remains, and
/// elements and energy are kept, where some of a group die and where all do.
#[test]
fn a_kill_of_prey_that_ate_keeps_the_books() {
    let (w, i) = hunt(SMALL_PREY_ROW, (1.0, PREY_KG_M2));
    let one = fauna::adult(&TAKER_KINDS[SMALL_PREY_ROW].genes) / pcore::contract::land(&w, i);
    // (Three prey are few enough that the hunters take every one of them.)
    for (prey_kg_m2, all) in [(PREY_KG_M2, false), (3.0 * one, true)] {
        let (mut w, i) = hunt(SMALL_PREY_ROW, (1.0, prey_kg_m2));
        testkit::cover(&mut w, i, 0.15);
        // The walls of cell `i`, on its ground and in its life, mol.
        let walls = |w: &World| {
            let p = Parts::of(&w.chem).unwrap();
            let k = p.sub[WALL];
            let life: f64 = w.life.cell_at(i).amounts(&p).filter(|x| x.0 == k).map(|x| x.1).sum();
            (w.store.amounts(Class::Ground)[k * w.mesh.cells().n() + i], life)
        };
        let (books, before) = (Books::now(&w), walls(&w));
        testkit::takers_month(&mut w, i);
        // (Where every prey dies no gut splits a wall: what was bitten off the cover is on the ground.)
        let after = walls(&w);
        let bitten = before.1 - after.1;
        assert!(bitten > 0.0, "no wall bitten");
        assert!(
            !all || (after.0 - before.0 - bitten).abs() < 1e-6 * bitten,
            "{} of {bitten} mol of wall on the ground",
            after.0 - before.0
        );
        let prey = w.counts.taker_meals.iter().find(|m| m.root == SMALL_PREY_ROW as u32 && !m.young).expect("the prey's month");
        let killed = prey.deaths[pcore::life::TAKEN as usize];
        assert!(prey.plants > 0.0 && killed > 0.0, "{} kg eaten, {killed} killed", prey.plants);
        assert_eq!(prey.members == 0.0, all, "{} prey left of {}", prey.members, prey.members + killed);
        books.assert_kept(&w, 1e-9);
    }
}
