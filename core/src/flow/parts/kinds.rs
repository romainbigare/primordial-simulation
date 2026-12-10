//! The parts of a cell: what each holds, the pieces the laws read and the mixed state of a node.

use crate::chem::Heat;
use crate::flow::scratch::{Latent, Scratch};
use serde::{Deserialize, Serialize};

/// The land part, the liquid's top layer and its deep, in `Parts` and `Mixed`, and how many parts there are.
pub(in crate::flow) const LAND: usize = 0;
pub(in crate::flow) const TOP: usize = 1;
pub(in crate::flow) const DEEP: usize = 2;
pub(in crate::flow) const PARTS: usize = 3;

/// How a cell's matter and heat lie between its parts, saved with the world: the share of the cell's area under its
/// liquid, as last found (the land the rest); each part's heat, J, and mol of each substance (`amt[k]`), [land, top,
/// deep], as Flow last set them; and each part's temperature, K, and the substance on its plateau with its molten
/// share, as the last `solve` found them (what life reads, `World::thaw_last`), and the room the land's pores have
/// left, m³ (the liquid of the cell fills the pores under its liquid and what the land's hold before it stands, `room`,
/// `Scratch::dry`). A part that holds nothing is not there: a cell all under its liquid has no land, a liquid shallower
/// than `h_mix` no deep. And the share of the minerals of growth that stays dissolved in each part (`dissolved`), as the
/// node's (`State::dissolved`) found at each full build of the state and kept until the next.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) struct Parts {
    pub(in crate::flow) wet: f64,
    pub(in crate::flow) heat: [f64; PARTS],
    pub(in crate::flow) amt: Vec<[f64; PARTS]>,
    pub(in crate::flow) t: [f64; PARTS],
    pub(in crate::flow) on: [Option<(usize, f64)>; PARTS],
    pub(in crate::flow) dry: f64,
    pub(in crate::flow) free: [f64; PARTS],
}

impl Parts {
    /// Does it have land (its liquid covers less than all of the cell)?
    pub(in crate::flow) fn land(&self) -> bool {
        self.wet < 1.0
    }
    /// Does its liquid have a deep (that part holds any matter)?
    pub(in crate::flow) fn deep(&self) -> bool {
        self.amt.iter().any(|a| a[DEEP] > 0.0)
    }
    /// The part that holds the ground under the liquid: its deep where it has one, else its top.
    pub(in crate::flow) fn bottom(&self) -> usize {
        if self.deep() {
            DEEP
        } else {
            TOP
        }
    }
    /// The share of the cell's area of part `q`: the liquid's top and deep lie over the same ground.
    pub(in crate::flow) fn share(&self, q: usize) -> f64 {
        if q == LAND {
            1.0 - self.wet
        } else {
            self.wet
        }
    }
    /// The share of the cell's ground (its bed's skin and fixed solids) part `q` holds: the land its area's, the
    /// liquid's bottom the rest.
    pub(in crate::flow) fn ground(&self, q: usize) -> f64 {
        if q == LAND {
            1.0 - self.wet
        } else if q == self.bottom() {
            self.wet
        } else {
            0.0
        }
    }
}

/// A part as the air's step reads it (`air::surf::Surf::of_part`), as the last `solve` found it: its share of the
/// cell's area and of its ground (`Parts::ground`), its mol of each substance, its heat, J, and heat capacity, J/K; its
/// temperature, K, plateau's substance (or `NONE`) and molten share, and fusion enthalpy held (`Latent`); its soft cover
/// (`Scratch::cover`), reflectance, and pore space as a depth over its area, m; the layers of the part under it,
/// which its reflectance sees through (the top's deep, `land::layers`); and its cell's share of the minerals of growth
/// that stays dissolved (`State::dissolved`).
#[derive(Clone, Debug)]
pub(in crate::flow) struct Piece {
    pub(in crate::flow) share: f64,
    pub(in crate::flow) ground: f64,
    pub(in crate::flow) amt: Vec<f64>,
    pub(in crate::flow) heat: f64,
    pub(in crate::flow) cap: f64,
    pub(in crate::flow) tg: f64,
    pub(in crate::flow) pk: usize,
    pub(in crate::flow) phi: f64,
    pub(in crate::flow) latent: Latent,
    pub(in crate::flow) cover: [f64; 3],
    pub(in crate::flow) alb: f64,
    pub(in crate::flow) pd: f64,
    pub(in crate::flow) below: [f64; 6],
    pub(in crate::flow) free: f64,
}

impl Piece {
    /// The mol of substance `k` (`sp`) it holds liquid, by its temperature and plateau (`Sp::liquid`).
    pub(in crate::flow) fn liquid(&self, k: usize, sp: &crate::flow::scratch::Sp) -> f64 {
        self.amt[k] * sp.liquid(self.tg, self.molten(k), self.free)
    }
    /// The share of substance `k` it holds molten, by its plateau and the substances molten in it.
    pub(in crate::flow) fn molten(&self, k: usize) -> f64 {
        if self.pk == k {
            self.phi
        } else {
            self.latent.molten.has(k) as u8 as f64
        }
    }
    /// The heat a mol of substance `k` (`sp`) holds in it, J: its heat capacity times its temperature and the fusion
    /// enthalpy of its molten share.
    pub(in crate::flow) fn heat_of(&self, k: usize, sp: &crate::flow::scratch::Sp) -> f64 {
        sp.carried(self.tg, self.molten(k))
    }
}

/// A cell's parts as the last `solve` found them (`Piece`), and the heat conductance between its land and its liquid's
/// top, W/K (`conductance`); the parts that solve left and the node's row it found (`row`), which a solve of the same
/// parts and node finds again.
#[derive(Clone, Debug)]
pub(in crate::flow) struct Mixed {
    pub(in crate::flow) piece: [Piece; PARTS],
    pub(in crate::flow) link: f64,
    pub(super) solved: Parts,
    pub(super) row: Vec<f64>,
}

impl Mixed {
    /// The temperature of its liquid, K: its parts' by the liquid each holds (`Piece::liquid`), its top's where none
    /// holds any.
    pub(in crate::flow) fn liquid_t(&self, sp: &[crate::flow::scratch::Sp]) -> f64 {
        let held = self.piece.each_ref().map(|p| (0..p.amt.len()).map(|k| p.liquid(k, &sp[k])).sum::<f64>());
        let all = held[LAND] + held[TOP] + held[DEEP];
        if all > 0.0 {
            (held[LAND] * self.piece[LAND].tg + held[TOP] * self.piece[TOP].tg + held[DEEP] * self.piece[DEEP].tg) / all
        } else {
            self.piece[TOP].tg
        }
    }
    /// Does it face the air with two parts, its land and its liquid's top (else the top alone)?
    pub(in crate::flow) fn two_faces(&self) -> bool {
        self.piece[LAND].share > 0.0
    }
}

/// Does cell `i` stand as parts?
#[inline]
pub(in crate::flow) fn has(s: &Scratch, i: usize) -> bool {
    s.state.parts.get(i).is_some_and(Option::is_some)
}
