//! The starting kinds of takers and their placing: initial conditions only (laws.md 5). Each kind that takes no prey is
//! placed on every open land cell at a third of the line of members per area against body mass that real plant-eaters
//! follow (Damuth 1981); each kind that takes prey, some years after, where there is prey, at a third of the line of
//! predators' mass against prey mass that real predators follow (Carbone and Gittleman 2002); all adults, with a store of
//! fuel.

use super::open_land;
use pcore::fauna::{self, CHILD, COAT, CROWD, ENZYME, FAITH, FORAGE, KEEP, MASS, NG, N_WHOLE, REACH, REPAIR, ROAM, STRENGTH, WARM, YOUNG};
use pcore::rng::{Purpose, Rng};
use pcore::World;

/// One starting kind of takers: what the placing line calls it (physical terms only), the key of its random draws
/// (fixed with the kind, so its placing does not move when the table changes), the years after the takers' year that it
/// is placed, and its genes (`pcore::fauna::NG`). Its row is its label (`Fauna::root`).
pub struct TakerKind {
    pub name: &'static str,
    pub key: u32,
    pub after: u64,
    pub genes: [f32; NG],
}

/// The starting kinds, each at the size of a real kind of its mass (the genes in the order of `pcore::fauna`'s: log10 mass,
/// log10 share of the adult's mass at which a young feeds itself, share of a surplus to young, log10 gut capacity for walls, log10 middle of the heights searched,
/// temperature kept, coat, repair, log10 spread of a month's wandering, the weights of forage, crowd and warmth in choosing
/// where to walk, faith in its range, strength, fear): 30 g, 3 kg, 60 kg and 400 kg kinds of plant-eaters that keep a mammal's
/// heat, and a 2 kg kind that keeps none of its own, none of them strong (strength -0.5: a strength at or below 0 is none, and the gene's
/// range runs to -1, so the steps of its mutation walk unbiased about the start, as against a floor at 0 that pushes them up); then a 5 kg and a 60 kg kind that take prey
/// (strengths 1 and 1.5: prey up to that many times their mass; predators over about 21 kg take prey near their own mass,
/// Carbone and others 1999), whose guts split no walls (a capacity of 10^-9) and who weigh no crowd (their prey is the
/// crowd). A plant-eater wanders over a radius of 1 km (M / 100 kg)^0.5, the range's growth with mass (Kelt and Van Vuren
/// 2001; Jetz et al. 2004): log10 of it is 3 + (`MASS` − 2) / 2; a predator's range is 10 to 20 times the area of a
/// plant-eater's of the same mass (Jetz et al. 2004, from memory), 14 times at the middle on a log scale (√200), so its radius is
/// √14 = 3.76 times as far, log10 0.575: 3.575 + (`MASS` − 2) / 2, which is 2.92 for the 5 kg kind and 3.46 for the 60 kg kind. Each plant-eater's gut's capacity splits the walls a member of its kind takes
/// a day on a cell of good low cover in its warm month, and no more (its capacity is paid for whether used or not): walls w
/// kg a day over their molar mass (0.162 kg/mol) over m × pace × a day's s, over the share s of its capacity that what it took leaves
/// it (`Reaction::inhibited`). Measured on seeds 1 and 2 over years 20 to 50 (the cells of a warm month, the body's pace within
/// a tenth of its highest, where members digest their need), a member takes 1.4 g, 35 g, 0.31 kg, 1.24 kg and 4.5 g of walls a
/// day at a pace of 5.62, 6.09, 6.09, 6.09 and 1.91, and its capacity is left 0.995, 0.994, 0.997, 0.983 and 0.90 of itself:
/// 10^-6.25, 10^-6.86, 10^-7.21, 10^-7.43 and 10^-7.03 mol a kg a s. The gut's capacity then splits all the walls a member takes
/// on such a cell, and the contents of a leaf are free as far as the walls are split (`Physics::chewed`). In every kind a young feeds itself at a quarter of an adult's mass (`CHILD`
/// 10^-0.6), the middle of the share real young are weaned at (17 to 40%, from memory). Every kind starts at a repair gene
/// of 0, where `e_life` stands (nothing measured gives a kind more or less repair); the kind that keeps no heat burns
/// the tissue share `c_ecto` of a mammal's (`fauna::tissue`) and so lives by wear as long as a mammal's body at its pace.
pub const TAKER_KINDS: [TakerKind; 7] = [
    TakerKind {
        name: "small low takers",
        key: 101,
        after: 0,
        genes: [-1.5, -0.6, 0.8, -6.25, -1.52, 310.0, 0.2, -0.5, 1.25, 1.0, -1.0, 0.0, 4.0, -0.5, 1.0, -0.5],
    },
    TakerKind {
        name: "small takers",
        key: 102,
        after: 0,
        genes: [0.477, -0.6, 0.6, -6.86, -0.824, 311.0, 0.4, 0.0, 2.24, 1.0, -1.0, 0.0, 4.0, -0.5, 1.0, -0.5],
    },
    TakerKind {
        name: "high takers",
        key: 103,
        after: 0,
        genes: [1.778, -0.6, 0.4, -7.21, 0.0, 311.0, 0.4, 0.0, 2.89, 1.0, -1.0, 0.0, 4.0, -0.5, 1.0, -0.5],
    },
    TakerKind {
        name: "large low takers",
        key: 104,
        after: 0,
        genes: [2.602, -0.6, 0.3, -7.43, -0.523, 311.0, 0.8, 0.0, 3.3, 1.0, -1.0, 0.0, 4.0, -0.5, 1.0, -0.5],
    },
    TakerKind {
        name: "cold low takers",
        key: 105,
        after: 0,
        genes: [0.301, -0.6, 0.3, -7.03, -1.0, 250.0, 0.0, 0.0, 2.15, 1.0, -1.0, 0.0, 4.0, -0.5, 1.0, -0.5],
    },
    TakerKind {
        name: "small prey takers",
        key: 106,
        after: PREY_TAKERS_AFTER,
        genes: [0.699, -0.6, 0.5, -9.0, -0.5, 311.0, 0.4, 0.0, 2.92, 1.0, 0.0, 0.0, 4.0, 1.0, 0.0, -0.5],
    },
    TakerKind {
        name: "large prey takers",
        key: 107,
        after: PREY_TAKERS_AFTER,
        genes: [1.778, -0.6, 0.4, -9.0, -0.5, 311.0, 0.4, 0.0, 3.46, 1.0, 0.0, 0.0, 4.0, 1.5, 0.0, -0.5],
    },
];

/// The years after the takers' year the kinds that take prey are placed (a rule of the model): the plant-eaters have
/// grown into their range, so there is prey to find.
pub const PREY_TAKERS_AFTER: u64 = 10;

/// Damuth's line of plant-eating mammals: log10 of the members per km² = `DAMUTH_A` − `DAMUTH_EXP` × log10 of the body
/// mass in g (Damuth 1981, Nature 290: 699, 307 species).
const DAMUTH_A: f64 = 4.23;
const DAMUTH_EXP: f64 = 0.75;
/// The line of real predators: their mass is `PREDATOR_LINE` of the mass of the prey on their ground (Carbone and
/// Gittleman 2002, Science 295: 2273: about 90 kg of carnivore to 10,000 kg of prey).
const PREDATOR_LINE: f64 = 90.0 / 10_000.0;
/// The takers start at this share of Damuth's line, so they grow into their range rather than fall into it.
const START_SHARE: f64 = 1.0 / 3.0;
/// The fuel a member starts with, kg per kg of its living mass: the low end of the stores of mammals before a winter,
/// 20 to 40% of lean mass (from memory).
pub const START_STORE: f64 = 0.1;
/// A founder slot's id (the key of its draw): its kind's key above `KIND_BIT`, its cell below.
const KIND_BIT: u32 = 40;

/// The members of a kind of living mass `m` kg in a cell of `area` m² at the start: `START_SHARE` of Damuth's line.
pub fn start_members(m: f64, area: f64) -> f64 {
    START_SHARE * 10f64.powf(DAMUTH_A - DAMUTH_EXP * (m * 1e3).log10()) * area / 1e6
}

/// The members of a kind of living mass `m` kg that takes prey, on a cell whose takers weigh `prey` kg at the start:
/// `START_SHARE` of the predators' line, `PREDATOR_LINE` of that mass.
pub fn start_hunters(m: f64, prey: f64) -> f64 {
    START_SHARE * PREDATOR_LINE * prey / m
}

/// Whether some starting kind of takers (`TAKER_KINDS`) is due `after` years after the takers' year.
pub fn takers_due(after: u64) -> bool {
    TAKER_KINDS.iter().any(|k| k.after == after)
}

/// Place the starting kinds of takers (`TAKER_KINDS`) that are due `after` years after the takers' year, on the open
/// land, each in every open land cell with its genes. A kind that takes no prey: its members `start_members` on the cell's
/// land (`open_land`). A kind that takes prey (`STRENGTH` over 0): its members `start_hunters` on the mass the cell's
/// takers weigh as the placing starts, so the kinds placed together start alike. Whole below `N_WHOLE` by a draw keyed by
/// the cell that keeps the mean. Returns a line per kind.
pub fn place_takers(w: &mut World, after: u64) -> Vec<String> {
    if !takers_due(after) {
        return Vec::new();
    }
    let due = TAKER_KINDS.iter().enumerate().filter(|(_, k)| k.after == after);
    pcore::month_start(w);
    let mut said = Vec::new();
    let (open, prey) = (open_land(w), fauna::kg_per_cell(w));
    for (row, kind) in due {
        let hunter = kind.genes[STRENGTH] > 0.0;
        let (mut cells, mut members, m) = (0, 0.0, fauna::adult(&kind.genes));
        for &(i, m2) in &open {
            let mut n = if hunter { start_hunters(m, prey[i]) } else { start_members(m, m2) };
            if n < N_WHOLE {
                let id = (kind.key as u64) << KIND_BIT | i as u64;
                n = n.floor() + (Rng::new(w.seed, w.day(), id, Purpose::Place).f64() < n.fract()) as u8 as f64;
            }
            if fauna::introduce(w, i, (kind.genes, row as u32), (n, START_STORE * m)) {
                (cells, members) = (cells + 1, members + n);
            }
        }
        let g = &kind.genes;
        let line = if hunter {
            format!("at {START_SHARE:.2} of the predators' line of {PREDATOR_LINE} of their prey's mass, strength {}", g[STRENGTH])
        } else {
            format!("at {START_SHARE:.2} of Damuth's line")
        };
        said.push(format!(
            "year {:.1}: placed the takers {} on {cells} cells ({members:.0} members of 10^{} kg, {line}, a store of {START_STORE} of their mass; newborn 10^{} of it, {:.0}% of a surplus to young, gut 10^{} mol per kg per s, reach 10^{} m, keeps {} K, coat {}, repair {}; wanders 10^{} m a month, weights forage {}, crowd {}, warmth {}, faith {})",
            w.year(), kind.name, g[MASS], g[CHILD], 100.0 * g[YOUNG], g[ENZYME], g[REACH], g[KEEP], g[COAT], g[REPAIR], g[ROAM], g[FORAGE], g[CROWD], g[WARM], g[FAITH]
        ));
    }
    said
}
