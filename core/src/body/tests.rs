//! The month of a situated record: what a grown body burns a day, a line over sixty years of months with books that
//! close, its parting and joining, and a record read back going on as it was.

use super::{month, needs, prepare, share_heat, Given, Intake, Lived};
use crate::fauna::group_tests::{count, world};
use crate::fauna::{adult, mm, sub, Gut, Members, BODY, CHILD, COAT, ENZYME, KEEP, MASS, NF, NG, REACH, REPAIR, STORE, STRENGTH};
use crate::life::{memory, Books, Parts, Place, Situated, Young, DEATHS, FUEL, MATTER, NP, WET_TISSUE};
use crate::mols::Mols;
use crate::units::DAY;
use crate::World;

/// The ground the records stand on, K.
const GROUND: f64 = 293.0;

/// The genes of the trial's people: the large takers of prey of the starting kinds, with a gut, a reach and a strength of
/// their own (60 kg adults that keep 311 K and bear young a quarter of their mass).
fn genes() -> [f32; NG] {
    let mut genes = worldgen::life::TAKER_KINDS[6].genes;
    (genes[ENZYME], genes[REACH], genes[STRENGTH]) = (-8.0, 0.0, 1.0);
    assert!((adult(&genes) - 60.0).abs() < 0.1 && genes[REPAIR] == 0.0 && genes[KEEP] > 310.0 && genes[MASS] > 1.7);
    genes
}

/// A grown body with half the most it stores.
fn grown(w: &World, n: f64) -> Members {
    let p = Parts::of(&w.chem).expect("life's parts");
    let mm = mm(&w.chem, &p);
    let kg = n * adult(&genes());
    let mut mol = [0.0; NF];
    mol[BODY] = kg * (1.0 - WET_TISSUE) / mm[BODY];
    mol[STORE] = 0.5 * w.cfg.phys.situated_store * kg / mm[STORE];
    Members { n, mol }
}

/// A record of `adults` grown bodies, the first of its line, at its warmth.
pub(super) fn record(w: &World, id: u64, adults: f64) -> Situated {
    let p = Parts::of(&w.chem).expect("life's parts");
    let mut g = Situated {
        id: 0,
        from: 0,
        line: 0,
        root: 6,
        genes: genes(),
        care: [1.0, 0.4],
        adults: grown(w, adults),
        young: Vec::new(),
        heat: 0.0,
        at: [1.0, 2.0],
        places: Vec::new(),
        last: None,
        lack: 0.0,
        usual: 0.0,
    };
    g.name(id);
    g.heat = g.warmth(&w.chem, &sub(&p), GROUND);
    g
}

/// What a record is given before it takes anything: its adults search half of each day.
fn given(w: &World) -> Given {
    Given { intake: Intake { hours: w.cfg.phys.busy * DAY, ..Default::default() }, cell: 0, t: GROUND, remains: 0.0, lying: 0.0 }
}

#[test]
fn a_grown_body_burns_what_foragers_of_its_size_burn() {
    let w = world();
    let g = record(&w, 1, 1.0);
    let days = w.cfg.calendar().month as f64 / DAY;
    let a_day = needs(&w, &g, &given(&w)).burn / days;
    println!("a 60 kg grown body on ground at {GROUND} K burns {:.2} MJ a day with digesting it", a_day / 1e6);
    assert!((a_day - 11.4e6).abs() <= 0.02 * 11.4e6, "{:.2} MJ a day", a_day / 1e6);
}

/// What happened in a run of months, summed.
#[derive(Default)]
struct Run {
    records: Vec<Situated>,
    books: Option<Books<0>>,
    taken: [f64; NP],
    born: Vec<u64>,
    grown: Vec<(u64, u64)>,
    lost: Vec<(u64, u64)>,
    died: [f64; DEATHS],
    member_months: f64,
    grown_months: f64,
    next: u64,
    /// The first month that ended with no member left
    gone: Option<u64>,
}

/// Each record takes 1.15 times what it must burn, in the energy of fuel and body matter as lean flesh holds them
/// (three parts in ten fuel); none in every `empty`th month.
fn live(w: &mut World, run: &mut Run, years: u64, empty: u64) {
    let p = Parts::of(&w.chem).expect("life's parts");
    let gut = Gut::of(&w.chem, &p, &w.cfg.phys);
    for _ in 0..years * w.cfg.months_per_year as u64 {
        let now = w.month();
        let mut born = Vec::new();
        for g in &mut run.records {
            let mut given = given(w);
            if empty == 0 || now % empty != empty - 1 {
                let energy = 1.15 * needs(w, g, &given).burn;
                (given.intake.took[FUEL], given.intake.took[MATTER]) = (0.3 * energy / gut.fuel(), 0.7 * energy / gut.matter());
            }
            (0..NP).for_each(|q| run.taken[q] += given.intake.took[q]);
            let (before, adults) = (g.members(), g.adults.n);
            (run.member_months, run.grown_months) = (run.member_months + before, run.grown_months + adults);
            let ready = prepare(w, g, &given);
            let mut out: Lived = month(w, g, &given, ready, 1.0, |_| 1e12, run.books.as_mut().expect("books"));
            let gone: f64 = out.died.iter().sum::<f64>() + out.left.iter().map(Situated::members).sum::<f64>();
            assert!(
                g.members().fract() == 0.0 && (g.members() - (before + out.born as f64 - gone)).abs() < 1e-9,
                "month {now}: members lost or made"
            );
            assert!(g.young.iter().all(|y| y.held.n == 1.0 && y.held.mol.iter().all(|&m| m >= 0.0)));
            let held = g.warmth(&w.chem, &sub(&p), GROUND) + out.left.iter().map(|x| x.warmth(&w.chem, &sub(&p), GROUND)).sum::<f64>();
            share_heat(w, g, &mut out.left, GROUND, held);
            (0..out.born).for_each(|_| run.born.push(now));
            run.grown.extend(out.grown.iter().map(|&b| (b, now)));
            run.lost.extend(out.lost.iter().map(|&b| (b, now)));
            run.died.iter_mut().zip(out.died).for_each(|(a, d)| *a += d);
            born.append(&mut out.left);
        }
        for mut g in born {
            run.next += 1;
            g.name(run.next);
            run.records.push(g);
        }
        if run.gone.is_none() && run.records.iter().all(|g| g.members() == 0.0) {
            run.gone = Some(now);
        }
        w.time += w.cfg.calendar().month;
    }
}

fn start(w: &World) -> Run {
    let books = Books::new(Mols::from_fn(w.chem.ns(), |_| f64::INFINITY), []);
    Run { records: vec![record(w, 1, 2.0)], books: Some(books), next: 1, ..Run::default() }
}

/// What the records hold, per substance, mol.
fn held(w: &World, run: &Run) -> Mols {
    let sub = sub(&Parts::of(&w.chem).expect("life's parts"));
    let mut all = Mols::zero(w.chem.ns());
    run.records.iter().for_each(|g| (0..NF).for_each(|q| all[sub[q]] += g.amounts()[q]));
    all
}

/// What the records held and took, with what came from outside, is what they hold now with the remains.
fn books_close(w: &World, run: &Run, before: &Mols) {
    let (p, b) = (Parts::of(&w.chem).expect("life's parts"), run.books.as_ref().expect("books"));
    let mut inside = before.clone();
    (0..NP).for_each(|q| inside[p.sub[q]] += run.taken[q]);
    (0..w.chem.ns()).for_each(|k| inside[k] += b.ext[k]);
    let mut outside = held(w, run);
    (0..w.chem.ns()).for_each(|k| outside[k] += b.dead[k]);
    let ((atoms_in, h_in), (atoms_out, h_out)) = (count(w, &inside), count(w, &outside));
    for (a, z) in atoms_in.iter().zip(&atoms_out) {
        assert!((a - z).abs() <= 1e-9 * a.abs().max(1.0), "atoms {a} and {z}");
    }
    let scale = inside.iter().zip(&w.chem.subs).map(|(m, s)| (m * s.hf).abs()).sum::<f64>();
    assert!((h_in - h_out - b.heat).abs() <= 1e-9 * scale, "enthalpy {h_in} and {h_out} + {}", b.heat);
}

/// The life history of a run of `years`, per year of twelve months.
fn report(w: &World, run: &Run, years: u64) -> String {
    let p = Parts::of(&w.chem).expect("life's parts");
    let months = w.cfg.months_per_year as f64;
    let mean = |x: &[(u64, u64)]| x.iter().map(|&(born, at)| (at - born) as f64).sum::<f64>() / x.len().max(1) as f64 / months;
    // Those born early enough to have had twenty years to grow.
    let early = |born: u64| born < (years - 20) * w.cfg.months_per_year as u64;
    let born = run.born.iter().filter(|&&b| early(b)).count();
    let up = run.grown.iter().filter(|x| early(x.0)).count();
    let dead: f64 = run.died.iter().sum();
    format!(
        "born {} (one in {:.1} years a mother, half the grown bodies), grown {:.1} years after weaning, {up} of {born} born grew up \
         ({:.0} %), a young that died was {:.1} years, {dead} died ({:?} by lack, spent, age, phase, taken..), \
         {:.0} member-years a death; no member left after month {:?}; at the end {} records of {} members, {:.1} kg",
        run.born.len(),
        run.grown_months / months / 2.0 / run.born.len() as f64,
        mean(&run.grown),
        100.0 * up as f64 / born.max(1) as f64,
        mean(&run.lost),
        run.died,
        run.member_months / months / dead.max(1.0),
        run.gone,
        run.records.len(),
        run.records.iter().map(Situated::members).sum::<f64>(),
        run.records.iter().map(|g| g.living(&mm(&w.chem, &p))).sum::<f64>(),
    )
}

#[test]
fn a_line_lives_sixty_years_of_months_and_its_books_close() {
    for empty in [0, 6] {
        let mut w = world();
        let mut run = start(&w);
        let before = held(&w, &run);
        let years = 60;
        live(&mut w, &mut run, years, empty);
        books_close(&w, &run, &before);
        println!("every {empty}th month empty: {}", report(&w, &run, years));
        // With every sixth month empty the line takes under what it burns in the mean (1.15 × 5/6), and may die out.
        assert!(empty > 0 || !run.born.is_empty() && !run.grown.is_empty(), "no young born or grown");
        // Every birth was paid: a newborn is a whole body of its matter.
        let p = Parts::of(&w.chem).expect("life's parts");
        let birth = adult(&genes()) * crate::math::dec(genes()[CHILD]) * (1.0 - WET_TISSUE) / mm(&w.chem, &p)[BODY];
        let youngest = run.records.iter().flat_map(|g| g.young.iter());
        assert!(youngest.map(|y: &Young| y.held.mol[BODY]).all(|m| m >= birth * (1.0 - 1e-9)));
    }
}

#[test]
fn a_record_parts_and_joins_and_nothing_is_lost() {
    let mut w = world();
    let p = Parts::of(&w.chem).expect("life's parts");
    let (sub, chem) = (sub(&p), w.chem.clone());
    let mut run = start(&w);
    live(&mut w, &mut run, 20, 0);
    let mut whole = record(&w, 7, 2.0);
    let small = run.records.iter().flat_map(|g| g.young.iter()).take(3).copied().collect::<Vec<_>>();
    assert_eq!(small.len(), 3, "the run made no three young");
    whole.young = small;
    whole.young.sort_by_key(|y| y.born);
    whole.heat = whole.warmth(&chem, &sub, GROUND);
    let (amounts, heat, members) = (whole.amounts(), whole.heat, whole.members());
    assert_eq!(members, 5.0);
    let close = |a: f64, b: f64| (a - b).abs() <= 1e-12 * b.abs();
    let same = |x: &Situated, amounts: [f64; NF], heat: f64, n: f64| {
        assert_eq!(x.members(), n);
        assert!((0..NF).all(|q| close(x.amounts()[q], amounts[q])), "{:?} and {amounts:?}", x.amounts());
        assert!(close(x.heat, heat), "heat {} and {heat}", x.heat);
    };

    let known = |cell: usize, month: u64| Place { at: [cell as f64, 0.0], month, worth: 1.0, ..Place::default() };
    whole.places = (0..memory::PLACES).map(|c| known(c, 5)).collect();
    let mut two = whole.part(&chem, &sub, 1, &[1]);
    assert_eq!(two.places, whole.places, "who leaves remembers what the record did");
    two.places[1] = known(1, 9);
    two.places[2] = known(30, 9);
    two.name(8);
    assert_eq!((two.members(), whole.members()), (2.0, 3.0));
    assert_eq!((two.from, two.line, two.at), (7, whole.line, whole.at));
    let back = Situated::join(whole.clone(), two.clone());
    same(&back, amounts, heat, 5.0);
    assert_eq!(back.id, 7, "the larger keeps its number");
    assert!(back.young.windows(2).all(|y| y[0].born <= y[1].born));
    let mut places = back.places.clone();
    memory::trim(&mut places, |at| at[0] as usize, 0, 0.0, (9, 12.0));
    assert_eq!(places.len(), memory::PLACES, "two that join keep no more than one record does");
    assert!(places.contains(&known(1, 9)) && !places.contains(&known(1, 5)), "of one cell the later entry");

    // One of the three is killed, and with it goes its share.
    let mut three = whole.clone();
    let killed = three.part(&chem, &sub, 0, &[0]);
    let left: [f64; NF] = std::array::from_fn(|q| amounts[q] - killed.amounts()[q]);
    let joined = Situated::join(two.clone(), three.clone());
    same(&joined, left, heat - killed.heat, 4.0);
    assert_eq!(joined.id, 7, "of two alike the lower number");
    same(&Situated::join(three, two), left, heat - killed.heat, 4.0);
}

#[test]
fn a_record_read_back_goes_on_the_same() {
    let mut w = world();
    let mut run = start(&w);
    live(&mut w, &mut run, 10, 6);
    let saved = bincode::serialize(&run.records).expect("records serialise");
    let (mut again, mut at) = (start(&w), w.clone());
    again.records = bincode::deserialize(&saved).expect("the same layout");
    assert_eq!(again.records, run.records);
    again.next = run.next;
    live(&mut w, &mut run, 10, 6);
    live(&mut at, &mut again, 10, 6);
    assert_eq!(again.records, run.records);
}

#[test]
fn a_body_put_on_other_ground_is_the_body_found_there() {
    let w = world();
    let p = Parts::of(&w.chem).expect("life's parts");
    let (g, mm) = (record(&w, 1, 2.0), mm(&w.chem, &p));
    let found = |t: f64| crate::fauna::body(&w, &p, &g.kind(&w.cfg.phys), (&g.adults, &mm), t, (1e5, 0.0, 0.0));
    let known = found(GROUND);
    for t in [200.0, 273.15, GROUND, 305.0, g.genes[KEEP] as f64, 330.0] {
        let put = known.on_ground(&w.cfg.phys, g.genes[COAT], t);
        assert_eq!(put.is_some(), t < g.genes[KEEP] as f64, "{t}");
        assert!(put.is_none_or(|b| format!("{b:?}") == format!("{:?}", found(t))), "{t}");
    }
}
