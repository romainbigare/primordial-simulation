//! The terrain's channels as a shell draws them (laws.md 1.2): the liquid each sample passes on runs along its way
//! (`Samples::to`), drawn as a curve from the middle of the way into it (from its neighbour upstream that the most drains
//! through, `Samples::main`) to the middle of its own, bent at its centre (a quadratic Bézier), and on to the line of
//! the next sample where that one's main way comes from elsewhere (a tributary joins); a sink of the open low ground
//! that liquid runs into ends the curve at its centre, under the low ground's liquid. The line swings about that curve
//! in its bends (`bends`, `belt`). A channel is as wide as the channel law makes its discharge (`Physics::channel`:
//! width = w0 × discharge^b), and what a m² drained passes on never passes `MOST_RUNOFF`, so a channel of drained area
//! a covers no point farther than w0 × (`MOST_RUNOFF` a)^b / 2 from its line (its reach). Of the channels whose reach, grown by half the texel's diagonal, touches the texel, a texel keeps the one whose distance over the larger of its reach and the texel's size is least: the one that
//! covers it first as the flux grows, or, where every channel is narrower than a texel, the nearest; but a line whose
//! bed, widened by `CLAIM_TEXELS`, covers the texel's centre is as near as can be, so a rill keeps the texels it runs
//! through and those about them however wide the river whose reach they lie in (a shell blends four texels, all of the
//! one line); a tributary takes no texel in the bed of the channel it joins; it keeps that
//! channel's sample, its distance to its line, signed by the side the texel lies on, of the line's nearest point how
//! far along the channel it lies, and its distance to the line without its bends (its curve and its wander alone:
//! from afar a shell draws a channel as a line wider than its bends, about that one). A channel a shell may draw as
//! a line wider than itself (its drained area at least `SHOW_M` × the texel's size over `TEXEL_PX_MOST` ×
//! `WET_TIMES`) reaches as far as the widest line the shell draws it as on these texels too (`line_reach`). Each
//! number is a function of the seed, the map and the place alone.

mod code;
mod field;
mod geometry;
mod law;
mod near;
#[cfg(test)]
mod tests;

pub(in crate::ground) use code::{code, names};
pub(in crate::ground) use field::{Channels, Field, Near, Window};
use geometry::banks_read;
pub(in crate::ground) use geometry::{base, most_drained, to_segment};
pub use law::{held_flow, Law, ALONG_WRAP_M, LINE_GROW, LINE_MOST, LINE_PX, SHOW_M, STEP_MOST, TYPICAL_RUNOFF};
use law::{
    CLAIM_TEXELS, CSS_TEXELS_MOST, HALF_DIAGONAL, LEAST_TEXELS, LINE_MARGIN, NEAREST_TIE, NEXT_OFF, OTHER_CLAIMS, SPAN, TEXEL_PX_MOST,
    WET_TIMES,
};
pub(in crate::ground) use law::{MOST_RUNOFF, NO_CHANNEL_M};
