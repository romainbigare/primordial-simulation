//! The genes of a kind of cover: their order, steps, ranges and off levels, and how far apart two kinds are.

use crate::math::dec;

// The genes of a kind of cover (laws.md 3).
/// Capacity of the light reaction, log10 mol per kg of dry leaf of leaf mass per area `Physics::lma_ref` per s at `t_cat` (at a moisture need of 1)
pub const LIGHT: usize = 0;
/// The share of its living cover its leaves are in full leaf (`Cover::in_leaf` 1)
pub const LEAF: usize = 1;
/// Walls, log10 kg of the solid built of fuel alone per kg of body matter
pub const WALLS: usize = 2;
/// Fuel kept, log10 kg per kg of built cover
pub const STORE: usize = 3;
/// The ground temperature below which its frozen share dies, K
pub const FROST: usize = 4;
/// The share of what its ground holds for roots at which it is fully active, log10 (`cover::activity`)
pub const MOIST: usize = 5;
/// Share of what it builds that goes to seeds
pub const SEED: usize = 6;
/// Repair, log10: its wear life is 10^REPAIR times the rate of living's (laws.md 3)
pub const REPAIR: usize = 7;
/// Capacity of the fixing reaction, log10 mol per kg of living cover per s at `t_cat`; off at or below its level in `OFF`
pub const FIX: usize = 8;
/// The share of its roots' volume that is gas space (`cover::working`)
pub const GAS: usize = 9;
/// Share of its soft tissue (`life::SOFT`) it builds as the solid that slows the splitting of walls (`life::SPLIT_CURB`),
/// log10; none at or below its level in `OFF`
pub const SPLIT_CURBS: usize = 10;
/// Share of its soft tissue it builds as the solid that slows the burning of fuel (`life::BURN_CURB`), log10; none at or
/// below its level in `OFF`
pub const BURN_CURBS: usize = 11;
/// Leaf mass per area, log10 kg of dry mass per m² of leaf
pub const LMA: usize = 12;
pub const NG: usize = 13;
/// Each gene's name and unit, in the order of their indices: what the tape and a viewer call it.
pub const GENES: [(&str, &str); NG] = [
    ("light", "log10 mol/kg/s"),
    ("leaf", "share"),
    ("walls", "log10 kg/kg"),
    ("store", "log10 kg/kg"),
    ("frost", "K"),
    ("moist", "log10"),
    ("seed", "share"),
    ("repair", "log10"),
    ("fix", "log10 mol/kg/s"),
    ("gas", "share"),
    ("split_curbs", "log10 share"),
    ("burn_curbs", "log10 share"),
    ("lma", "log10 kg/m²"),
];
/// The genes that switch what they make off at or below a level, each with that level: the fixing reaction (`FIX`) and
/// the two solids that slow a reaction (`SPLIT_CURBS`, `BURN_CURBS`). Below it differences do nothing (`distance`).
pub const OFF: [(usize, f32); 3] = [(FIX, -10.0), (SPLIT_CURBS, -6.0), (BURN_CURBS, -6.0)];

/// Gene `g`'s off level (`OFF`; none for a gene that is always on).
fn off(g: usize) -> f32 {
    OFF.iter().find(|o| o.0 == g).map_or(f32::NEG_INFINITY, |o| o.1)
}

/// Whether gene `g` of genes `v` is on: above its off level (`OFF`).
pub fn on(v: &[f32; NG], g: usize) -> bool {
    v[g] > off(g)
}

/// Gene `g` of genes `v` as the laws tell it apart: an off gene at its off level, as all off genes are alike.
fn level(v: &[f32; NG], g: usize) -> f32 {
    v[g].max(off(g))
}

/// Mutation step (times `Physics::mut_size`) and range of each gene.
pub const RANGE: [(f32, f32, f32); NG] = [
    (0.3, -8.0, -2.0),
    (0.05, 0.05, 0.9),
    (0.2, -2.0, 2.0),
    (0.2, -3.0, 0.0),
    (5.0, 200.0, 300.0),
    (0.1, -2.0, 0.0),
    (0.05, 0.0, 1.0),
    (0.2, -3.0, 3.0),
    (0.3, -12.0, -6.0),
    (0.05, 0.02, 0.6),
    (0.3, -8.0, -0.5),
    (0.3, -8.0, -0.5),
    (0.1, -1.7, -0.4),
];
/// Each gene's unit of likeness (`distance`): by how much it differs where its effect differs. A gene's mutation step,
/// but a decade for the shares of the solids that slow a reaction, whose dose acts by its ratio to the inhibition
/// constant (`Reaction::inhibited`).
pub const UNIT: [f32; NG] = {
    let mut u = [0.0; NG];
    let mut g = 0;
    while g < NG {
        u[g] = RANGE[g].0;
        g += 1;
    }
    (u[SPLIT_CURBS], u[BURN_CURBS]) = (1.0, 1.0);
    u
};
/// Whether each gene says how a kind lives in its niche: all but the shares of the solids that slow a reaction, which
/// say what its soft tissue holds, not how it lives (`niche_distance`, `mix`).
pub const NICHE: [bool; NG] = {
    let mut n = [true; NG];
    (n[SPLIT_CURBS], n[BURN_CURBS]) = (false, false);
    n
};

/// The activity of a kind of cover of genes `genes` on ground that holds the share `available` of what it holds for roots
/// (`Pores::available`): full from the share its moisture gene sets (`MOIST`), falling in a straight line to none at the wilting
/// point. A plant transpires freely until its roots have drawn about half the liquid available to them (FAO-56's
/// depletion fraction p of 0.3 to 0.7, 0.5 for most kinds), a `MOIST` of log10(1 − p), and below that its transpiration
/// falls with what is left, its stress coefficient Ks (Allen and others 1998, from memory). A dry seed's activity
/// falls far more steeply (`Physics::activity`, `lying`).
pub fn activity(genes: &[f32; NG], available: f64) -> f64 {
    (available / dec(genes[MOIST])).clamp(0.0, 1.0)
}

/// The share of its living cover that the leaves of a kind of genes `g` are when it is in full leaf (`Cover::in_leaf` 1):
/// its `LEAF` gene. The rest of its living cover (living stem tissue, the living tissue of its fine roots) stays when its
/// leaves fall.
pub fn leaf_part(g: &[f32; NG]) -> f64 {
    g[LEAF] as f64
}

/// The capture area of a kind of genes `g` per kg of its living cover in full leaf, m²: its leaves' dry mass, their share
/// of its living cover (`leaf_part`) over the share of living tissue that is not liquid (`life::WET_TISSUE`), over their
/// leaf mass per area (`LMA`). The one place the area per kg of living cover is worked out; it is no gene.
pub fn leaf_area(g: &[f32; NG]) -> f64 {
    leaf_part(g) * (1.0 - crate::life::WET_TISSUE) / dec(g[LMA])
}

/// The share of a kind of cover of frost gene `frost` K that freezes in a month whose ground stands at `t` K, where its
/// key liquid melts at `melt` K: its frost gene is the lowest temperature its shoots survive, met on the month's coldest
/// night (`Physics::coldest_night`). A plant hardens as its season cools, as far as its kind allows (Levitt 1980; Sakai
/// and Larcher 1987), and its range ends where the year's lowest temperature passes that limit (Woodward 1987). The
/// hardiness is paid for in every month (`Physics::c_firm`).
pub fn frozen(ph: &crate::Physics, melt: f64, frost: f64, t: f64) -> f64 {
    ph.frozen_below(frost, ph.coldest_night(t, melt))
}

/// The temperature below which the leaves of a kind of genes `g` freeze, K, where its key liquid melts at `melt` K. A
/// thin leaf has no hardiness of its own: it freezes `Physics::leaf_thin_k` below the melting point, or at its plant's
/// frost gene if the plant is more tender. A thick leaf hardens with its plant's stems and buds (Sakai and Larcher
/// 1987; Larcher 2003): the leaf's hardiness rises with the log of its leaf mass per area (`LMA`) from none at
/// `Physics::lma_thin` to its plant's whole at `Physics::lma_hard` (the leaf economics spectrum, Wright and others
/// 2004). It is never hardier than its plant.
pub fn leaf_limit(ph: &crate::Physics, melt: f64, g: &[f32; NG]) -> f64 {
    let (thin, hard) = (ph.lma_thin.log10(), ph.lma_hard.log10());
    let hardy = ((g[LMA] as f64 - thin) / (hard - thin)).clamp(0.0, 1.0);
    let frost = g[FROST] as f64;
    frost + (1.0 - hardy) * (melt - ph.leaf_thin_k - frost).max(0.0)
}

/// The light capacity of a kg of living cover of a kind of genes `g` in full leaf, mol/s at `t_cat` (at a moisture need of
/// 1). The light reaction sits in the leaf: the gene (`LIGHT`) is the capacity of a kg of dry leaf of leaf mass per area
/// `Physics::lma_ref`, and it falls with a power `leaf_capacity_exp` of the thickness (Reich and others 1997; Wright and
/// others 2004). A kg of living cover holds the share φ (`leaf_part`) of it as leaf, of which the share not liquid is
/// dry (`WET_TISSUE`). The one place a capacity is worked out: the light reaction and the upkeep of its capacity read it
/// (`Dna::light`).
pub fn capacity(ph: &crate::Physics, g: &[f32; NG]) -> f64 {
    dec(g[LIGHT]) * leaf_part(g) * (1.0 - crate::life::WET_TISSUE) * (dec(g[LMA]) / ph.lma_ref).powf(-ph.leaf_capacity_exp)
}

/// How long a leaf of a kind of genes `g` lives, years: `Physics::leaf_life` at the leaf mass per area `lma_ref`,
/// rising as a power `leaf_life_slope` of its leaf mass per area (`LMA`): a thicker leaf costs more to build and lasts
/// longer (Kikuzawa 1991; Wright and others 2004).
pub fn leaf_life(ph: &crate::Physics, g: &[f32; NG]) -> f64 {
    ph.leaf_life * (dec(g[LMA]) / ph.lma_ref).powf(ph.leaf_life_slope)
}

/// How far apart two gene vectors are, in units of likeness: the largest gap of a gene over its unit (`UNIT`). An off
/// gene counts as its off level (`OFF`), where differences do nothing. Whether a kind's seeds join a stand of it.
pub fn distance(a: &[f32; NG], b: &[f32; NG]) -> f32 {
    gap(a, b, |_| true)
}

/// How far apart two gene vectors are in their niche genes alone (`NICHE`), as `distance`: whether two slots of any
/// kinds hold the same niche (`seed::room`, `Lying`).
pub fn niche_distance(a: &[f32; NG], b: &[f32; NG]) -> f32 {
    gap(a, b, |g| NICHE[g])
}

/// Increase in mass-weighted squared error from representing two niche points by their mean. Each coordinate is
/// measured in gene units, with off levels read as in `distance`. The reduced mass is evaluated without multiplying
/// the two masses, so the cost scales with the smaller entry even when their masses are very different.
pub(super) fn niche_merge_cost((a, ma): (&[f32; NG], f64), (b, mb): (&[f32; NG], f64)) -> f64 {
    let distance_squared: f64 =
        (0..NG).filter(|&g| NICHE[g]).map(|g| ((f64::from(level(a, g)) - f64::from(level(b, g))) / f64::from(UNIT[g])).powi(2)).sum();
    let (small, big) = (ma.min(mb), ma.max(mb));
    small / (1.0 + small / big.max(1e-300)) * distance_squared
}

/// The largest gap of the genes `of` keeps over their units (`UNIT`), off genes at their off level.
fn gap(a: &[f32; NG], b: &[f32; NG], of: impl Fn(usize) -> bool) -> f32 {
    (0..NG).filter(|&g| of(g)).map(|g| (level(a, g) - level(b, g)).abs() / UNIT[g]).fold(0.0, f32::max)
}

/// The genes `into` of the heavier of two that join take the share `f` (the lighter's of their mass) of the lighter's
/// genes `from`, each gene the mean by mass; but where the two are of other starting kinds (`same` false) the genes
/// outside the niche (`NICHE`) stay the heavier's, so a kind keeps what its tissue holds.
pub fn mix(into: &mut [f32; NG], from: &[f32; NG], f: f32, same: bool) {
    (0..NG).filter(|&g| same || NICHE[g]).for_each(|g| into[g] += f * (from[g] - into[g]));
}
