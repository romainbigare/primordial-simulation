//! The planet's air for an island that stands in it (laws.md 1.6, `pcore::flow::Planet`): a strip of the planet from
//! pole to pole, `COLUMNS` air blocks round, all of it low open ground, run by the laws from its starting state for
//! `YEARS` years, the air of its last year by row and month (`planet`). It reads only chemistry 0, the default laws and
//! its own seed, so one table serves every island: the build holds it (`table`, written by `ew planet`), and a test
//! holds it to the strip run again, bit for bit.

use crate::chemistry::chemistry0;
use crate::start::build_on;
use crate::terrain::{makes_of, AIR_SCALE};
use pcore::chem::Chemistry;
use pcore::flow::Planet;
use pcore::space::cells::{window, Rule};
use pcore::space::square::Square;
use pcore::space::terrain::Terrain;
use pcore::units::R_GAS;
use pcore::{Config, World};
use std::f64::consts::PI;

/// Squares of the strip from pole to pole: rows of air blocks of 5° of latitude.
const ROWS: usize = 144;
/// Air blocks round the strip, each one cell: the fewest a globe's row may have.
const COLUMNS: usize = 3;
/// The rise at which the strip's ground stands at 0 m: above any rise of the noise (`space::terrain::rise`, under 1),
/// so all of it is low open ground.
const ALL_LOW: f64 = 1.0;
/// Years the strip runs: its last is the table's. An island of 32 x 32 on the band 20° to 65° feels a table of 20
/// years within 0.2 K in every row.
const YEARS: u64 = 10;
/// The seed of the strip's terrain: its ground is all low, so the seed shapes only its depth, and one strip serves every
/// island of one chemistry.
const SEED: u64 = 1;
/// Height of the distant high ground the continental source crosses, m.
const SOURCE_HEIGHT_M: f64 = 3_000.0;
/// Temperature drop of the rising source air, K/m (a representative moist lapse rate).
const SOURCE_LAPSE: f64 = 0.0065;
/// Temperature gain of dry descending air, K/m.
const SOURCE_DRY_LAPSE: f64 = 0.0098;
/// Latitudes of the subtropical source's rising and falling shoulders, degrees.
const SOURCE_BELT: [f64; 4] = [10.0, 20.0, 30.0, 45.0];
/// The continental regime's eddy speed, m/s.
const CONTINENTAL_EDDY_SPEED: f64 = 2.0;
/// The continental regime's least saturation ratio of its moistest air.
const CONTINENTAL_MOIST_MIN: f64 = 0.9;
/// The continental regime's rain conversion time, s.
const CONTINENTAL_RAIN_TIME: f64 = 10_800.0;

/// The island `w` stands in the planet's air: its map's edges open onto the air of a strip of the planet (`table`).
pub fn stand(w: &mut World) {
    w.planet = Some(table());
}

/// Set the idealised continental weather regime and its air from distant high ground.
pub fn continental(w: &mut World) {
    if let Some(planet) = &mut w.planet {
        dry_source(planet, &w.chem, w.cfg.gravity);
        warm_source(planet);
        continental_settings(&mut w.cfg);
    }
}

/// The continental regime's weather: weaker eddies, narrower moisture spread and faster rain conversion.
fn continental_settings(cfg: &mut Config) {
    cfg.phys.eddy_speed = CONTINENTAL_EDDY_SPEED;
    cfg.moist_min = CONTINENTAL_MOIST_MIN;
    cfg.rain_time = CONTINENTAL_RAIN_TIME;
}

/// Air descending from the distant high ground warms at the dry lapse rate after rising at the moist rate.
fn warm_source(planet: &mut Planet) {
    let warming = SOURCE_HEIGHT_M * (SOURCE_DRY_LAPSE - SOURCE_LAPSE);
    for (r, &lat) in planet.lat.iter().enumerate() {
        let change = warming * belt(lat.abs());
        for m in 0..planet.months {
            let j = r * planet.months + m;
            planet.t[j] += change;
            planet.warmth[j] += change;
        }
    }
}

/// Blend the seasonal maritime source with air saturated after lifting over high ground. The column's pressure is its
/// weight per area, and the pressure at the high ground follows the isothermal barometric law. Condensates leave the
/// distant source; on this map all subsequent gas and heat exchange goes through the ordinary boundary books.
fn dry_source(planet: &mut Planet, chem: &Chemistry, gravity: f64) {
    let ns = chem.ns();
    for (r, &lat) in planet.lat.iter().enumerate() {
        let blend = belt(lat.abs());
        if blend == 0.0 {
            continue;
        }
        for m in 0..planet.months {
            let j = r * planet.months + m;
            let shares = &mut planet.share[j * ns..(j + 1) * ns];
            let t = planet.t[j];
            let mass: f64 = shares.iter().zip(&chem.subs).map(|(x, s)| x * s.molar_mass).sum();
            let pressure = planet.mol[j] * gravity * mass;
            let high_pressure = pressure * (-gravity * mass * SOURCE_HEIGHT_M / (R_GAS * t)).exp();
            let cold = (t - SOURCE_LAPSE * SOURCE_HEIGHT_M).max(1.0);
            for (k, share) in shares.iter_mut().enumerate() {
                let limit = (chem.p_sat(k, cold) / high_pressure.max(f64::MIN_POSITIVE)).min(1.0);
                *share += blend * ((*share).min(limit) - *share);
            }
            let sum: f64 = shares.iter().sum();
            for share in shares {
                *share /= sum.max(f64::MIN_POSITIVE);
            }
        }
    }
}

/// Smoothly blend the high-ground source into the maritime source toward the equator and the middle latitudes.
fn belt(lat: f64) -> f64 {
    fn smooth(x: f64) -> f64 {
        let x = x.clamp(0.0, 1.0);
        x * x * (3.0 - 2.0 * x)
    }
    smooth((lat - SOURCE_BELT[0]) / (SOURCE_BELT[1] - SOURCE_BELT[0])) * smooth((SOURCE_BELT[3] - lat) / (SOURCE_BELT[3] - SOURCE_BELT[2]))
}

/// The file the build holds the planet's table in (`ew planet` writes it).
pub const TABLE_FILE: &str = "worldgen/src/planet.bin";

/// The planet's table (`planet`) as the build holds it (`TABLE_FILE`).
pub fn table() -> Planet {
    bincode::deserialize(include_bytes!("planet.bin")).expect("the planet's table reads (`ew planet` writes it)")
}

/// The bytes of a planet's table as the build holds it (bincode).
pub fn table_bytes(p: &Planet) -> Vec<u8> {
    bincode::serialize(p).expect("a planet's table serializes")
}

/// The planet's air (`Planet`) from the strip of the planet run `YEARS` years.
pub fn planet() -> Planet {
    let ((chem, init), seed) = (chemistry0(), SEED);
    let cfg = Config { lat_south: -90.0, lat_north: 90.0, ..Config::default() };
    let map = window(Square::new(COLUMNS * AIR_SCALE, ROWS, PI * cfg.radius_m / ROWS as f64, true, AIR_SCALE), [0; 4]);
    let makes = makes_of(&chem, &init);
    let mut w = build_on(seed, (map, Rule::Window), Terrain::new(seed, ALL_LOW, makes, &cfg.phys), (chem, &init), cfg);
    pcore::flow::state(&mut w, true);
    let months = w.cfg.months_per_year as usize;
    for _ in 0..(YEARS - 1) * months as u64 {
        pcore::step(&mut w);
    }
    // Per month of the last year, per row: its air (`Planet::month_of`) and its shares.
    let (mut lat, mut each) = (Vec::new(), Vec::with_capacity(months));
    for _ in 0..months {
        pcore::step(&mut w);
        let (rows, air, shares) = Planet::month_of(&w);
        lat = rows;
        each.push((air, shares));
    }
    let (rows, ns) = (lat.len(), each[0].1[0].len());
    // Per month each row's value.
    let of = |v: &dyn Fn(usize, usize) -> f64| (0..months).map(|m| (0..rows).map(|r| v(m, r)).collect::<Vec<f64>>()).collect::<Vec<_>>();
    let air: Vec<Vec<Vec<f64>>> = (0..3).map(|c| of(&|m, r| each[m].0[r][c])).collect();
    let shares: Vec<Vec<Vec<f64>>> = (0..ns).map(|k| of(&|m, r| each[m].1[r][k])).collect();
    let table = |v: &[Vec<f64>]| (0..rows).flat_map(|r| (0..months).map(move |m| v[m][r])).collect::<Vec<f64>>();
    let share =
        (0..rows).flat_map(|r| (0..months).flat_map(move |m| (0..ns).map(move |k| (r, m, k)))).map(|(r, m, k)| shares[k][m][r]).collect();
    let of = |c: usize| table(&air[c]);
    Planet { lat, row_m: w.cfg.radius_m * (180.0 / rows as f64).to_radians(), months, t: of(0), warmth: of(1), mol: of(2), share }
}

#[cfg(test)]
mod tests {
    use super::{continental_settings, dry_source, table, warm_source};
    use crate::chemistry::chemistry0;
    use pcore::Config;

    /// The regime sets its weather alone and warms the source only in its belt, retaining its seasonal differences.
    #[test]
    fn continental_weather_and_descending_source() {
        let mut cfg = Config::default();
        let mix = cfg.mix;
        continental_settings(&mut cfg);
        assert_eq!((cfg.phys.eddy_speed, cfg.moist_min, cfg.rain_time, cfg.mix), (2.0, 0.9, 10_800.0, mix));
        let maritime = table();
        let mut inland = maritime.clone();
        warm_source(&mut inland);
        for (r, &lat) in maritime.lat.iter().enumerate() {
            for m in 0..maritime.months {
                let j = r * maritime.months + m;
                let change = inland.t[j] - maritime.t[j];
                assert!((change - (inland.warmth[j] - maritime.warmth[j])).abs() < 1e-12);
                if (20.0..=30.0).contains(&lat.abs()) {
                    assert!((change - 9.9).abs() < 1e-12);
                }
                if lat.abs() <= 10.0 || lat.abs() >= 45.0 {
                    assert_eq!(change, 0.0);
                }
            }
        }
        assert_eq!(inland.share, maritime.share);
        assert_eq!(inland.mol, maritime.mol);
    }

    /// The source dries condensable air only in its belt, keeps the other gases' ratios and retains seasonal variation.
    #[test]
    fn continental_source_keeps_the_gas_ratios_and_seasons() {
        let (chem, _) = chemistry0();
        let maritime = table();
        let mut inland = maritime.clone();
        dry_source(&mut inland, &chem, 9.81);
        let ns = chem.ns();
        let row = maritime.lat.iter().position(|&lat| (20.0..=30.0).contains(&lat)).unwrap();
        let j = row * maritime.months;
        let before = &maritime.share[j * ns..(j + 1) * ns];
        let after = &inland.share[j * ns..(j + 1) * ns];
        let changed = (0..ns).max_by(|&a, &b| (before[a] - after[a]).total_cmp(&(before[b] - after[b]))).unwrap();
        assert!(after[changed] < before[changed]);
        assert!((after.iter().sum::<f64>() - 1.0).abs() < 1e-12);
        let others: Vec<_> = (0..ns).filter(|&k| k != changed && before[k] > 1e-8).collect();
        for &k in &others[1..] {
            let reference = others[0];
            assert!((after[k] / after[reference] - before[k] / before[reference]).abs() < 1e-10);
        }
        let seasons: Vec<_> = (0..maritime.months).map(|m| inland.share[(j + m) * ns + changed]).collect();
        assert!(seasons.iter().any(|&x| (x - seasons[0]).abs() > 1e-8));
        assert_eq!(inland.t, maritime.t);
        assert_eq!(inland.warmth, maritime.warmth);
        assert_eq!(inland.mol, maritime.mol);
        for (r, &lat) in maritime.lat.iter().enumerate().filter(|(_, lat)| lat.abs() <= 10.0 || lat.abs() >= 45.0) {
            let start = r * maritime.months * ns;
            let end = start + maritime.months * ns;
            assert_eq!(&inland.share[start..end], &maritime.share[start..end], "latitude {lat}");
        }
    }

    /// The table the build holds is the strip run again now, bit for bit: a change of the laws or of chemistry 0 that
    /// moves it fails here (a few seconds).
    #[test]
    fn the_held_table_is_the_planet_now() {
        let now = super::table_bytes(&super::planet());
        assert!(
            now == include_bytes!("planet.bin"),
            "the planet's table is stale: run `cargo run --release -p cli --bin ew -- planet` (it writes {})",
            super::TABLE_FILE
        );
    }
}
