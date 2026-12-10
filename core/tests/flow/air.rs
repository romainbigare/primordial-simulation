//! Heat and gas spread through the air and the ground.

use crate::support::{pair, pour, DT};
use pcore::chem::Phase;
use pcore::store::{Class, Node};
use pcore::units::DAY;
use pcore::{World, AIR};
use worldgen::testkit::{hold_ground, loose_volume as loose, set_amount, Books, LIQUID};

/// Heat spreads sideways through flat, even ground as diffusion does: on the bed of one land cell everywhere with no
/// loose ground, a hot spot keeps its excess heat while its variance grows by 2 D t along each axis, D = k / (rho c) of
/// the bed (backward Euler on an open lattice gives just that growth at any step length).
#[test]
fn a_hot_spot_spreads_through_the_ground_at_its_diffusivity() {
    let mut w = worldgen::testkit::squares(3, 16, 16);
    let (n, ns, g) = (w.mesh.cells().n(), w.chem.ns(), w.map.clone());
    let land = (0..n).find(|&i| w.surface_z(i) > 0.0).expect("land");
    let (mut cp, mut vol, mut kv) = (0.0, 0.0, 0.0);
    for k in 0..ns {
        let (b, v) = (w.store.amounts(Class::Bed)[k * n + land], w.chem.molar_volume(k, Phase::Solid));
        (cp, vol, kv) = (cp + b * w.chem.subs[k].cp, vol + b * v, kv + b * v * w.chem.subs[k].conductivity);
        for i in 0..n {
            set_amount(&mut w, Node::new(Class::Bed, i), k, b);
            set_amount(&mut w, Node::ground(i), k, 0.0);
        }
    }
    let mid = g.idx(g.w / 2, g.h / 2);
    for i in 0..n {
        hold_ground(&mut w, i, if i == mid { 310.0 } else { 300.0 });
    }
    w.scratch = Default::default();
    let (books, base, hot) = (Books::now(&w), w.energy_ground(0, 300.0), w.store.heat(Class::Ground)[mid] - w.energy_ground(0, 300.0));
    // Spread to a standard deviation of one cell, in ten steps (the edges, 7 cells off, then reflect almost nothing).
    let d = kv / cp;
    let t = g.side * g.side / (2.0 * d);
    (0..10).for_each(|_| worldgen::testkit::creep(&mut w, t / 10.0));
    let (mx, my) = g.xy(mid);
    let (mut sum, mut var) = (0.0, [0.0; 2]);
    for i in 0..n {
        let ((x, y), q) = (g.xy(i), w.store.heat(Class::Ground)[i] - base);
        sum += q;
        for (v, c) in var.iter_mut().zip([x as f64 - mx as f64, y as f64 - my as f64]) {
            *v += q * (c * g.side).powi(2);
        }
    }
    println!(
        "diffusivity {d:.2e} m2/s over {:.0} years: variance {:.6} and {:.6} of 2 D t",
        t / DAY / 365.0,
        var[0] / sum / (2.0 * d * t),
        var[1] / sum / (2.0 * d * t)
    );
    assert!((sum / hot - 1.0).abs() < 1e-9, "excess heat {sum} of {hot}");
    assert!(var.iter().all(|v| (v / sum / (2.0 * d * t) - 1.0).abs() < 1e-4), "variance {var:?} of {}", 2.0 * d * t * sum);
    books.assert_within(&w, 1e-9, 1e-9);
}

/// Heat crosses the border between cells of two sizes by the border's width over the distance across it: on even bed
/// everywhere with no loose ground, ground warmer to the east at a fixed rate (as much heat flows into each cell as
/// out) stays so in the cells away from the map's edges, in squares, in cells of 2 x 2 squares and across their
/// borders, while cells that read a square's width or the distance between centres would not. An even temperature
/// stays even.
#[test]
fn heat_crosses_the_border_between_cells_of_two_sizes_by_its_width() {
    const GRAD: f64 = 1e-3;
    // Squares from the north edge of the map to the south between cells of 2 x 2 squares: their borders run north to
    // south, across the warming.
    let island = worldgen::terrain::island(24, 16);
    let (scale, square) = (island.scale, island.square_depth());
    let map = island.by_blocks(|bx, _| if (8..16).contains(&(bx * scale)) { square } else { square - 1 });
    let mut w = worldgen::terrain::new_map(3, map.clone());
    let (n, ns, area) = (w.mesh.cells().n(), w.chem.ns(), w.mesh.cells().area().to_vec());
    let land = (0..n).find(|&i| w.surface_z(i) > 0.0 && area[i] == map.side * map.side).expect("land");
    // Per m² of the bed: heat capacity, volume, and volume times conductivity.
    let (mut cp, mut vol, mut kv) = (0.0, 0.0, 0.0);
    for k in 0..ns {
        let (b, v) = (w.store.amounts(Class::Bed)[k * n + land] / area[land], w.chem.molar_volume(k, Phase::Solid));
        (cp, vol, kv) = (cp + b * w.chem.subs[k].cp, vol + b * v, kv + b * v * w.chem.subs[k].conductivity);
        for (i, &a) in area.iter().enumerate() {
            set_amount(&mut w, Node::new(Class::Bed, i), k, b * a);
            set_amount(&mut w, Node::ground(i), k, 0.0);
        }
    }
    // A step short against the time heat takes to cross a square, and the heat that crosses a side in it, J.
    let x = |w: &World, i: usize| w.mesh.cells().centre()[i][0];
    let dt = 0.01 * map.side * map.side * cp / kv;
    let side_heat = kv / vol * w.cfg.skin_m * map.side * GRAD * dt;
    let away = |w: &World, i: usize| (4.0 * map.side..=20.0 * map.side).contains(&x(w, i));
    for even in [true, false] {
        for i in 0..n {
            let t = 300.0 + if even { 0.0 } else { GRAD * x(&w, i) };
            hold_ground(&mut w, i, t);
        }
        w.scratch = Default::default();
        let (books, before) = (Books::now(&w), w.store.heat(Class::Ground).to_vec());
        worldgen::testkit::creep(&mut w, dt);
        let off = (0..n).filter(|&i| even || away(&w, i)).map(|i| (w.store.heat(Class::Ground)[i] - before[i]).abs()).fold(0.0, f64::max);
        println!("even {even}: the most any cell changed, {:.3e} of the heat across a side", off / side_heat);
        assert!(off <= 1e-6 * side_heat, "a cell changed by {off:.3e} J, against {side_heat:.3e} J across a side");
        books.assert_within(&w, 1e-9, 1e-9);
    }
}

/// More heat-absorbing gas keeps warming the ground: under 240 W/m² of sunlight, with the air following the ground by
/// the lapse rate, the balance at optical depth 17 in every band is clearly warmer than at 9 (one slab at the air's
/// mean temperature would give both the same).
#[test]
fn more_gas_warms_with_no_ceiling() {
    let (chem, _) = worldgen::chemistry0();
    let ground = |x: f64| {
        let heat = pcore::flow::Heat::of([(x, 7600.0); pcore::chem::HEAT_BANDS], (0.0, 7600.0), (0.0065, 1e4), 1.0);
        let (mut lo, mut hi) = (150.0, 500.0);
        for _ in 0..60 {
            let t: f64 = (lo + hi) / 2.0;
            let up = (1.0 - heat.absorbs(&chem, t)) * pcore::units::SIGMA * t.powi(4) + heat.glow(&chem, t, pcore::flow::UP)[0];
            (lo, hi) = if up > 240.0 { (lo, t) } else { (t, hi) };
        }
        lo
    };
    let (t1, t9, t17) = (ground(1.5), ground(9.0), ground(17.0));
    assert!(t9 > t1 + 20.0 && t17 > t9 + 3.0, "{t1} {t9} {t17}");
}

/// The most soluble gas of the air dissolves in the liquid of the deepest node toward Henry's share (here with a fast
/// liquid side, so within an exchange), and part of it comes out when the ground is warmed by 20 K (a fifth at balance;
/// all of it, as the low basin mixes in a month); matter and energy are kept.
#[test]
fn gas_dissolves_and_comes_out_when_warmed() {
    let (_, init) = worldgen::chemistry0();
    let mut w = worldgen::testkit::squares(3, 16, 16);
    w.cfg.dissolve = 1.0;
    let (n, na, c) = (w.mesh.cells().n(), w.mesh.level(AIR).n(), &w.chem);
    let k = init
        .air
        .iter()
        .map(|p| p.0)
        .filter(|&k| c.subs[k].boil < 250.0)
        .max_by(|&a, &b| c.subs[a].solubility.total_cmp(&c.subs[b].solubility))
        .unwrap();
    let i = (0..n)
        .max_by(|&a, &b| w.store.amounts(Class::Ground)[LIQUID * n + a].total_cmp(&w.store.amounts(Class::Ground)[LIQUID * n + b]))
        .unwrap();
    let books = Books::now(&w);
    (0..4).for_each(|_| worldgen::testkit::flow_step(&mut w, DT));
    // Dissolved per mol of liquid, against Henry's share under the gas's share of the reference pressure.
    let held = |w: &World| w.store.amounts(Class::Ground)[k * n + i] / w.store.amounts(Class::Ground)[LIQUID * n + i];
    let j = w.mesh.up(i, 0, AIR);
    let x = w.store.amounts(Class::Air)[k * na + j] / (0..w.chem.ns()).map(|q| w.store.amounts(Class::Air)[q * na + j]).sum::<f64>();
    let (h1, want) = (held(&w), w.chem.henry(k, w.t_ground(i), x * pcore::units::P_REF));
    assert!(h1 > 0.5 * want && h1 < 2.0 * want, "{h1} dissolved per mol, Henry's share {want}");
    for c in 0..n {
        let t = w.t_ground(c) + 20.0;
        hold_ground(&mut w, c, t);
    }
    (0..4).for_each(|_| worldgen::testkit::flow_step(&mut w, DT));
    assert!(held(&w) < 0.9 * h1, "{} dissolved per mol after warming, {h1} before", held(&w));
    books.assert_within(&w, 1e-9, 1e-9);
}

/// The pore space of a cell is the porosity times the volume of its loose solids; the liquid in it does not stand:
/// what stands on the cell (`flow::means`, as Flow's state of the world now has it) is only the liquid over it.
#[test]
fn pore_space_is_the_porosity_times_the_loose_solids() {
    let (mut w, (i, _)) = worldgen::testkit::island_with(3, pair);
    let (por, area) = (w.pores(i).porosity, w.mesh.cells().area()[i]);
    let pores = por * loose(&w, i);
    // The loose layer of the generated land is what the wear left (`Samples::loose`), the top `skin_m` of it at most,
    // its porosity of it pores.
    let (lat, skin) = ((w.cfg.lat_south, w.cfg.lat_north), w.cfg.skin_m);
    let start = w.terrain.over(w.terrain.seed, &w.map, w.map.leaves()[i], lat, |s, k| s.loose[k].min(skin));
    assert!((pores / area / (por * start) - 1.0).abs() < 0.05, "{} m of pore depth under {start} m of loose ground", pores / area);
    let depth = |w: &mut World| {
        pcore::flow::state(w, true);
        pcore::flow::means(w, &[i]).expect("Flow's state")[0].stands
    };
    assert_eq!(depth(&mut w), 0.0);
    pour(&mut w, i, 0.5 * pores);
    assert_eq!(depth(&mut w), 0.0, "liquid that fits in the pores does not stand");
    pour(&mut w, i, pores);
    let stands = depth(&mut w) * area;
    assert!((stands / (0.5 * pores) - 1.0).abs() < 1e-6, "{stands} m³ stands, {} over the pores", 0.5 * pores);
}
