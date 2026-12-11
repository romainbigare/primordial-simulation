//! What Flow keeps from one step to a later one, saved with the world.

use crate::bits::Bits;
use serde::{Deserialize, Serialize};

/// The fusion enthalpy a ground node holds off a plateau, and the temperatures between which it holds it.
#[derive(Clone, Debug)]
pub(in crate::flow) struct Latent {
    /// Fusion enthalpy held by what is molten, J
    pub(in crate::flow) held: f64,
    /// Off a plateau, the node keeps `held` while its temperature is in [`span[0]`, `span[1]`), K: the melting points
    /// below and above as its last solve found them (none: infinite; empty before its first); and the fusion
    /// enthalpy of the plateaus there, J
    pub(in crate::flow) span: [f64; 2],
    pub(in crate::flow) lat: [f64; 2],
    /// What is at or over its melting point, one bit per substance (`melted`)
    pub(in crate::flow) molten: Bits,
}

/// The bonded ground of a ground node as of the last refresh (liquid wears `vol`).
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub(in crate::flow) struct Bed {
    /// Volume, m³
    pub(in crate::flow) vol: f64,
    /// Mean reflectance
    pub(in crate::flow) refl: f64,
    /// Mean heat conductivity by volume, W/(m K)
    pub(in crate::flow) cond: f64,
}

/// What Flow keeps from one step to a later one, saved with the world: the plateaus of its ground nodes (the one ground
/// temperature, `World::t_ground_last`), the clouds, and what its last refresh found present.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(in crate::flow) struct State {
    /// Temperature of each ground node, K.
    pub(in crate::flow) tg: Vec<f64>,
    /// Substance held at its melting point in each ground node (or `NONE`), and its molten share.
    pub(in crate::flow) pk: Vec<usize>,
    pub(in crate::flow) phi: Vec<f64>,
    /// Of the clouds of each air node: the share of its sky they cover, and their optical depth to sunlight there
    /// (`exchange::cloud`).
    pub(in crate::flow) cloud: Vec<[f64; 2]>,
    /// Substances present in loose ground, in order (`refresh`; exchange and liquid add new ones).
    pub(in crate::flow) loose: Vec<usize>,
    /// Loose substances that stay solid and cannot evaporate, and the others in order of melting point.
    pub(in crate::flow) fixed: Vec<usize>,
    pub(in crate::flow) vary: Vec<usize>,
    /// Volume of the `fixed` solids of each ground node, and volume × reflectance, m³.
    pub(in crate::flow) fix: Vec<[f64; 2]>,
    /// Substances present in bonded ground, and in the air (more than the rounding of its sums, or able to evaporate into it).
    pub(in crate::flow) bedk: Vec<usize>,
    pub(in crate::flow) gas: Vec<usize>,
    /// Bonded ground of each ground node.
    pub(in crate::flow) bed: Vec<Bed>,
    /// Of each ground node, the share of the minerals of growth in it that stays dissolved in its liquid, the rest
    /// held on the exchange sites of its loose ground, as the last build of its state found it (`land::dissolved`).
    pub(in crate::flow) dissolved: Vec<f64>,
    /// Of each ground node whose own ground lies partly under its liquid, how its matter and heat lie between its land
    /// and its liquid (`parts::Parts`); none for a node that is one.
    pub(in crate::flow) parts: Vec<Option<crate::flow::parts::Parts>>,
    /// Of each cell, what its part of each body of standing liquid holds of what stands over its pores (`Holding`), as the
    /// last runoff's pass left it (`runoff::stand`): the share of a cell's liquid each of its bodies has.
    pub(in crate::flow) held: Vec<Holding>,
    /// Of each cell, the liquid an edit laid over its ground and left standing there, m³ (`flow::lay_sheet`; empty
    /// where none): the runoff's settle over no time keeps it, a pass over a month's time runs it off (`runoff::surface`).
    pub(in crate::flow) sheet: Vec<f64>,
    /// Of each ground node, the key liquid in the top layer of its loose ground (`Physics::evap_layer`), mol, and the
    /// liquid the whole node held when this was last settled, mol (`layers`). The layer is a part of the node's liquid,
    /// not more of it; empty before the first air step.
    pub(in crate::flow) layers: Vec<[f64; 2]>,
}

/// What a cell's parts of the bodies hold (`State::held`): the pond of each part (`curve::Curve::ponds`, in their
/// order), and what each holds, m³.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub(in crate::flow) struct Holding {
    pub(in crate::flow) ponds: Vec<u32>,
    pub(in crate::flow) m3: Vec<f64>,
}
