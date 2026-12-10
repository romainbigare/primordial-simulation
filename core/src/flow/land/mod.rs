//! Ground nodes: heat capacity and temperature on the melting plateaus (`ground_state`), phases, the surface and
//! heads, and heat conducted sideways (`conduct`).

mod node;
mod state;
mod conduct;
mod pores;

pub(in crate::flow) use node::{NONE, molten, wet, shares_now, rise, lift, boil_off, dissolved_in, solid, t_now};
use node::dissolved;
pub(in crate::flow) use state::{ground_state, cells_state, take_row, STATE_ROW, row_len, node_state, melts, thaw_at};
pub(in crate::flow) use conduct::{conduct, layers, reflectance, column};
use conduct::surface_of;
pub(in crate::flow) use pores::{wet_share, standing, filled, bottom, table};

