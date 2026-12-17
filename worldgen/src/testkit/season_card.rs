//! The season card: the test card's island (`card`) at latitudes where the ground freezes, in July with a row of closed stands of tall trees of the two kinds
//! of leaf side by side (trees of thin leaves that fall in the cold, trees of thick leaves that stay, and both in one square), a row of the same as open
//! stands over a sward, and two stands of trees of thick leaves on the high ground, where the snow lies first; bare ground about them. It is for the page to
//! play month by month: the climate, the turn and fall of the leaves and the snow that lies on it are the core's, not set by hand (`ew card --season`).

use super::card::{set, Square, Squares, Stand, ONE, PLAIN, SWARD, TREES};
use pcore::{Config, World};

/// The row of the hardy trees of wet ground, whose thin leaves fall in the cold season.
const FALLING_TREES: usize = 6;

/// The latitudes of the season card's island, degrees: the ground freezes from December, so snow lies.
const SEASON_LATITUDES: (f64, f64) = (47.0, 49.3);
/// The month the season card is set in: July (the page names a month by the world's time: 6 of 12 months).
const SEASON_MONTH: u64 = 6;
/// The built cover, kg per m², and the height, m, of the season card's closed stands of tall trees.
const SEASON_KG: f64 = 6.0;
const SEASON_TALL: f64 = 8.0;
/// A stand of tall trees of the season card: of thin leaves (they fall in the cold season), of thick leaves (they stay), `kg` per m².
const fn leaves(row: usize, kg: f64) -> Stand {
    Stand { row, kg, tall: Some(SEASON_TALL), groups: ONE }
}
/// The season card's squares: in the first row a closed stand of trees of thin leaves, a stand of both kinds and a closed stand of trees of
/// thick leaves, side by side; in the second the same three as open stands over a sward; in the third, on the high ground of the rise, where the
/// cold is hardest and trees of thin leaves do not live, two stands of trees of thick leaves under the snow; the rest bare ground.
pub const SEASON_SQUARES: Squares = [
    [
        Square { stands: &[leaves(FALLING_TREES, SEASON_KG)], ..PLAIN },
        Square { stands: &[leaves(FALLING_TREES, 0.5 * SEASON_KG), leaves(TREES, 0.5 * SEASON_KG)], ..PLAIN },
        Square { stands: &[leaves(TREES, SEASON_KG)], ..PLAIN },
        PLAIN,
        PLAIN,
        PLAIN,
    ],
    [
        Square { stands: &[leaves(FALLING_TREES, 3.0), SWARD], ..PLAIN },
        Square { stands: &[leaves(FALLING_TREES, 1.5), leaves(TREES, 1.5), SWARD], ..PLAIN },
        Square { stands: &[leaves(TREES, 3.0), SWARD], ..PLAIN },
        PLAIN,
        PLAIN,
        PLAIN,
    ],
    [
        PLAIN,
        PLAIN,
        Square { stands: &[leaves(TREES, SEASON_KG)], ..PLAIN },
        Square { stands: &[leaves(TREES, SEASON_KG)], ..PLAIN },
        PLAIN,
        PLAIN,
    ],
    [PLAIN, PLAIN, PLAIN, PLAIN, PLAIN, PLAIN],
];

/// The season card: the island of `SEED` with the stands of `SEASON_SQUARES`, set a month before July (`SEASON_MONTH`) as `set` makes it and
/// stepped once by the laws, so that what the page shows of it as it opens, the crowns and the leaves, is what the laws give and not what was set.
pub fn season_card() -> World {
    let cfg = Config { lat_south: SEASON_LATITUDES.0, lat_north: SEASON_LATITUDES.1, ..Default::default() };
    let mut w = set(&SEASON_SQUARES, SEASON_MONTH - 1, cfg);
    pcore::step(&mut w);
    w
}
