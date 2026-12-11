//! What the cover of a cell reads of its world in a month (laws.md 3): one view, `Around`, the full world's
//! (`around`); and what its leaves lose of the key liquid for the gas they take in (`thirst`).

use super::Parts;
use crate::chem::{Chemistry, Phase};
use crate::mols::Mols;
use crate::store::{Class, Moves, Node};
use crate::{World, AIR};

/// What the cover of a cell reads of its world in a month (`around`): its ground's temperature, K; of the key liquid in its ground, what is liquid, mol, and
/// how its roots meet it (`Soak`: the share of what its ground holds for roots that it holds, and the gas their burning
/// needs); the cell's light (`World::light`), J/m²; the air's factor for the light reaction
/// (`Physics::gas_factor`, the least over its gas inputs); the key liquid its leaves lose as vapour per mol of gas they
/// take in (`thirst`), and the film of its pores for that vapour per mol a s of gas they take in (`pores`, mol K/(Pa s)
/// per mol/s); per substance what the cell's share of its air node offers as a gas, mol (infinite for what is not a
/// gas), and what its ground holds, mol; and the tick that keys its seeds' draws (`World::month`).
#[derive(Clone, Debug)]
pub struct Around {
    pub t: f64,
    pub liquid: f64,
    pub soak: super::Soak,
    pub light: f64,
    pub gas: f64,
    pub thirst: f64,
    pub pores: f64,
    pub air: Mols,
    pub ground: Mols,
    pub tick: u64,
}

/// The share of light that passes `depth` m of standing liquid: e^-(depth / `light_depth`), the liquid absorbing the
/// rest.
pub fn dimmed(ph: &crate::Physics, depth: f64) -> f64 {
    (-depth / ph.light_depth).exp()
}

/// How the cover of cell `i` stands over `area` m² of the cell that lie after `before` m² of it, its land first and
/// then the ground under its liquid: its slots stand on its own ground (`ground`, over which its rings spread,
/// `contract::Stand`), from the land on, so it covers what of the part that ground reaches. Its capture area per m² of
/// the part and the share of the light reaching the part that its leaves catch (`Stand::catch`), before any liquid
/// over them dims it (`dimmed`).
pub fn over(w: &World, i: usize, (before, area): (f64, f64)) -> [f64; 2] {
    let (stand, own) = (crate::contract::stand(w, i), super::ground(w, i));
    let covered = if area > 0.0 { (own - before).clamp(0.0, area) / area } else { 0.0 };
    if covered <= 0.0 {
        return [0.0; 2];
    }
    [covered * stand.canopy(own), covered * stand.catch(own)]
}

/// What the cover of cell `i` reads of the world as it stands, with no move open on it: what a recorder of a bare year
/// reads (`around` with the store as it is).
pub fn around_now(w: &World, p: &Parts, i: usize) -> Around {
    let mut moves = Moves::default();
    moves.open(w, i, Node::new(Class::Life, i));
    around(w, &moves, p, i)
}

/// What the cover of cell `i` reads of the world now, through the moves `moves` opened on it.
pub(crate) fn around(w: &World, moves: &Moves, p: &Parts, i: usize) -> Around {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let (j, t) = (w.mesh.up(i, 0, AIR), w.thaw_last(i).0);
    let (liquid, soak) = super::soak(w, p, i, moves.amount(w, Node::ground(i), p.liquid));
    let seen = moves.seen(w, j);
    let all: f64 = (0..chem.ns()).map(&seen).sum();
    let rx = &chem.reactions[p.light];
    let gas = rx
        .inputs
        .iter()
        .filter(|q| chem.phase(q.0 as usize, t) == Phase::Gas)
        .map(|q| ph.gas_factor(seen(q.0 as usize) / all.max(1e-300)))
        .fold(1.0, f64::min);
    // Its leaves read the air near its ground as the ground's own evaporation does (`World::near_ground`).
    let near = rx.inputs.iter().find(|q| chem.phase(q.0 as usize, t) == Phase::Gas).and_then(|q| {
        let gas = q.0 as usize;
        Some((gas, w.near_ground(i, p.liquid)?, w.near_ground(i, gas)?))
    });
    let film = near.map_or(0.0, |(gas, _, p_gas)| pores(chem, ph, (p.liquid, gas), t, p_gas));
    let lost = near.map_or(0.0, |(_, p_liquid, _)| thirst(chem, p.liquid, film, t, p_liquid));
    let air = Mols::from_fn(chem.ns(), |kk| if chem.phase(kk, t) == Phase::Gas { seen(kk) } else { f64::INFINITY });
    let ground = Mols::from_fn(chem.ns(), |x| moves.amount(w, Node::ground(i), x));
    Around { t, liquid, soak, light: w.light[i], gas, thirst: lost, pores: film, air, ground, tick: w.month() }
}

/// The film of a leaf's pores at `t` K for the vapour of the key liquid `liquid`, per mol a s of the gas `gas` they take
/// in where the air near the leaf holds `p_gas` Pa of it, mol K/(Pa s) per mol/s, in the form of the air's own film
/// (`Config::evap`: e = film (p_sat − p) / T): the gas goes in down its drawdown inside the leaf (`Physics::drawdown`
/// of the air's), the vapour out by the same pores at its diffusivity, whose ratio to the gas's is the square root of
/// the ratio of their molar masses (Graham's law; the transpiration ratio of Cowan and Farquhar 1977 and Farquhar and
/// Sharkey 1982).
pub fn pores(chem: &Chemistry, ph: &crate::Physics, (liquid, gas): (usize, usize), t: f64, p_gas: f64) -> f64 {
    (chem.subs[gas].molar_mass / chem.subs[liquid].molar_mass).sqrt() * t / (ph.drawdown * p_gas).max(1e-300)
}

/// The key liquid `liquid` a leaf at `t` K loses as vapour per mol of the gas it takes in, mol, where its pores' film is
/// `film` (`pores`) and the air near it holds `p_liquid` Pa of the vapour: the film times the vapour's deficit
/// (saturation at the leaf, `Chemistry::p_sat`, less the air's) over the temperature.
pub fn thirst(chem: &Chemistry, liquid: usize, film: f64, t: f64, p_liquid: f64) -> f64 {
    film * (chem.p_sat(liquid, t) - p_liquid).max(0.0) / t
}
