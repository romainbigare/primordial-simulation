//! Ground nodes: heat capacity and temperature on the melting plateaus (`ground_state`), phases, the surface and
//! heads, and heat conducted sideways (`conduct`).

mod conduct;
mod node;
mod pores;
mod state;

use conduct::surface_of;
pub(in crate::flow) use conduct::{column, conduct, layers, reflectance};
use node::dissolved;
pub(in crate::flow) use node::{boil_off, dissolved_in, lift, molten, rise, shares_now, solid, t_now, wet, NONE};
pub(in crate::flow) use pores::{bottom, filled, standing, table, wet_share};
pub(in crate::flow) use state::{cells_state, ground_state, melts, node_state, row_len, take_row, thaw_at, STATE_ROW};
