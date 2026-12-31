//! The heat and the needs of a body and how kinds keep apart.

use crate::support::{eater, neighbour, of, scheme, walkers, COLD_ROW, FED_KG, FEW, LUSH_KG, MANY};
use pcore::fauna::{self, KEEP, N_WHOLE};
use pcore::life::Parts;
use pcore::units::DAY;
use pcore::World;
use worldgen::life::TAKER_KINDS;
use worldgen::testkit::{self, Books};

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
        let (rest, field) = (
            tissue * (ph.c_basal + ph.c_muscle) * m.powf(ph.upkeep_exp) * pace / DAY,
            tissue * fauna::field_activity(ph, m, (pace, work), 1.0),
        );
        let line = tissue * (1.0 - ph.feeding_heat) * ph.c_field * m.powf(ph.field_exp) * work / DAY;
        println!(
            "{}: rest {rest:.3e} W, field activity {field:.3e} W, the line {line:.3e} W: {:.2} times its rest with its digesting",
            kind.name,
            (rest + field) / (1.0 - ph.feeding_heat) / rest
        );
        assert!(field > 0.0, "{}: a free-living body burns more than its rest", kind.name);
        assert!(
            (rest + field - line).abs() <= 1e-9 * line,
            "{}: rest and field activity make {} W, the line {line} W",
            kind.name,
            rest + field
        );
        assert_eq!(fauna::field_activity(ph, m, (pace, 0.0), 1.0), 0.0, "{}: no field activity where its rest passes the line", kind.name);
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
    // (The pace of work alone: guts that take up without limit, which a cold tissue's would else cut by more.)
    w0.cfg.phys.c_intake = 1e30;
    let i = testkit::mild_land(&w0);
    testkit::cover(&mut w0, i, FED_KG);
    (w0.life.env[i][1], w0.life.env[i][3]) = (1.0, 0.0);
    let t = pcore::contract::place(&w0, i).t;
    let cover = |w: &World| pcore::cover::per_m2(w, pcore::cover::Cover::kg)[i] + pcore::cover::lying(w)[i];
    let taken = |keep: f32, coat: f32| {
        let mut w = w0.clone();
        let mut genes = TAKER_KINDS[COLD_ROW].genes;
        (genes[KEEP], genes[fauna::COAT]) = (keep, coat);
        assert!(fauna::introduce(&mut w, i, (genes, COLD_ROW as u32), (FEW, 0.0)));
        let before = cover(&w);
        testkit::takers_month(&mut w, i);
        before - cover(&w)
    };
    let (cold, warm) = (taken(250.0, 0.0), taken(fauna::WORK_T as f32, 2.0));
    let p = Parts::of(&w0.chem).expect("life's parts");
    let rx = &w0.chem.reactions[p.burn];
    let law = rx.arrhenius(t) / rx.arrhenius(fauna::WORK_T);
    println!(
        "at {t:.1} K a cold body took {cold:.4e} kg/m2, a warm one {warm:.4e}: {:.4} of it; its upkeep is {law:.4} of the warm one's",
        cold / warm
    );
    assert!(
        warm > 0.0 && (cold / warm - law).abs() <= 1e-6 * law,
        "a cold body took {} of a warm one's take, its upkeep is {law} of the warm one's",
        cold / warm
    );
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
            assert!(fauna::introduce(&mut w, i, (g, root), (N_WHOLE, 0.1 * m)));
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
        assert!(
            once <= most && (twice / once - 2.0).abs() <= 0.01,
            "{m} kg: {once} kg a day against at most {most}, {twice} on twice the cover"
        );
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
    assert!(
        spread_lush < 0.35 && spread_stay < 0.5 && spread_sent > 0.0,
        "a kind that weighs nothing: {spread_lush} in the lush cell, {spread_stay} in its cell, {spread_sent} sent"
    );
}
