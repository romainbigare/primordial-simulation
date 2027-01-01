//! What life shares: the causes it dies of (the cover's books count what it loses by them, `Counters::cover_lost`), the
//! liquid share of living tissue and what it takes to break it (laws.md 3).

/// Causes of death, the places of `Counters::cover_lost` and (to `AGE`) `Counters::takers_died`: a store below its safe minimum; a key liquid froze; upkeep not
/// paid; taken by a taker (`contract::take`).
pub const LACK: u8 = 0;
pub const PHASE: u8 = 1;
pub const SPENT: u8 = 2;
pub const TAKEN: u8 = 3;
/// Broken loose by work pressed on its cell (`contract::press`).
pub const BROKEN: u8 = 4;
/// Worn out by living (its wear, `cover::live`).
pub const AGE: u8 = 5;
/// Its ground lay under the standing liquid past its roots' reach until its store was spent (`cover::upkeep`).
pub const DROWNED: u8 = 6;
/// Burnt or scorched to death by a flame (`flame`).
pub const FLAME: u8 = 7;
/// Crushed under a boot (`Act::Slay` of a stomp).
pub const CRUSHED: u8 = 8;
/// How many causes of death there are (`LACK` to `CRUSHED`): the size of `Counters::cover_lost` and `takers_died`.
pub const DEATHS: usize = 9;
/// The liquid share of living tissue: a kg of matter makes 1 / (1 - this) kg of living tissue (`Cover::living`).
pub const WET_TISSUE: f64 = 0.75;

/// The living mass of `mol` mol of body matter of molar mass `mm` kg/mol, kg: the matter with the liquid of living tissue
/// (`WET_TISSUE`).
#[inline]
pub fn living_kg(mol: f64, mm: f64) -> f64 {
    fresh_kg(mol * mm)
}

/// The weight fresh of `kg` kg dry, kg: with the liquid of living tissue (`WET_TISSUE`).
#[inline]
pub fn fresh_kg(kg: f64) -> f64 {
    kg / (1.0 - WET_TISSUE)
}

/// The energy to break amounts `a` of living things (mol of each substance), J: each part's volume times its breaking
/// stress, the body matter as living tissue (soft, with its liquid, `WET_TISSUE`) at `rho_body`, and the solids life
/// builds (`Chemistry::materials`) at their own density; fuel is held inside the tissue and adds nothing.
pub fn breaking(chem: &crate::chem::Chemistry, ph: &crate::Physics, a: &[f64]) -> f64 {
    let Some(m) = chem.matter() else { return 0.0 };
    let stress = |v: f64, k: usize| v * chem.subs[k].rupture;
    let soft = stress(living_kg(a[m], chem.subs[m].molar_mass).max(0.0) / ph.rho_body, m);
    chem.materials().map(|k| stress(a[k].max(0.0) * chem.subs[k].molar_mass / chem.subs[k].density[0], k)).fold(soft, |s, x| s + x)
}
