//! The laws of a month on members held outside any slot (laws.md 3b): adults held together and young that each have
//! their own body go through their need, their digestion, their deaths, their growth and their bearing from one pot,
//! and the books close.

use super::body::{body, Body};
use super::grow::Growth;
use super::gut::{digest, Gut};
use super::month::settle;
use super::take;
use super::{adult, mm, satiety, sub, Kind, Members, Rates, BODY, CHILD, NF, NG, PRENATAL, STORE, YOUNG};
use crate::life::{Books, Parts, FUEL, MATTER, NP, WALL, WET_TISSUE};
use crate::math::dec;
use crate::mols::Mols;
use crate::rng::{Rng, Stream};
use crate::World;

/// The test world of `worldgen::testkit`, as this build of the crate reads it (the kit is built against the other).
pub(crate) fn world() -> World {
    let bytes = bincode::serialize(&worldgen::testkit::small_world()).expect("a world serialises");
    bincode::deserialize(&bytes).expect("the same layout")
}

/// What the books count of `mol` (per substance): the atoms of each element, and the enthalpy of formation, J.
pub(crate) fn count(w: &World, mol: &[f64]) -> (Vec<f64>, f64) {
    let mut atoms = vec![0.0; w.chem.subs[0].elems.len()];
    let mut enthalpy = 0.0;
    for (s, &m) in w.chem.subs.iter().zip(mol) {
        atoms.iter_mut().zip(&s.elems).for_each(|(a, &e)| *a += m * e as f64);
        enthalpy += m * s.hf;
    }
    (atoms, enthalpy)
}

#[test]
fn adults_and_single_young_live_a_month_from_one_pot_and_the_books_close() {
    let w = world();
    let p = Parts::of(&w.chem).expect("life's parts");
    let (gut, sub, mm) = (Gut::of(&w.chem, &p, &w.cfg.phys), sub(&p), mm(&w.chem, &p));
    let dt = w.cfg.calendar().month as f64;
    let mut genes: [f32; NG] = worldgen::life::TAKER_KINDS[0].genes;
    genes[YOUNG] = 0.5;
    // Members of `share` of an adult's mass each, with a tenth of it in fuel.
    let members = |n: f64, share: f64| {
        let mut mol = [0.0; NF];
        mol[BODY] = n * share * adult(&genes) * (1.0 - WET_TISSUE) / mm[BODY];
        mol[STORE] = n * share * adult(&genes) * 0.1 / mm[STORE];
        Members { n, mol }
    };
    let kind = Kind { genes, root: 0, rates: Rates::animals(&w.cfg.phys) };
    let mut adults = members(10.0, 1.0);
    adults.mol[PRENATAL] = 6.0 * dec(genes[CHILD]) * adult(&genes) * (1.0 - WET_TISSUE) / mm[PRENATAL];
    let mut young = vec![members(1.0, 0.3), members(1.0, 0.7)];
    let mut b: Books<0> = Books::new(Mols::from_fn(w.chem.ns(), |_| f64::INFINITY), []);
    let mut inside = Mols::zero(w.chem.ns());
    let add = |into: &mut Mols, m: &Members| (0..NF).for_each(|q| into[sub[q]] += m.mol[q]);
    add(&mut inside, &adults);
    young.iter().for_each(|m| add(&mut inside, m));

    // Need, a bite of twice that in fuel and matter with a little walls, digestion and deaths, each on its own members.
    let mut r = Rng::taker(1, 1, Stream::Month, 0);
    let mut liquid = 1e12;
    let (mut bodies, mut gains, mut spared) = (Vec::new(), Vec::new(), 0.0);
    for (k, m) in std::iter::once(&mut adults).chain(young.iter_mut()).enumerate() {
        let t = w.cfg.phys.t_cat;
        let each: Body = body(&w, &p, &kind, (m, &mm), t, (gut.per_wall(), 0.0, 0.0));
        let usable = satiety::usable(&w, (&p, &gut), &kind, (m, &each, k > 0));
        assert!(usable.energy > 0.0 && usable.matter > 0.0, "{usable:?}");
        let want = usable.total() * each.n * dt / crate::units::DAY;
        assert!(want > 0.0);
        let mut took = [0.0; NP];
        (took[FUEL], took[MATTER]) = (2.0 * want / gut.fuel(), want / gut.matter());
        took[WALL] = 0.1 * took[MATTER];
        (0..NP).for_each(|q| inside[p.sub[q]] += took[q]);
        let due = each.heat(0.0, 1.0) * each.n * dt;
        let got = digest(&w.chem, (&p, &gut), m, (took, &[0.0; NP], each.gut * each.n * dt, &mut liquid), due, &mut b);
        // Thirst takes three in ten of the adults.
        let lack = if k == 0 { 0.3 } else { 0.0 };
        let died = settle(&w, &p, &kind, (m, &each), (got.unpaid, lack), (&mut r, &mut b));
        assert!(k > 0 || died.iter().sum::<f64>() > 0.0, "no adult died");
        gains.push(got.gained);
        spared += got.matter;
        bodies.push(each);
    }

    // Growth and bearing from one pot.
    let growth = Growth::of(&w, (&p, &gut), kind);
    let mut pot = growth.pot(spared);
    growth.put_aside(&mut adults, gains[0], &mut pot);
    young.iter_mut().zip(&gains[1..]).for_each(|(m, &gained)| growth.put_aside(m, gained, &mut pot));
    let held = adults.n;
    let mut wanted: f64 = young.iter().zip(&bodies[1..]).map(|(m, each)| growth.wants(m, each)).sum();
    for (m, each) in young.iter_mut().zip(&bodies[1..]) {
        let kg = m.living(&mm);
        let before = growth.raise(m, each, &mut wanted, &mut pot, &mut b).expect("a young to raise");
        assert!(m.living(&mm) > kg, "a young that did not grow");
        adults.add(&growth.mature(m, before, &mut r));
    }
    young.retain(|m| m.n > 0.0);
    assert_eq!(adults.n + young.len() as f64, held + 2.0);
    let mut newborns = growth.bear(&mut adults, (&bodies[0], 1.0), &mut pot, &mut b);
    assert!(newborns.n >= 1.0 && newborns.n.fract() == 0.0, "{} newborns", newborns.n);
    let all_young = young.len() as f64 + newborns.n;
    while newborns.n > 0.0 {
        young.push(newborns.take(1.0));
    }
    let mut all: Vec<&mut Members> = std::iter::once(&mut adults).chain(young.iter_mut()).collect();
    growth.put_back(&mut [&mut all[..]], pot, &mut liquid, &mut r, &mut b);
    assert_eq!(young.len() as f64, all_young);
    assert!(young.iter().all(|m| m.n == 1.0 && m.mol[BODY] > 0.0));

    // What the members held and took, with what came from outside, is what they hold now with the remains.
    let mut outside = b.dead.clone();
    add(&mut outside, &adults);
    young.iter().for_each(|m| add(&mut outside, m));
    (0..w.chem.ns()).for_each(|k| inside[k] += b.ext[k]);
    let ((atoms_in, h_in), (atoms_out, h_out)) = (count(&w, &inside), count(&w, &outside));
    for (a, z) in atoms_in.iter().zip(&atoms_out) {
        assert!((a - z).abs() <= 1e-9 * a.abs().max(1.0), "atoms {a} and {z}");
    }
    let scale = inside.iter().zip(&w.chem.subs).map(|(m, s)| (m * s.hf).abs()).sum::<f64>();
    assert!((h_in - h_out - b.heat).abs() <= 1e-9 * scale, "enthalpy {h_in} and {h_out} + {}", b.heat);
}

/// Prey get away (laws.md 3b): a hunter of twice the `catch` sees as far and takes twice the prey that are thin on the
/// ground.
#[test]
fn twice_the_catch_takes_twice_the_thin_prey_and_sees_as_far() {
    let mut w = world();
    let p = Parts::of(&w.chem).expect("life's parts");
    let (gut, mm) = (Gut::of(&w.chem, &p, &w.cfg.phys), mm(&w.chem, &p));
    let genes: [f32; NG] = worldgen::life::TAKER_KINDS[5].genes;
    let kind = Kind { genes, root: 0, rates: Rates::animals(&w.cfg.phys) };
    let one = Members::made(1.0, (adult(&genes), 0.0), &mm);
    let mut hunted = |catch: f64| {
        w.cfg.phys.catch = catch;
        let b = body(&w, &p, &kind, (&one, &mm), w.cfg.phys.t_cat, (gut.per_wall(), 0.0, 0.0));
        let hunter = take::Eater {
            n: 1.0,
            search: 0.0,
            hunt: b.hunt,
            sight: b.sight,
            busy: b.busy,
            chew: b.chew,
            gut: f64::INFINITY,
            usable: super::Use { energy: f64::INFINITY, matter: 0.0, most: f64::INFINITY },
            reach: vec![1.0],
            kill: vec![0.0],
        };
        let prey = take::Forage {
            prey: &[Some(0)],
            screen: &[0.0],
            stock: &[10.0],
            breaking: &[1e3],
            energy: &[1e7],
            matter: &[0.0],
            walls: &[0.0],
            per_wall: 0.0,
            chewed: 1.0,
            opened: 1.0,
        };
        (take::scheme(&[hunter], &prey, 1e10, 1.0).0[0][0], b.sight)
    };
    let ((low, near), (high, far)) = (hunted(0.2), hunted(0.4));
    assert!(near == far && low > 0.0, "sight {near} and {far}, {low} kg taken");
    assert!((high / low - 2.0).abs() < 1e-3, "{low} and {high} kg taken");
}
