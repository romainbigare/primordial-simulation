//! Newborns, the prenatal matter they are built of, the store they carry, and maturing.

use crate::support::{of, FED_KG, MANY};
use pcore::fauna::{self, FS, KEEP, N_WHOLE, PRENATAL, STORE};
use pcore::life::Parts;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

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
    let newborn = f.groups[FS].living(&mm);
    let (built, law) = (newborn + pcore::life::living_kg(f.groups[0].mol[PRENATAL], mm[PRENATAL]), litter(&w, row, f.groups[0].n));
    println!(
        "month 1: {:.1} adults bore {:.1} young, {built:.4e} kg; the law {law:.4e} kg (the share {:.4} of their cap)",
        f.groups[0].n,
        f.groups[FS].n,
        bearing(child / m)
    );
    assert!((built - law).abs() <= 1e-6 * law, "the newborns hold {built} kg, the law of growth gives {law} kg");
    assert!(
        (f.groups[FS].n - newborn / child).abs() <= 1e-9 * f.groups[FS].n,
        "{} newborns of {built} kg at {child} kg each",
        f.groups[FS].n
    );
    for k in 2..=6 {
        testkit::takers_month(&mut w, i);
        let f = of(&w, i);
        println!("month {k}: {:.1} adults, {:.1} young", f.groups[0].n, f.groups[FS].n);
        assert!(
            f.groups.iter().all(|m| m.n >= N_WHOLE || m.n.fract() == 0.0),
            "month {k}: a count under {N_WHOLE} not whole: {:?}",
            f.groups
        );
    }
    assert!(of(&w, i).groups[0].n > 0.0 && of(&w, i).groups[FS].n > 0.0, "no adults or no young after six months");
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
    let per_kg = |g: usize| f.groups[g].mol[STORE] / f.groups[g].living(&mm);
    let (old, young) = (per_kg(0), per_kg(FS));
    println!("store per kg of living mass: adults {old:.4e} mol, newborns {young:.4e} mol");
    assert!(f.groups[FS].n > 0.0 && young > 0.0, "no young, or young with no store");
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
    let (built, law) =
        (f.groups[FS].living(&mm) + pcore::life::living_kg(f.groups[0].mol[PRENATAL], mm[PRENATAL]), litter(&w, row, f.groups[0].n));
    println!("{:.1} adults bore {built:.4e} kg of young; the law {law:.4e} kg", f.groups[0].n);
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
    let (held, most) = (
        (0..2 * FS).map(|x| f.groups[x].mol[STORE]).sum::<f64>(),
        w.cfg.phys.store_most * (0..2 * FS).map(|g| f.groups[g].living(&mm)).sum::<f64>() / mm[STORE],
    );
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

/// A mother holds the matter of a young she has not finished (laws.md 3b): a lone adult's first month builds less than a
/// newborn, none is born and her own mass stays; a world saved then and read back goes on as the one that was not; the
/// books are kept in both.
#[test]
fn a_fraction_of_a_birth_stays_with_the_adult() {
    let mut w = testkit::living(8, 12);
    let i = testkit::mild_land(&w);
    testkit::cover(&mut w, i, FED_KG);
    (w.life.env[i][1], w.life.env[i][3]) = (1.0, 0.0);
    let books = Books::now(&w);
    let genes = TAKER_KINDS[1].genes;
    let mass = fauna::adult(&genes);
    let child = mass * 10f64.powf(genes[fauna::CHILD] as f64);
    let mm = fauna::mm(&w.chem, &Parts::of(&w.chem).expect("life's parts"));
    testkit::takers(&mut w, i, 1, (1.0, mass));
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let developing = pcore::life::living_kg(f.groups[0].mol[PRENATAL], mm[PRENATAL]);
    assert!(developing > 0.0 && developing < child);
    assert_eq!(f.groups[FS].n, 0.0);
    assert!((f.groups[0].member_mass(&mm) - mass).abs() < 1e-12);
    books.assert_kept(&w, 1e-9);
    let mut restored: World = bincode::deserialize(&bincode::serialize(&w).expect("save")).expect("read back");
    restored.mesh = std::sync::Arc::new(World::mesh_of(&restored.map, &restored.cfg));
    pcore::contract::stands(&mut restored);
    pcore::flow::ensure(&mut restored);
    let pond = w.life.env[i];
    for run in [&mut w, &mut restored] {
        pcore::month_start(run);
        run.life.env[i] = pond;
        testkit::takers_month(run, i);
        books.assert_kept(run, 1e-9);
    }
    assert_eq!(of(&w, i).groups.map(|g| g.mol), of(&restored, i).groups.map(|g| g.mol));
}

/// The band of maturing masses (`Physics::maturity`) must rise strictly between nothing and an adult's mass.
#[test]
fn maturity_limits_are_checked() {
    let mut cfg = pcore::Config::default();
    for limits in [[0.0, 0.95], [0.8, 0.8], [0.9, 0.8], [0.8, 1.0], [f64::NAN, 0.9]] {
        cfg.phys.maturity = limits;
        assert!(cfg.validate().is_err(), "{limits:?}");
    }
    cfg.phys.maturity = [0.75, 0.95];
    assert!(cfg.validate().is_ok());
}
