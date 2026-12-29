//! Carried reserves, paid births and local intake records.
use crate::support::{of, start, FED_KG, MANY};
use pcore::fauna::{self, CARGO, COOP, FS, PRENATAL, STORE};
use pcore::life::Parts;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

/// A surplus can travel as a load. Exposed provisions lose a share to the ground before they pay upkeep.
#[test]
fn loaded_fuel_is_finite_and_spoilage_is_booked() {
    let (mut w, i) = start();
    let books = Books::now(&w);
    let mut genes = TAKER_KINDS[4].genes;
    genes[COOP] = 1.0;
    let ph = w.cfg.phys;
    let mass = fauna::adult(&genes);
    let max = (ph.store_most + ph.cargo_most) * mass;
    assert!(fauna::introduce(&mut w, i, (genes, 4), (MANY, 2.0 * max)));
    let mm = fauna::mm(&w.chem, &Parts::of(&w.chem).unwrap());
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let load = f.mol[0][CARGO] * mm[CARGO];
    assert!(load > 0.0 && load <= ph.cargo_most * f.living_of(&mm, 0) * (1.0 + 1e-12));
    assert!(f.mol[0][STORE] * mm[STORE] <= ph.store_most * f.living_of(&mm, 0) * (1.0 + 1e-12));
    let mut restored: pcore::World = bincode::deserialize(&bincode::serialize(&w).unwrap()).unwrap();
    restored.mesh = std::sync::Arc::new(pcore::World::mesh_of(&restored.map, &restored.cfg));
    pcore::contract::stands(&mut restored);
    pcore::flow::ensure(&mut restored);
    assert!(restored.counts.taker_meals.is_empty());
    assert_eq!(of(&restored, i).mol, f.mol);
    assert_eq!(of(&restored, i).genes, f.genes);
    let pond = w.life.env[i];
    for run in [&mut w, &mut restored] {
        pcore::month_start(run);
        run.life.env[i] = pond;
        run.counts.taker_meals.clear();
        testkit::takers_month(run, i);
        let [row] = run.counts.taker_meals.as_slice() else { panic!("expected one feeding group") };
        assert!(row.carried > row.spoiled && row.spoiled > 0.0);
        assert_eq!((row.plants, row.prey, row.given, row.received), (0.0, 0.0, 0.0, 0.0));
        assert!((row.unpaid - (row.due - row.reserve - row.carried + row.spoiled).max(0.0)).abs() < 1e-9 * row.due);
        books.assert_kept(run, 1e-9);
    }
    assert_eq!(of(&w, i).mol, of(&restored, i).mol);
}

/// Small groups retain the paid fraction until a full body can leave the adult group.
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
    let mm = fauna::mm(&w.chem, &Parts::of(&w.chem).unwrap());
    testkit::takers(&mut w, i, 1, (1.0, mass));
    testkit::takers_month(&mut w, i);
    let f = of(&w, i);
    let developing = pcore::life::living_kg(f.mol[0][PRENATAL], mm[PRENATAL]);
    assert!(developing > 0.0 && developing < child);
    assert_eq!(f.n[FS], 0.0);
    assert!((f.member_mass(&mm, 0) - mass).abs() < 1e-12);
    books.assert_kept(&w, 1e-9);
}

#[test]
fn maturity_and_load_limits_are_checked() {
    let mut cfg = pcore::Config::default();
    for limits in [[0.0, 0.95], [0.8, 0.8], [0.9, 0.8], [0.8, 1.0], [f64::NAN, 0.9]] {
        cfg.phys.maturity = limits;
        assert!(cfg.validate().is_err());
    }
    cfg.phys.maturity = [0.75, 0.95];
    cfg.phys.cargo_life = 0.0;
    assert!(cfg.validate().is_err());
    cfg.phys.cargo_life = pcore::units::DAY;
    cfg.phys.cargo_most = f64::INFINITY;
    assert!(cfg.validate().is_err());
}
