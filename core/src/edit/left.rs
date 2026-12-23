//! What a flood's course leaves for the flood path (`World::flood`): its flooded samples (`Flooded`) and the rest
//! (`Left`).

use super::course::Bank;
use super::logs::Felled;
use std::collections::BTreeMap;

/// A land sample a flood ran over (deeper than `FLOODED_LEAST_M`): its place among the samples, its cell, its centre in
/// squares, the highest level the flood's surface stood at over it, m, the deepest it stood over the ground (its head,
/// m), how long it stood deeper than the plants' roots, s, how deep it stands at the course's end, m, its rank, 0 where
/// the flood ran fastest, 1 where it stood still (`World::scour`), and over its banks the most of its depth squared
/// times its speed squared, m⁴/s², the way it ran then (a unit vector east and south) and the most of its speed
/// squared, m²/s² (`World::break_under`).
pub(super) struct Flooded {
    pub k: usize,
    pub cell: usize,
    pub place: [f64; 2],
    pub level: f64,
    pub head: f64,
    pub deep_s: f64,
    pub end: f64,
    pub rank: f64,
    pub push: f64,
    pub rush: f64,
    pub dug: f64,
}

impl Flooded {
    /// The share of the plants over the sample that die. Their roots, `Config::edit_drown_m` deep, stood under the
    /// liquid for the time t₁ its course ran deeper than that; then the sheet it left, h deep at its end, stands over
    /// their base, falling as it drains as exp(−t / τ) (τ `Config::edit_sheet_days`), for t₂ = τ ln(1 + h / z) more.
    /// Flooded roots die at the rate 1 / D (D `Config::edit_drown_days`: Kozlowski 1997, a week or two of flooded roots
    /// kills most trees, a saline flood sooner), so the share 1 − exp(−(t₁ + t₂) / D) dies:
    /// 1 − exp(−t₁ / D) (1 + h / z)^(−τ / D).
    pub(super) fn drown_share(&self, cfg: &crate::Config) -> f64 {
        let days = cfg.edit_drown_days * crate::units::DAY;
        1.0 - (-self.deep_s / days).exp() * (1.0 + self.end / cfg.edit_drown_m).powf(-cfg.edit_sheet_days / cfg.edit_drown_days)
    }
}

/// What a course leaves when it ends (`World::flood`): the key liquid (`liquid`); its land samples flooded deeper than
/// `FLOODED_LEAST_M` (`flooded`); the volume each sample of its set gained over the course (lost where under none), m³;
/// the depth of the liquid over each sample of its set at its end, m; the liquid an edit puts straight into each cell's
/// ground, m³ (a deluge's: what soaked in, what fell on the open liquid); and each sample of the open liquid the flood
/// ran into with what it laid there, m³ (none in a body a surge rose from: what ran back into it is its own liquid); the
/// bodies its surges rose from; what it did to the takers of each cell it ran over (`World::caught`); whether it was a
/// surge (`Course::landing`: its surface is the open liquid's level run up the land, not a sheet running down it); and
/// what its scour laid on each land sample, m (`World::scour_flood`); the logs its course made, where they came to
/// rest (`World::lay_logs`); and the strips of bank its swollen channels took.
pub(super) struct Left {
    pub liquid: usize,
    pub flooded: Vec<Flooded>,
    pub stands: Vec<(usize, f64)>,
    pub ends: Vec<(usize, f64)>,
    pub put: Vec<(usize, f64)>,
    pub offshore: Vec<(usize, f64)>,
    pub bodies: Vec<u32>,
    pub caught: BTreeMap<usize, super::caught::Ladder>,
    pub surge: bool,
    pub laid: Vec<(usize, f64)>,
    pub logs: Vec<Felled>,
    pub banks: Vec<Bank>,
}
