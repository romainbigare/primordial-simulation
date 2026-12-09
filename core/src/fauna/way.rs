//! The way to the liquid (laws.md 3b): a member whose cell cannot meet its need of liquid walks to the nearest cell with
//! open liquid (`contract::to_liquid`) and back, as often as its need and the share of its mass it can lose as liquid
//! between drinks ask; the way is work it burns by the law of walking. What the day's hours cannot walk stays unmet.

use crate::units::DAY;

/// What a slot fetches by the way: the liquid, mol, and the work of the walks, J, over the month.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Fetched {
    pub mol: f64,
    pub work: f64,
}

/// A slot of `n` members of `m` kg living, walking at `speed` m/s at `per_m` J a m, short of `short` mol of the key
/// liquid (of molar mass `molar`, kg/mol) over `days` days, the nearest open liquid `way` m off: each trip there and back
/// brings what a member can lose between drinks, `dry_most` × m kg (a drink, `drinks`); it walks as many trips as its
/// shortfall asks, no more than fill the day at its speed. Returns what it fetches and the work of its walks.
pub fn fetch((n, m, speed, per_m): (f64, f64, f64, f64), (short, molar, days): (f64, f64, f64), way: f64, dry_most: f64) -> Fetched {
    if short <= 0.0 || n <= 0.0 || !way.is_finite() {
        return Fetched::default();
    }
    let (carry, trip) = (dry_most * m, 2.0 * way);
    if trip <= 0.0 {
        return Fetched { mol: short, work: 0.0 };
    }
    let most = if speed > 0.0 { DAY * speed / trip } else { 0.0 };
    let trips = drinks((n, m), (short, molar, days), dry_most).min(most);
    Fetched { mol: trips * carry * n * days / molar, work: trips * trip * per_m * n * days }
}

/// The drinks a member of a slot of `n` members of `m` kg living takes a day where it drinks `mol` of the key liquid
/// (of molar mass `molar`, kg/mol) over `days` days: each drink is what a member can lose between drinks, `dry_most` × m kg.
pub fn drinks((n, m): (f64, f64), (mol, molar, days): (f64, f64, f64), dry_most: f64) -> f64 {
    mol * molar / (n * days) / (dry_most * m)
}
