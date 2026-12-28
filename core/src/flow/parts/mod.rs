//! A cell's parts (laws.md 1.1): the ground of a cell with liquid standing on it is a short list of parts under one
//! air, each with its own heat: its land, where its own ground lies above the liquid that stands over its pores
//! (`curve::Curve::wet`), the liquid's top layer down to `h_mix` under its level, and its deep below that. The land and
//! the top face the air, each with its own heat, phases, soft cover and reflectance: a mosaic of tiles (Avissar and
//! Pielke 1989; Koster and Suarez 1992); the deep swaps liquid with the top through the thermocline (`deep`), as the mixed
//! layer of a slab model does with the liquid under it (Hansen et al. 1984). The store holds the cell's one ground node;
//! Flow keeps how its matter and heat lie between the parts (`Parts`), finds each one's state from them (`solve`), and
//! from them the node's state that every other law reads (`row`). What other laws move is shared between the parts
//! (`moves::reconcile`); what Flow moves of one part it books there.

mod create;
mod deep;
mod kinds;
mod moves;
mod node;
mod solve;
mod view;

use create::piece;
pub(in crate::flow) use create::{create, find_dissolved};
pub(super) use deep::mix;
pub(crate) use kinds::Parts;
pub(in crate::flow) use kinds::{has, Mixed, Piece, DEEP, LAND, PARTS, TOP};
pub(super) use moves::{after_air, drain_land, to_liquid, Leaves};
pub(in crate::flow) use solve::{catch_up, dissolved, solve_nodes};
use solve::{stands, Found};
pub(super) use view::{amounts, liquid_movable, pores_first, under_liquid};
