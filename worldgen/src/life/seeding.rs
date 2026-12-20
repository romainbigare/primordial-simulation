//! Placing the cover of a starting kind: a spray of variants, the fixers among it, and the line that reports it.

use super::kinds::{Kind, KINDS};
use super::open_land;
use pcore::rng::{Purpose, Rng};
use pcore::{cover, World};
use serde::{Deserialize, Serialize};

/// The share of the cells of the starting cover that carry the gene of the fixing reaction: one in ten, as fixing plants
/// are near a tenth of flowering species (docs/numbers.md). The gene then evolves as any other.
pub const FIXERS: f64 = 0.1;
/// The fixing gene of that cover (`cover::FIX`), log10 mol per kg of living cover per s: 10^-8.3, about 10 g of the
/// fixed element per m² a year for a kg of the starting cover per m² (2 kg living), what real fixing stands fix
/// (Cleveland et al. 1999).
pub const FIX_GENE: f32 = -8.3;
/// A founder's id (the key of its random streams): 1 + its kind's key above `KIND_BIT`, its map square above `SQUARE_BIT`.
const KIND_BIT: u32 = 48;
const SQUARE_BIT: u32 = 8;

fn founder_id(key: u32, i: usize) -> u64 {
    (1 + key as u64) << KIND_BIT | (i as u64) << SQUARE_BIT
}

/// How the first cover is placed: an initial condition, reported with every result (`seed_with` returns the line).
/// Every cell's cover gets `rounds` rounds of mutation, so the first generation is a spray of variants.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Seeding {
    /// Rounds of mutation given to the cover of every cell placed (0: all cells of a kind are the same)
    pub rounds: u32,
    /// The share of the cells of cover placed that carry the gene of the fixing reaction (`FIXERS`)
    pub fixers: f64,
}

impl Default for Seeding {
    fn default() -> Self {
        Seeding { rounds: 20, fixers: FIXERS }
    }
}

/// Place the cover of starting kind `which` (a row of `KINDS`) as `ew run` does (`Seeding::default`).
pub fn seed(w: &mut World, which: usize) -> String {
    seed_with(w, which, &Seeding::default())
}

/// Place the cover of starting kind `which` on the open land, its `kg` per m² of each cell's land (`open_land`), with
/// the choices of `how`, each cell by its chance: its
/// genes after `rounds` rounds of mutation (a random walk keyed by the cell), the fixing gene on in the share `fixers`
/// of the cells. Returns what was placed, in one line.
pub fn seed_with(w: &mut World, which: usize, how: &Seeding) -> String {
    KINDS.get(which).map_or_else(String::new, |kind| seed_kind(w, (kind, which), how))
}

/// `seed_with` for a kind `kind` that is row `which` of the table or a copy of it with other genes (the worlds of the
/// tests, `testkit::living`).
pub fn seed_kind(w: &mut World, (kind, which): (&Kind, usize), how: &Seeding) -> String {
    pcore::month_start(w);
    let land = open_land(w);
    let founders: Vec<_> = spray(w, kind, how, &land).collect();
    place_founders(w, (kind, which), how, &land, founders, None)
}

/// Place the kinds due together in their order. They found their stands at the total built density on each site.
pub(crate) fn seed_together(w: &mut World, rows: &[usize], how: &Seeding) -> Vec<String> {
    // A one-slot patch admits at most one kind, by the usual placement rule.
    if w.cfg.variety == 1 || rows.iter().filter(|&&row| row < KINDS.len()).take(2).count() < 2 {
        return rows.iter().map(|&row| seed_with(w, row, how)).collect();
    }
    pcore::month_start(w);
    let land = cover::Parts::of(&w.chem).map_or_else(Vec::new, |_| open_land(w));
    let mut density = vec![0.0; land.len()];
    let kinds: Vec<_> = rows
        .iter()
        .map(|&row| {
            let kind = KINDS.get(row)?;
            let founders: Vec<_> =
                spray(w, kind, how, &land).inspect(|f| density[f.site] += cover::founding_density(&f.genes, kind.kg)).collect();
            Some(((kind, row), founders))
        })
        .collect();
    kinds
        .into_iter()
        .map(|k| k.map_or_else(String::new, |(kind, founders)| place_founders(w, kind, how, &land, founders, Some(&density))))
        .collect()
}

struct Founder {
    site: usize,
    genes: [f32; cover::NG],
    fixes: bool,
}

fn spray<'a>(w: &'a World, kind: &'a Kind, how: &'a Seeding, land: &'a [(usize, f64)]) -> impl Iterator<Item = Founder> + 'a {
    let (seed, day, mut_size) = (w.seed, w.day(), w.cfg.phys.mut_size);
    land.iter().enumerate().filter_map(move |(site, &(i, _))| {
        // Anchor the founding population to the north-west square. Moving a distant
        // shore or coarsening the open low ground must not reroll the rest of the island.
        let [x, y, _, _] = w.map.bounds(i);
        let id = founder_id(kind.key, w.map.idx(x as usize, y as usize));
        if Rng::new(seed, day, id, Purpose::Place).f64() >= kind.chance {
            return None;
        }
        let mut genes = kind.genes;
        let mut rg = Rng::new(seed, day, id, Purpose::Make);
        for _ in 0..how.rounds {
            genes = pcore::life::kin::mutate(&genes, &cover::RANGE, mut_size, &mut rg);
        }
        let fixes = Rng::new(seed, day, id, Purpose::Fixer).f64() < how.fixers;
        if fixes {
            genes[cover::FIX] = FIX_GENE;
        }
        Some(Founder { site, genes, fixes })
    })
}

fn place_founders(
    w: &mut World,
    (kind, which): (&Kind, usize),
    how: &Seeding,
    land: &[(usize, f64)],
    founders: impl IntoIterator<Item = Founder>,
    density: Option<&[f64]>,
) -> String {
    let (mut cells, mut fixers, mut kg) = (0, 0, 0.0);
    for Founder { site, genes, fixes } in founders {
        let (i, m2) = land[site];
        let placed = match density {
            Some(density) => cover::place_mixed(w, i, 0, genes, which as u32, kind.kg, density[site]),
            None => cover::place(w, i, 0, genes, which as u32, kind.kg),
        };
        if placed {
            (cells, fixers, kg) = (cells + 1, fixers + fixes as usize, kg + kind.kg * m2);
        }
    }
    let g = &kind.genes;
    format!(
        "year {:.1}: placed the cover of {} on {cells} cells ({kg:.3e} kg, {:.2} kg per m2; light capacity 10^{} mol per kg living per s, leaves {:.2} of its living cover at 10^{} kg dry per m2, walls 10^{} of its matter, fuel kept 10^{}, frost at {} K, active at moisture 10^{}, {:.0}% to seeds, repair {}), {} rounds of mutation each; {fixers} cells ({:.1}%) carry the fixing gene 10^{FIX_GENE} (share {} chosen before any run)",
        w.year(), kind.name, kind.kg, g[cover::LIGHT], g[cover::LEAF], g[cover::LMA], g[cover::WALLS], g[cover::STORE], g[cover::FROST], g[cover::MOIST], 100.0 * g[cover::SEED], g[cover::REPAIR], how.rounds, 100.0 * fixers as f64 / cells.max(1) as f64, how.fixers
    )
}

#[cfg(all(test, feature = "testkit"))]
mod tests {
    use super::*;

    #[test]
    fn moving_a_shore_does_not_reroll_founders_upstream() {
        let w = crate::testkit::small_world();
        let land = open_land(&w);
        let how = Seeding::default();
        let founders =
            |sites: &[(usize, f64)]| spray(&w, &KINDS[0], &how, sites).map(|f| (sites[f.site].0, f.genes, f.fixes)).collect::<Vec<_>>();
        let inland = founders(&land[1..]);
        assert!(!inland.is_empty());
        assert_eq!(inland, founders(&land).into_iter().filter(|p| p.0 != land[0].0).collect::<Vec<_>>());
    }
}
