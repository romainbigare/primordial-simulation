//! The numbers of the channels a shell draws: how wide, how far and how near the line it keeps a texel.

use crate::ground::bends::{BEND_MOST, FLOOD};
use crate::ground::stems::SMOOTH_MOST;

/// The most liquid a m² drained passes on, as a depth, m/s: about the wettest month known on Earth (9.3 m of rain at
/// Cherrapunji, July 1861). No channel is wider than this makes it.
pub(in crate::ground) const MOST_RUNOFF: f64 = 3.6e-6;
/// The share of the reach its tiles hold a channel's line out to that its bed takes at most as a shell draws it
/// (`held_flow`): the rest is room for its bed's variation along it, a bend's pool and the bank's fade.
pub(super) const HELD_SHARE: f64 = 0.5;

/// The most a channel that drains `up` m² is drawn carrying, m³/s, by a channel law whose width goes as the flow to
/// the power `width_exp`: the flow whose bed (`FLOOD` times it wide, `bends::Reaches::bed_of`) takes `HELD_SHARE` of
/// the reach its tiles hold its line out to (`MOST_RUNOFF`), so its banks fall on texels that hold its line. A
/// flood can run more (a surge's water comes from the sea, not from the land drained): what runs past that has left
/// the channel, and its water over the banks is the flood's.
pub fn held_flow(up: f64, width_exp: f64) -> f64 {
    HELD_SHARE.powf(1.0 / width_exp) * MOST_RUNOFF * up / FLOOD
}
/// What a m² of land passes on to the rivers in a year on Earth's mean, as a depth, m/s: 0.27 m a year, about 40,000
/// km³ a year from 1.5e8 km² of land (Dai and Trenberth 2002). The stand-in for a channel's discharge where a number
/// that never changes needs one (its bed, `bends::BED_RUNOFF`; which channels a tile holds as lines).
pub const TYPICAL_RUNOFF: f64 = 8.5e-9;
/// A shell draws a channel no thinner than a line of a few pixels once its discharge passes `TYPICAL_RUNOFF` × this ×
/// the metres a css pixel takes, m: the drained area that shows grows with the metres a pixel takes, so a view shows
/// its main stems and their larger branches, more as it zooms in, and no mesh of rills. A map's choice, set by eye: at
/// `TYPICAL_RUNOFF` the whole of a 22 island (78 m a css pixel) shows the rivers that drain 60 km² or more, a view with
/// a scale bar of 2 km those of 16 km², one of 200 m those of 1.6 km²; a wetter island shows more.
pub const SHOW_M: f64 = 7.5e5;
/// A channel's discharge per m² drained is at most about this many times `TYPICAL_RUNOFF` on a year's mean: the wettest
/// lands pass on 2 to 3 m a year (the Amazon's basin passes on about 1 m).
pub(super) const WET_TIMES: f64 = 10.0;
/// The most screen pixels a texel takes: a page draws a view at the depth whose texels take a pixel (`web/src/ground.ts`
/// `TEXEL_PX`), or coarser where that asks too many tiles: a texel takes at most about 4.
pub(super) const TEXEL_PX_MOST: f64 = 4.0;
/// A tile holds no channel narrower than this share of a texel at `MOST_RUNOFF` that is not held as a line: it would
/// cover no more than this share of the texel's pixels.
pub(super) const LEAST_TEXELS: f64 = 0.1;
/// The least width a shell draws a channel at: `LINE_PX` css pixels where its discharge is the one that shows
/// (`SHOW_M`), wider as its discharge over that to the power `LINE_GROW`, up to `LINE_MOST` times. A map's choice: a
/// channel narrower than this on screen stays in sight as a thin line, a stream a hair and a river a little more,
/// and no line is much wider than the bed it stands for (a channel is drawn as wide as it is wherever that is wider).
pub const LINE_PX: f64 = 1.0;
pub const LINE_GROW: f64 = 0.5;
pub const LINE_MOST: f64 = 2.5;
/// A css pixel takes at most this many texels: a texel takes a screen's pixel or more (`TEXEL_PX_MOST`), and a
/// phone's screen has three pixels to a css pixel.
pub(super) const CSS_TEXELS_MOST: f64 = 3.0;
/// Half the diagonal of a texel, texels: a texel holds a line whose reach touches any point of it, not only its centre.
pub(super) const HALF_DIAGONAL: f64 = std::f64::consts::FRAC_1_SQRT_2;
/// A line reaches this many texels past its edge: a shell blends the distance between texels and spreads the edge
/// over a pixel.
pub(super) const LINE_MARGIN: f64 = 1.5;
/// A line claims the texels whose centre lies within its bed's half width (`bends::Reaches::bed_of`) and this many
/// texels more of it before any line farther away: the texels it runs through and their neighbours, so the four texels
/// a shell blends about any point of its bed and of its banks hold it alone; among such lines, and lines as near over
/// their scale, the nearest wins (by `NEAREST_TIE` of its distance, samples, too small to change any other choice).
pub(super) const CLAIM_TEXELS: f64 = 1.5;
/// A texel knows the nearest line of another channel within this many times that line's claim (`others`): as far as
/// its water may reach in a month of flood, and the pixel beyond it.
pub(super) const OTHER_CLAIMS: f64 = 2.0;
pub(super) const NEAREST_TIE: f64 = 1e-6;
/// The farthest the middle of a sample's line lies from its centre, samples: its curve's middle lies within a quarter
/// of a diagonal of it, and its bends move it by at most `bends::BEND_MOST`.
pub(super) const NEXT_OFF: f64 = 0.36 + BEND_MOST + SMOOTH_MOST;
/// The samples a line lies within of its own sample's centre: it runs from the middle of the way in to the middle of
/// the way out, and on to the line of the next sample (a diagonal away, itself up to `NEXT_OFF` from its centre); a
/// line's end in standing liquid lies up to `shore::MOUTH_MOST` from its sample's centre.
pub(super) const SPAN: i64 = 6;
/// The farthest a texel's channel's sample lies from the sample that holds the texel's centre, samples along each
/// axis: a tile names it by that step (`code`), which a 16-bit float holds exactly.
pub const STEP_MOST: i64 = 21;
/// The distance a texel holds where no channel reaches it, m (a 16-bit float holds it exactly).
pub(in crate::ground) const NO_CHANNEL_M: f64 = 6.0e4;
/// A texel holds how far along its channel's line its nearest point lies modulo this length, m: a 16-bit float holds
/// it to a few centimetres, and a shell lays along it only signs that repeat over it.
pub const ALONG_WRAP_M: f64 = 128.0;

/// The channel law a shell sizes a channel by (`Physics::channel`): the width and the depth of a channel that carries
/// 1 m³/s, m, and the powers of its discharge they grow as.
#[derive(Clone, Copy, Debug)]
pub struct Law {
    pub width: f64,
    pub width_exp: f64,
    pub depth: f64,
    pub depth_exp: f64,
}

impl Law {
    /// The channel law of `ph`.
    pub fn of(ph: &pcore::Physics) -> Law {
        Law { width: ph.channel_width, width_exp: ph.channel_width_exp, depth: ph.channel_depth, depth_exp: ph.channel_depth_exp }
    }
}
