//! The test card: a small island whose squares are set by hand, each a kind of stand or ground the map draws, so a
//! picture of the map before and after a change of the page shows the same scene whatever the laws do (`ew card`, the
//! scene sets `card` and `card_ground` of `web/look`). It is not stepped: the page shows it as it is set. It is made in
//! under a second and holds every kind of ground the ground's program draws: closed and open stands, swards and bare
//! ground, snow, ice, ground a flood covers and leaves, ground that flames burnt and flames burning now, and streams from the
//! rise to the open liquid on the terrain's own ways (`STREAMS`); the terrain gives the rock, the crags, the gullies, the dry
//! coast and the shore. For any change of the ground's look or cost, take the card set first.

use super::{hold_ground, one_rise_in, put, put_kg_m2, LIQUID};
use crate::life::KINDS;
use pcore::cover::{Parts, WALL};
use pcore::{Config, World};

/// The island the card stands on: one rise of seed `SEED` on `SIDES` squares (`one_rise`), whose land holds a block of
/// `CARD` squares from square `FROM` (column, row).
const SEED: u64 = 2;
const SIDES: (usize, usize) = (12, 10);
pub const FROM: (usize, usize) = (3, 3);
const CARD: (usize, usize) = (6, 4);

/// The rows of the starting kinds the card's stands are of (`life::KINDS`): small herbs, herbs, trees, trees of wet
/// ground, woody plants of dry ground, tall soft plants.
const SMALL_HERBS: usize = 0;
const HERBS: usize = 1;
pub(super) const TREES: usize = 2;
const WET_TREES: usize = 3;
const DRY_WOODY: usize = 4;
const TALL_SOFT: usize = 5;

/// A stand of the card: of the starting kind of row `row`, `kg` per m² of its ground, its large plants `tall` m (none:
/// its plants as they are founded), and its groups, each its share of the stand's built cover and its plant's mass
/// against the large plant's.
pub struct Stand {
    pub row: usize,
    pub(super) kg: f64,
    pub tall: Option<f64>,
    pub(super) groups: &'static [(f64, f64)],
}

/// One group, all of the stand.
pub(super) const ONE: &[(f64, f64)] = &[(1.0, 1.0)];
/// Four groups of a closed stand: the large plants hold most of it, the saplings and seedlings under them little.
const FOUR: &[(f64, f64)] = &[(0.7, 1.0), (0.2, 0.25), (0.07, 0.04), (0.03, 0.004)];

/// A sward of herbs under a stand or alone.
pub(super) const SWARD: Stand = Stand { row: HERBS, kg: 0.3, tall: None, groups: ONE };
/// The ground temperature of a square in the cold season, K: its coldest night below the trees' frost gene, so a kind of thin leaves
/// stands bare, and below the liquid's melting point, so the snow laid on it lies.
pub const COLD_K: f64 = 262.0;
/// The ground temperature of every other square of the card, K: late summer's.
pub const WARM_K: f64 = 290.0;
/// The snow laid on a cold square, kg per m² (as liquid).
const SNOW_KG: f64 = 60.0;

/// What a square of the card holds: its stands, whether it is in the cold season with snow on it or frozen over a thick ice, what
/// flames did on it, and whether a flood stands on it.
pub struct Square {
    pub stands: &'static [Stand],
    pub cold: bool,
    pub snow: bool,
    pub ice: bool,
    pub flame: Flame,
    pub flood: bool,
}

/// What flames did on a square: nothing, a scar of a burn some months old, or flames burning now over a young scar.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Flame {
    None,
    Scar,
    Burning,
}

/// A square in the warm season with no stands, no ice, no flames and no flood; the squares below change what differs.
pub(super) const PLAIN: Square = Square { stands: &[], cold: false, snow: false, ice: false, flame: Flame::None, flood: false };

/// The squares of a card: the block of `CARD` squares, row by row from `FROM`.
pub(super) type Squares = [[Square; CARD.0]; CARD.1];

/// The card's squares, row by row from `FROM` (`CARD`); the squares about the block keep their bare ground, and the
/// island its shore and the low liquid about it.
pub const SQUARES: Squares = [
    [
        // A tall closed stand of four size groups.
        Square { stands: &[Stand { row: TREES, kg: 25.0, tall: Some(24.0), groups: FOUR }], ..PLAIN },
        // An open stand of tall trees over a sward.
        Square { stands: &[Stand { row: TREES, kg: 3.0, tall: Some(20.0), groups: ONE }, SWARD], ..PLAIN },
        // A young dense stand whose plants are near 4 m (where the page hands plants from one lattice to the next).
        Square { stands: &[Stand { row: TREES, kg: 4.0, tall: Some(4.0), groups: ONE }], ..PLAIN },
        // Tall soft plants.
        Square { stands: &[Stand { row: TALL_SOFT, kg: 3.0, tall: Some(6.0), groups: ONE }], ..PLAIN },
        // Bushes over a sward.
        Square { stands: &[Stand { row: DRY_WOODY, kg: 1.5, tall: Some(1.5), groups: ONE }, SWARD], ..PLAIN },
        // A sward of two kinds.
        Square { stands: &[SWARD, Stand { row: SMALL_HERBS, kg: 0.15, tall: None, groups: ONE }], ..PLAIN },
    ],
    [
        // Bare loose ground.
        Square { stands: &[], ..PLAIN },
        // Trees of wet ground over a sward.
        Square { stands: &[Stand { row: WET_TREES, kg: 12.0, tall: Some(16.0), groups: ONE }, SWARD], ..PLAIN },
        // Snow on a sward.
        Square { stands: &[SWARD], cold: true, snow: true, ..PLAIN },
        // A woody stand in the cold season, without leaves (a kind of thin leaves, which sheds them).
        Square { stands: &[Stand { row: WET_TREES, kg: 12.0, tall: Some(16.0), groups: ONE }], cold: true, ..PLAIN },
        // Tall trees over bushes.
        Square {
            stands: &[
                Stand { row: TREES, kg: 10.0, tall: Some(22.0), groups: ONE },
                Stand { row: DRY_WOODY, kg: 1.0, tall: Some(1.2), groups: ONE },
            ],
            ..PLAIN
        },
        // Ground a flood covers and leaves.
        Square { stands: &[], flood: true, ..PLAIN },
    ],
    [
        // A sward on ground that flames burnt some months ago.
        Square { stands: &[SWARD], flame: Flame::Scar, ..PLAIN },
        // A middle-aged stand of four size groups.
        Square { stands: &[Stand { row: TREES, kg: 6.0, tall: Some(10.0), groups: FOUR }], ..PLAIN },
        // Bare ground high on the rise, under snow.
        Square { stands: &[], cold: true, snow: true, ..PLAIN },
        // Low soft plants over a sward.
        Square { stands: &[Stand { row: TALL_SOFT, kg: 1.0, tall: Some(3.0), groups: ONE }, SWARD], ..PLAIN },
        // Tall bushes.
        Square { stands: &[Stand { row: DRY_WOODY, kg: 3.0, tall: Some(2.5), groups: ONE }], ..PLAIN },
        // A middle-aged stand that flames burn now.
        Square { stands: &[Stand { row: TREES, kg: 6.0, tall: Some(10.0), groups: FOUR }], flame: Flame::Burning, ..PLAIN },
    ],
    [
        // Bare loose ground.
        Square { stands: &[], ..PLAIN },
        // A sward.
        Square { stands: &[SWARD], ..PLAIN },
        // A tall closed stand of trees of wet ground in four size groups.
        Square { stands: &[Stand { row: WET_TREES, kg: 25.0, tall: Some(24.0), groups: FOUR }], ..PLAIN },
        // Snow on a sward.
        Square { stands: &[SWARD], cold: true, snow: true, ..PLAIN },
        // Frozen ground under a thick ice.
        Square { stands: &[], cold: true, ice: true, ..PLAIN },
        // A thin sward.
        Square { stands: &[Stand { row: HERBS, kg: 0.05, tall: None, groups: ONE }], ..PLAIN },
    ],
];

/// The share of its pores' room the loose ground of a warm square with stands holds of the liquid: about as wet as a
/// soil at field capacity, so no kind stands in drought (the card's ground has had no rain).
const WET: f64 = 0.8;

/// The month of the year the card is set in: late summer, as the look's other scenes (9 of 12 months).
const MONTH: u64 = 9;

/// The test card: the island of `SEED` with its soil, set in late summer (`MONTH`), each square of `SQUARES` holding
/// its stands, its ground at `WARM_K` and wet (`wet`), or in the cold season at `COLD_K` with `SNOW_KG` of snow where
/// asked; and Flow's state of it, its streams laid on the terrain's ways.
pub fn card() -> World {
    let mut w = set(&SQUARES, MONTH, Config::default());
    run_streams(&mut w);
    w
}

/// The island of `SEED` of the settings `cfg` with its soil set in month `month` of its first year, each square of `squares` holding its stands, its ground at
/// `WARM_K` and wet (`wet`), or in the cold season at `COLD_K` with `SNOW_KG` of snow where asked; what flames did, what a flood left, and
/// Flow's state of it.
pub(super) fn set(squares: &Squares, month: u64, cfg: Config) -> World {
    let mut w = one_rise_in(SEED, SIDES.0, SIDES.1, cfg);
    crate::life::soil(&mut w, &crate::chemistry0().1.soil);
    w.time = month * w.cfg.calendar().month;
    for (r, row) in squares.iter().enumerate() {
        for (c, sq) in row.iter().enumerate() {
            let i = w.cell_of((FROM.0 + c, FROM.1 + r));
            assert!(w.is_land(i), "square {} {} of the card is land", FROM.0 + c, FROM.1 + r);
            sq.stands.iter().for_each(|s| stand(&mut w, i, s));
        }
    }
    pcore::flow::state(&mut w, true);
    wet(&mut w, squares);
    for (r, row) in squares.iter().enumerate() {
        for (c, sq) in row.iter().enumerate() {
            let i = w.cell_of((FROM.0 + c, FROM.1 + r));
            if sq.snow {
                put_kg_m2(&mut w, LIQUID, i, SNOW_KG);
            }
            if sq.ice {
                put_kg_m2(&mut w, LIQUID, i, ICE_KG);
            }
            hold_ground(&mut w, i, if sq.cold { COLD_K } else { WARM_K });
        }
    }
    // Flow's state found again from the ground as set, so what a shell reads of each cell is the card's.
    pcore::flow::state(&mut w, true);
    burn(&mut w, squares);
    flooded(&mut w, squares);
    w
}

/// The ice laid on an ice square, kg per m² (as liquid): about 3 m thick.
const ICE_KG: f64 = 3000.0;
/// What a flood left on each sample of a flooded square (`Aftermath::flood`): the depth its liquid stands over the ground, the
/// deepest it stood, m, and the dead plants it laid, kg per m².
const FLOODED: [f32; 4] = [2.0, 2.5, 0.3, 1.0];

/// The months since the burn of a scar the card holds.
const SCAR_AGE: f32 = 3.0;
/// The share of a burnt square's land the flame burnt and the share of the soft tissue standing there it killed.
const BURNT: [f32; 2] = [0.9, 0.9];
/// Flames burning now on a square (`pcore::flame::Flamed`): the share of the land alight, its flames' mean length, m, and
/// the ash, the gas and the share of the soft tissue killed so far.
const ALIGHT: pcore::flame::Flamed = pcore::flame::Flamed { share: 0.5, length: 3.0, ash: 0.1, air: 0.3, crown: 0.6 };

/// What flames did, in the tape's own counts (`World::counts`): each scar square its last burn and its age, each burning square
/// that and its flames this month.
fn burn(w: &mut World, squares: &Squares) {
    let n = w.mesh.cells().n();
    w.counts.burnt_age.resize(n, pcore::flame::AGE_MOST);
    w.counts.burnt_last.resize(n, [0.0; 2]);
    w.counts.flame_month.resize(n, Default::default());
    for (r, row) in squares.iter().enumerate() {
        for (c, sq) in row.iter().enumerate() {
            let i = w.cell_of((FROM.0 + c, FROM.1 + r));
            match sq.flame {
                Flame::None => {}
                Flame::Scar => (w.counts.burnt_last[i], w.counts.burnt_age[i]) = (BURNT, SCAR_AGE),
                Flame::Burning => (w.counts.burnt_last[i], w.counts.burnt_age[i], w.counts.flame_month[i]) = (BURNT, 0.0, ALIGHT),
            }
        }
    }
}

/// The floods the card holds, in what the floods leave (`World::aftermath`): each sample of a flooded square holds `FLOODED`.
fn flooded(w: &mut World, squares: &Squares) {
    let s = w.terrain_samples();
    let per_square = (s.across / SIDES.0, s.down / SIDES.1);
    for k in 0..s.h.len() {
        let (c, r) = ((k % s.across / per_square.0).wrapping_sub(FROM.0), (k / s.across / per_square.1).wrapping_sub(FROM.1));
        if squares.get(r).and_then(|row| row.get(c)).is_some_and(|sq| sq.flood) {
            w.aftermath.flood.push((k as u32, FLOODED));
        }
    }
}

/// The streams of the card: each runs from the highest terrain sample of its square (column, row) down the samples' ways
/// to the open liquid, its discharge growing from `SOURCE_SHARE` of `mouth` at its head to `mouth` at its end, m³/s.
const STREAMS: [((usize, usize), f64); 3] = [((6, 5), 12.0), ((4, 4), 1.5), ((7, 4), 0.3)];
/// The share of its mouth's discharge a stream carries at its head.
const SOURCE_SHARE: f64 = 0.005;

/// The streams `STREAMS` laid as the discharge Flow's runoff keeps (`World::discharge`, mol/s) of the samples on their ways: a
/// stream's flow has the course the terrain gives it.
fn run_streams(w: &mut World) {
    let s = w.terrain_samples();
    let per_m3 = 1.0 / w.chem.molar_volume(LIQUID, pcore::chem::Phase::Liquid);
    let per_square = (s.across / SIDES.0, s.down / SIDES.1);
    w.discharge.resize(s.h.len(), 0.0);
    for &((col, row), mouth) in &STREAMS {
        let square = (0..s.h.len()).filter(|&k| (k % s.across / per_square.0, k / s.across / per_square.1) == (col, row));
        let mut k = square.max_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).expect("the stream's square has samples");
        let mut way = vec![k];
        while s.h[k] > 0.0 && s.to[k] != pcore::space::network::NONE && way.len() < s.h.len() {
            k = s.to[k] as usize;
            way.push(k);
        }
        let last = (way.len() - 1).max(1) as f64;
        for (n, &k) in way.iter().enumerate() {
            let share = SOURCE_SHARE + (1.0 - SOURCE_SHARE) * n as f64 / last;
            w.discharge[k] += (mouth * share * per_m3) as f32;
        }
    }
}

/// The loose ground of the card's warm squares that hold stands wetted to `WET` of its pores' room (as Flow found it,
/// `flow::means`); bare ground stays as dry as built (wet bare ground grows mats of moss on the map).
fn wet(w: &mut World, squares: &Squares) {
    let wetted = |&(c, r): &(usize, usize)| !squares[r][c].cold && !squares[r][c].stands.is_empty();
    let squares = (0..CARD.1).flat_map(|r| (0..CARD.0).map(move |c| (c, r))).filter(wetted);
    let cells: Vec<usize> = squares.map(|(c, r)| w.cell_of((FROM.0 + c, FROM.1 + r))).collect();
    let means = pcore::flow::means(w, &cells).expect("Flow's state of the card");
    let per_m = w.chem.molar_volume(LIQUID, pcore::chem::Phase::Liquid);
    for (&i, m) in cells.iter().zip(means) {
        put(w, LIQUID, i, (WET * m.pores - m.pore).max(0.0) * w.mesh.cells().area()[i] / per_m);
    }
}

/// Stand `s` placed in cell `i`: its kind's genes at `kg` per m² (`cover::place`), then its plants set in its groups,
/// the large ones `tall` m (`size_to`).
fn stand(w: &mut World, i: usize, s: &Stand) {
    let k = &KINDS[s.row];
    assert!(pcore::cover::place(w, i, 0, k.genes, s.row as u32, s.kg), "no room for row {} in cell {i}", s.row);
    if let Some(tall) = s.tall {
        size_to(w, i, s.row as u32, s.groups, tall);
    }
}

/// Bisection steps on the large plant's mass (`size_to`): a mass known to 2^-60 of its log range.
const BISECTIONS: usize = 60;
/// The range of a plant's mass `size_to` looks in, kg.
const MASS_KG: (f64, f64) = (1e-6, 1e6);

/// The plants of the slot of starting kind `root` in cell `i` set in `groups` (each its share of the slot's built cover
/// and its plant's mass against the large plant's; `cover::set_plants`), the large plant's mass found so it stands
/// `tall` m (`Cover::height`): each group's count is its built cover over its plant's mass.
fn size_to(w: &mut World, i: usize, root: u32, groups: &[(f64, f64)], tall: f64) {
    let p = Parts::of(&w.chem).expect("chemistry 0 has cover");
    let (mm, rho) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0]);
    let x = w.life.cover(i).held().find(|&x| w.life.cover(i).root[x] == root).expect("the stand's slot");
    let built = w.life.cover(i).built(&mm, x);
    let mut set = |large: f64| {
        let g: Vec<(f64, f64)> = groups.iter().map(|&(share, of)| (share * built / (of * large), share * built)).collect();
        assert!(pcore::cover::set_plants(w, i, root, &g), "the stand's slot");
        w.life.cover(i).height(&w.cfg.phys, &mm, rho, x)
    };
    let (mut lo, mut hi) = (MASS_KG.0.ln(), MASS_KG.1.ln());
    for _ in 0..BISECTIONS {
        let mid = 0.5 * (lo + hi);
        if set(mid.exp()) < tall {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    set(hi.exp());
}
