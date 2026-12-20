//! Periodic wind redistribution acts on real coarse ground without changing cell stocks.

use pcore::job::Job;
use pcore::space::{terrain::SAMPLE_DEPTH, transport::Drift};
use pcore::store::Class;
use worldgen::testkit::{self, Books};

#[test]
fn periodic_wind_moves_only_available_coarse_ground_and_rebuilds_drainage() {
    let mut base = testkit::small_world();
    let centre = testkit::inland(&base);
    testkit::flat_round(&mut base, centre);
    base.time = base.cfg.build_years * base.cfg.calendar().year;
    assert!(pcore::flow::build::due(&base));
    let seed = base.terrain.samples(base.terrain.seed, &base.map, (base.cfg.lat_south, base.cfg.lat_north));
    let samples = base.terrain_samples();
    let count = base.mesh.cells().n();
    let dry = Drift { vector_m2: [200_000.0, 0.0], gross_m2: 200_000.0, axis_m2: [200_000.0, 0.0], dry_months: 12 };
    let mut wind = base.clone();
    wind.relief.drift = vec![dry.clone(); count];
    let mut wet = base.clone();
    wet.relief.drift = vec![Drift { dry_months: 0, ..dry }; count];
    let mut still = base.clone();
    still.relief.drift = vec![Drift::default(); count];
    let books = Books::now(&wind);
    let mut build = pcore::flow::build::Rebuild::build(&mut wind);
    while build.stage() != Some("wind transport") {
        assert!(build.stage().is_some(), "periodic build has a wind transport stage");
        build.step(&mut wind);
    }
    let amounts = wind.store.amounts(Class::Ground).to_vec();
    let heat = wind.store.heat(Class::Ground).to_vec();
    build.step(&mut wind);
    assert!(wind.store.amounts(Class::Ground) == amounts, "wind transport moves no cell stock");
    assert!(wind.store.heat(Class::Ground) == heat, "wind transport moves no cell heat");
    build.run(&mut wind);
    pcore::flow::build::build(&mut wet);
    pcore::flow::build::build(&mut still);
    assert!(wind.relief.wind.some().any(|(_, d)| d.abs() > 1e-9), "eligible dry wind must move ground");
    assert!(wet.relief.wind.some().next().is_none());
    assert!(still.relief.wind.some().next().is_none());
    assert!(wind.store.amounts(Class::Ground) == wet.store.amounts(Class::Ground), "wind and wet controls have the same cell stocks");
    assert!(wind.store.amounts(Class::Ground) == still.store.amounts(Class::Ground), "wind and still controls have the same cell stocks");
    books.assert_kept(&wind, 1e-9);
    for (i, leaf) in wind.map.leaves().iter().enumerate() {
        let mut net = 0.0;
        let mut positive = 0.0;
        for f in leaf.split(SAMPLE_DEPTH) {
            let k = samples.index(&f);
            let delta = wind.relief.wind.get(k).copied().unwrap_or(0.0);
            let area = samples.area(k);
            let coarse = seed.loose[k] * pcore::soil::texture_at(&seed, &wind.terrain.makes, wind.cfg.gravity, k).coarse;
            assert!(delta >= -coarse - 1e-8, "sample {k} exhausted its coarse ground");
            assert!(wind.relief.sorted.get(k).copied().unwrap_or(0.0) >= 0.0);
            net += delta * area;
            positive += delta.max(0.0) * area;
        }
        assert!(net.abs() < 1e-8 * positive.max(1.0), "cell {i}: net volume {net}");
        assert!(positive <= 200_000.0 * wind.mesh.cells().area()[i].sqrt() + 1e-5);
    }
    let after = wind.terrain_samples();
    let unchanged = still.terrain_samples();
    assert!(after.h.iter().zip(&unchanged.h).any(|(a, b)| (a - b).abs() > 1e-9), "rebuilt terrain must contain the wind relief");
    assert!(
        after.to.iter().zip(&unchanged.to).any(|(a, b)| a != b)
            || (0..after.h.len()).any(|k| (after.slope(k) - unchanged.slope(k)).abs() > 1e-12),
        "drainage must use rebuilt ground"
    );
    assert!(wind.relief.drift.iter().all(|d| d.gross_m2 == 0.0 && d.vector_m2 == [0.0; 2] && d.axis_m2 == [0.0; 2]));
    let spent = wind.relief.wind.clone();
    wind.relief.drift = vec![Drift { vector_m2: [10.0, 0.0], gross_m2: 10.0, axis_m2: [10.0, 0.0], dry_months: 12 }; count];
    let pending = wind.relief.drift.clone();
    wind.relief.shape(0, 0.01, samples.h.len());
    pcore::flow::build::reshape(&mut wind);
    assert_eq!(wind.relief.wind, spent, "edit reshape must not spend wind");
    assert_eq!(wind.relief.drift, pending);
}
