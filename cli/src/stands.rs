//! A census of the plants held in a saved world. A row keeps the group's total count and sums so
//! callers can choose a diameter cut and a land area without counting overlapping stands twice.

use pcore::{cover, World};
use std::io::{BufWriter, Write};

/// Write one row per size group. The area is the exposed land of the cell, repeated on each row.
/// A group may also stand in shallow liquid, so its total stays available even on a cell with no land.
pub fn census(w: &World, path: &str) -> Result<(), String> {
    let mut out = BufWriter::new(std::fs::File::create(path).map_err(|e| e.to_string())?);
    write_rows(w, &mut out).and_then(|_| out.flush()).map_err(|e| e.to_string())
}

fn write_rows(w: &World, out: &mut impl Write) -> std::io::Result<()> {
    writeln!(out, "cell,land_m2,patch,slot,root,group,plants,plant_kg,relative_spread,stem_m,height_m,stems_kg,capture_m2")?;
    let Some(p) = cover::Parts::of(&w.chem) else { return Ok(()) };
    let (ph, mm, rho) = (&w.cfg.phys, p.mm(&w.chem), w.chem.subs[p.sub[cover::WALL]].density[0]);
    for (i, area) in pcore::contract::lands(w).into_iter().enumerate() {
        let c = w.life.cover(i);
        for x in c.held() {
            let s = c.sizes(ph, &mm, x);
            let leaf = c.leaf(&mm, x);
            for k in 0..s.held {
                let (n, m) = (s.count[k], s.mass[k]);
                writeln!(
                    out,
                    "{i},{area},{},{x},{},{k},{n},{m},{},{},{},{},{}",
                    c.patch[x],
                    c.root[x],
                    c.spread[x][k],
                    s.stem(ph, rho, k),
                    s.height(ph, rho, k),
                    n * m * s.walls[k],
                    leaf * s.leaf[k]
                )?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use worldgen::{life::LIGHT_ROW, testkit};

    #[test]
    fn the_census_recovers_the_plants_and_their_tissue() {
        let (mut w, i) = testkit::start();
        assert!(cover::place(&mut w, i, 0, testkit::mild_kind(LIGHT_ROW), LIGHT_ROW as u32, 2.0));
        let mut bytes = Vec::new();
        write_rows(&w, &mut bytes).unwrap();
        let csv = String::from_utf8(bytes).unwrap();
        let (c, mm) = (w.life.cover(i), cover::Parts::of(&w.chem).unwrap().mm(&w.chem));
        let (mut plants, mut built, mut walls, mut leaf) = (0.0, 0.0, 0.0, 0.0);
        for row in csv.lines().skip(1) {
            let v: Vec<f64> = row.split(',').map(|x| x.parse().unwrap()).collect();
            if v[0] as usize == i {
                plants += v[6];
                built += v[6] * v[7];
                walls += v[11];
                leaf += v[12];
            }
        }
        assert_eq!(plants, c.held().map(|x| c.count(x)).sum::<f64>());
        assert!((built - c.held().map(|x| c.built(&mm, x)).sum::<f64>()).abs() < 1e-12);
        assert!((walls - c.held().map(|x| c.walls(&w.cfg.phys, &mm, x)).sum::<f64>()).abs() < 1e-12);
        assert!((leaf - c.held().map(|x| c.leaf(&mm, x)).sum::<f64>()).abs() < 1e-12);
    }
}
