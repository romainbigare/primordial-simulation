//! The terrain's channels as a shell draws them (laws.md 1.2): the liquid each sample passes on runs along its way
//! (`Samples::to`), drawn as a curve from the middle of the way into it (from its neighbour upstream that the most drains
//! through, `Samples::main`) to the middle of its own, bent at its centre (a quadratic Bézier), and on to the line of
//! the next sample where that one's main way comes from elsewhere (a tributary joins); a sink of the open low ground
//! that liquid runs into ends the curve at its centre, under the low ground's liquid. The line swings about that curve
//! in its bends (`bends`, `belt`). A channel is as wide as the channel law makes its discharge (`Physics::channel`:
//! width = w0 × discharge^b), and what a m² drained passes on never passes `MOST_RUNOFF`, so a channel of drained area
//! a covers no point farther than w0 × (`MOST_RUNOFF` a)^b / 2 from its line (its reach). Each texel indexes the two nearest
//! distinct channels that reach it. A channel claims its bed and the neighbouring texels; outside those the distance
//! is relative to its reach. Each line retains its own sample and signed distance, so a shell can join their beds
//! after finding the width and position of both at the point. A channel a shell may draw as
//! a line wider than itself (its drained area at least `SHOW_M` × the texel's size over `TEXEL_PX_MOST` ×
//! `WET_TIMES`) reaches as far as the widest line the shell draws it as on these texels too (`line_reach`). Each
//! number is a function of the seed, the map and the place alone.

mod blocks;
mod code;
mod field;
mod geometry;
mod law;
mod near;
#[cfg(test)]
mod tests;

pub(in crate::ground) use blocks::{each_block, Piece};
pub(in crate::ground) use code::code;
pub(in crate::ground) use field::{Channels, Field, Near, Window};
use geometry::banks_read;
pub(in crate::ground) use geometry::{base, most_drained, to_segment};
pub use law::{held_flow, Law, ALONG_WRAP_M, LINE_GROW, LINE_MOST, LINE_PX, SHOW_M, STEP_MOST, TYPICAL_RUNOFF};
use law::{CLAIM_TEXELS, CSS_TEXELS_MOST, HALF_DIAGONAL, LEAST_TEXELS, LINE_MARGIN, NEAREST_TIE, NEXT_OFF, SPAN, TEXEL_PX_MOST, WET_TIMES};
pub(in crate::ground) use law::{MOST_RUNOFF, NO_CHANNEL_M};
