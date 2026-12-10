//! Liquid in the pores of the ground and what runs off.

use crate::support::{liquid_m3, pair, pour, store_m3, LIQUID_STEP};
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::units::DAY;
use pcore::World;
use worldgen::testkit::{loose_volume as loose, set_amount, set_heat, Books, LIQUID};

/// On flat ground liquid soaks in up to the pores and stays (a sheet runs off where the ground has none), and only what
/// is over them runs off (on uneven ground its hollows fill first, and run off sooner). Every cell has a loam's pores.
/// Matter and energy are kept.
#[test]
fn liquid_soaks_into_the_pores_and_only_the_rest_runs_off() {
    let (mut base, (i, _)) = worldgen::testkit::island_with(3, pair);
    worldgen::testkit::set_loam(&mut base);
    let run = |porosity: f64, share: f64| {
        let mut w = base.clone();
        worldgen::testkit::set_pores(&mut w, |p| p.porosity = porosity);
        worldgen::testkit::flatten(&mut w, i);
        let pores = 0.4 * loose(&w, i);
        pour(&mut w, i, share * pores);
        let books = Books::now(&w);
        let v0 = liquid_m3(&w, i);
        worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
        books.assert_within(&w, 1e-9, 1e-9);
        (liquid_m3(&w, i) / v0, liquid_m3(&w, i) / pores)
    };
    // Half the pores' volume: it all stays (but for what the open air takes); with no pores the same sheet runs off.
    let (kept, _) = run(0.4, 0.5);
    let (kept_bare, _) = run(0.0, 0.5);
    assert!(kept > 0.7, "the ground kept {kept} of its liquid");
    assert!(kept_bare < 0.1, "with no pores {kept_bare} of it stayed");
    // Twice the pores' volume: the rest ran off, and the pores keep their field capacity (`Pores::field`) as the rest
    // sinks.
    let ((_, full), field) = (run(0.4, 2.0), base.pores(i).field);
    assert!(
        full < 1.05 && full > field - 0.05,
        "the ground holds {full} of its pore volume after the excess ran off, field capacity {field}"
    );
}

/// Months from a world's start to its summer.
const SUMMER_MONTHS: usize = 5;

/// Liquid moves once a month, at its start: the sink into the bed's store after each of the air's steps, then the rest
/// of the liquid. Liquid poured on a slope (four times what the pores hold, more over field capacity than the store has
/// room for) after a month's start stays on the ground, the store unchanged, until the next month: then the store under
/// it gains (and gives its neighbours their share of it) and the rest runs off.
#[test]
fn liquid_sinks_into_the_bed_and_runs_off_once_a_month() {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    // Into the summer, so the poured liquid stays liquid.
    (0..SUMMER_MONTHS).for_each(|_| pcore::step(&mut w));
    pcore::day_with_month_at_start(&mut w);
    let (i, _) = pair(&w).expect("two warm land cells in the summer");
    let (p, soil) = (w.cfg.phys, *w.pores(i));
    let (pores, full) = (soil.porosity * loose(&w, i), p.bed_porosity * p.bed_depth * w.mesh.cells().area()[i]);
    pour(&mut w, i, 4.0 * pores);
    let (v0, d0) = (liquid_m3(&w, i), store_m3(&w, i));
    assert!(
        v0 - soil.field * pores > full - d0,
        "more over field capacity ({}) than the store's room ({})",
        v0 - soil.field * pores,
        full - d0
    );
    (1..w.cfg.days_per_month).for_each(|_| pcore::day_with_month_at_start(&mut w));
    assert_eq!((liquid_m3(&w, i), store_m3(&w, i)), (v0, d0), "nothing moves inside the month");
    pcore::day_with_month_at_start(&mut w);
    let d = store_m3(&w, i);
    println!("the store {d0:.4e} -> {d:.4e} m³ (room {:.4e}), the ground {v0:.4e} -> {:.4e} m³", full - d0, liquid_m3(&w, i));
    assert!(d > d0, "the store gains: {d0} -> {d} m³");
    assert!(liquid_m3(&w, i) < 0.5 * v0, "{} of {v0} m³ stayed after the month's liquid", liquid_m3(&w, i));
}

/// Darcy: the pore liquid of a cell flows to a neighbour whose liquid table is lower, at the conductivity x the slope x
/// the thickness it fills x the width, in the time: what the neighbour gains against the same world with none poured in
/// the cell (its other neighbours may hold the starting liquid). The flow goes with the conductivity, with the liquid
/// table's slope and with the thickness; pores under their field capacity give none; matter and energy are kept. Every
/// cell has a loam's pores (field capacity 0.64 of them).
#[test]
fn pore_liquid_flows_down_the_liquid_table_at_darcys_rate() {
    // One liquid step with the liquid of cell `i` filling the share `share` of its pores and `j` dry: what `j` gained,
    // m³, the drop of the liquid table and the thickness that carries the flow.
    let (base, (i, j)) = worldgen::testkit::island_with(3, pair);
    let gained = |seep: f64, share: f64| {
        let mut w = base.clone();
        worldgen::testkit::set_pores(&mut w, |p| *p = pcore::soil::Pores { seep, ..worldgen::testkit::loam() });
        // (No evaporation, which would lower the liquid table before the liquid flows, no rain, which would fill the dry
        // cell's pores, no channels inside the cell, and a full store under `i`, so none of its liquid sinks before it
        // flows.)
        (w.cfg.evap, w.cfg.rain_time, w.cfg.phys.hill) = (0.0, f64::INFINITY, 1e15);
        let (p, mv) = (w.cfg.phys, w.chem.molar_volume(LIQUID, Phase::Liquid));
        let full = p.bed_porosity * p.bed_depth * w.mesh.cells().area()[i] / mv;
        set_amount(&mut w, Node::new(Class::Deep, i), LIQUID, full);
        let warm = full * (w.chem.subs[LIQUID].cp * 290.0 + w.chem.subs[LIQUID].lf);
        set_heat(&mut w, Node::new(Class::Deep, i), warm);
        let pores = w.pores(i).porosity * loose(&w, i);
        pour(&mut w, i, share * pores);
        let books = Books::now(&w);
        worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
        books.assert_within(&w, 1e-9, 1e-9);
        let (area, depth) = (w.mesh.cells().area()[0], loose(&w, i) / w.mesh.cells().area()[0]);
        // The liquid table of `i` stood at its bottom plus the depth the liquid fills; `j` was dry on its own bottom.
        let (bi, bj) = (w.surface_z(i) - depth, w.surface_z(j) - loose(&w, j) / area);
        let ti = bi + share * depth;
        (liquid_m3(&w, j), ti - bj, ti - bi.max(bj))
    };
    let unpoured = |seep: f64| gained(seep, 0.0).0;
    let (some, dh, b) = gained(1e-6, 0.8);
    let (none, none10) = (unpoured(1e-6), unpoured(1e-5));
    let want = 1e-6 * b * dh * LIQUID_STEP;
    println!("slope {dh:.2} m over one cell, thickness {b:.3} m: Darcy {want:.3} m³, gained {:.3} m³", some - none);
    assert!(dh > 0.0 && b > 0.0, "the table of the wet cell is higher: {dh} {b}");
    assert!(((some - none) / want - 1.0).abs() < 0.05, "gained {} m³, Darcy says {want}", some - none);
    // Ten times the conductivity, ten times the flow.
    let (more, ..) = gained(1e-5, 0.8);
    assert!(((more - none10) / (some - none) / 10.0 - 1.0).abs() < 0.05, "x10 gave x{}", (more - none10) / (some - none));
    // More liquid, a thicker flow: the thickness that carries it, and the slope, are bigger.
    let (full, dh2, b2) = gained(1e-6, 0.95);
    let want2 = 1e-6 * b2 * dh2 * LIQUID_STEP;
    assert!(b2 > b && dh2 > dh);
    assert!(((full - none) / want2 - 1.0).abs() < 0.05, "gained {} m³, Darcy says {want2}", full - none);
    // Under field capacity the ground holds its pore liquid against gravity.
    let (held, ..) = gained(1e-6, 0.5);
    assert_eq!(held, none, "under field capacity the pores gave {} m³", held - none);
}

/// Darcy's law across a 2 km cell moves under 0.02% of its pores a year (`Pores::seep`, a metre of ground, a slope of
/// 1 in 1,000), but the liquid drains inside the cell to its channels, `hill` from the divides: a full store of the bed on a
/// sloping cell loses a share 1 - exp(-`bed_seep` x slope x time / (`bed_porosity` x `hill`)) of it in a step, which runs
/// off (it does not stay in the cell); under deep standing liquid (no slope) it loses none that way. Every cell has a
/// loam's pores.
#[test]
fn liquid_drains_inside_a_cell_to_its_channels() {
    let (mut base, (hi, _)) = worldgen::testkit::island_with(3, pair);
    worldgen::testkit::set_loam(&mut base);
    let mut w0 = base.clone();
    pcore::flow::state(&mut w0, true);
    let (n, area, p) = (w0.mesh.cells().n(), w0.mesh.cells().area()[0], w0.cfg.phys);
    let year = w0.days_per_year() as f64 * DAY;
    let soil = w0.pores(hi);
    assert!(soil.seep * w0.map.side * 1e-3 * year / (soil.porosity * area) < 2e-4);
    let mv = w0.chem.molar_volume(LIQUID, Phase::Liquid);
    let full = p.bed_porosity * p.bed_depth * area;
    let stands = |w: &World, i: usize| w.surface_z(i) + pcore::contract::env_of(w, i)[1];
    // The slope of the steepest way down (`Level::steepest`) to the neighbours lower by more than `still`, as the sweep
    // reads it.
    let slope = |w: &World, i: usize| {
        let cells = w.mesh.cells();
        let drop = |k: usize| Some(stands(w, i) - stands(w, cells.around(i).1[k] as usize)).filter(|&d| d > p.still);
        cells.steepest(i, drop).map_or(0.0, |way| way.0)
    };
    // One liquid step with the store of `i` full and warm, with channels `hill` apart: the store and the ground liquid
    // after. (No pore liquid sinks into the stores, a conductivity of 0, so the neighbours' stores do not change with
    // `hill`.)
    let run = |i: usize, hill: f64| {
        let mut w = base.clone();
        (w.cfg.evap, w.cfg.phys.hill) = (0.0, hill);
        worldgen::testkit::set_pores(&mut w, |p| p.seep = 0.0);
        let e = full / mv * (w.chem.subs[LIQUID].cp * 290.0 + w.chem.subs[LIQUID].lf);
        set_amount(&mut w, Node::new(Class::Deep, i), LIQUID, full / mv);
        set_heat(&mut w, Node::new(Class::Deep, i), e);
        let books = Books::now(&w);
        worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
        books.assert_kept(&w, 1e-9);
        (w.store.amounts(Class::Deep)[LIQUID * n + i] * mv, liquid_m3(&w, i))
    };
    let s = slope(&w0, hi);
    let want = full * -(-p.bed_seep * s * LIQUID_STEP / (p.bed_porosity * p.hill)).exp_m1();
    // The control: channels so far apart that none drain. What it loses is Darcy's flow across the cell, which goes
    // with what the store holds after the channels took their share.
    let ((d1, g1), (d0, g0)) = (run(hi, p.hill), run(hi, 1e15));
    let drained = full - d1 / (d0 / full);
    println!("slope {s:.3}: {drained:.0} m³ drained to the channels, the law says {want:.0}; Darcy across the cell {:.0}", full - d0);
    assert!(s > 1e-3 && (drained / want - 1.0).abs() < 0.02, "drained {drained} m³, want {want}");
    assert!(g1 - g0 < 0.05 * want, "{} m³ stayed in the cell", g1 - g0);
    // Under the deep liquid, level with its neighbours: nothing drains to channels.
    let under = (0..n).find(|&i| pcore::contract::env_of(&w0, i)[1] > 20.0 && slope(&w0, i) == 0.0).expect("a cell under deep liquid");
    let ((d1, _), (d0, _)) = (run(under, p.hill), run(under, 1e15));
    assert!((d1 - d0).abs() <= 1e-9 * d0, "{d1} against {d0}");
}

/// Drainage (`flow::drain`): liquid over the share `Pores::field` of the pores sinks into the bed's store, no more than
/// it holds (`bed_porosity` x `bed_depth`) nor its conductivity a second; a full store on a high cell passes its liquid
/// down the slope, and none overfills. Every cell has a loam's pores (field capacity 0.64 of them). Matter and energy
/// are kept.
#[test]
fn liquid_over_field_capacity_drains_into_the_bed_and_flows_down() {
    let (mut w, (hi, lo)) = worldgen::testkit::island_with(3, pair);
    worldgen::testkit::set_loam(&mut w);
    let (n, area, p, field) = (w.mesh.cells().n(), w.mesh.cells().area()[0], w.cfg.phys, w.pores(hi).field);
    let (pores, full, mv) =
        (w.pores(hi).porosity * loose(&w, hi), p.bed_porosity * p.bed_depth * area, w.chem.molar_volume(LIQUID, Phase::Liquid));
    // No rain: what sinks is only the liquid poured.
    (w.cfg.evap, w.cfg.rain_time) = (0.0, f64::INFINITY);
    pour(&mut w, hi, 0.9 * pores);
    let books = Books::now(&w);
    worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
    let deep = |w: &World, i: usize| w.store.amounts(Class::Deep)[LIQUID * n + i] * mv;
    // Down: what is over the field capacity, 0.26 of the pores (0.9 - 0.64), less what Darcy's flow took sideways.
    assert!(
        deep(&w, hi) > 0.1 * pores && deep(&w, hi) <= ((0.9 - field) * pores).min(full) * 1.000001,
        "{} m³ sank of {pores} m³ of pores",
        deep(&w, hi)
    );
    assert!(liquid_m3(&w, hi) >= 0.95 * field * pores, "the loose ground kept {} of {pores} m³", liquid_m3(&w, hi));
    books.assert_kept(&w, 1e-9);
    // Across: the high cell's store, full and warm, drains to its neighbours; the low one's never holds more than it can.
    let e = full / mv * (w.chem.subs[LIQUID].cp * 290.0 + w.chem.subs[LIQUID].lf);
    set_amount(&mut w, Node::new(Class::Deep, hi), LIQUID, full / mv);
    set_heat(&mut w, Node::new(Class::Deep, hi), e);
    let books = Books::now(&w);
    for _ in 0..20 {
        worldgen::testkit::flow_step(&mut w, LIQUID_STEP);
        assert!(deep(&w, lo) <= full * 1.000001, "the low cell's store overfilled");
    }
    assert!(deep(&w, hi) < 0.9 * full, "the full store on the high cell did not drain: {} of {full} m³", deep(&w, hi));
    books.assert_kept(&w, 1e-9);
}
