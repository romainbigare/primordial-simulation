//! A frame of a course for a shell to draw (`Course::frame`), and what the liquid it would leave drains (`drains`).

use super::Course;
use crate::flow::{flood_runs, FloodWater};
use crate::World;

/// A frame of a course for a shell to draw (`Course::frame`): the box of samples the course spans (its first column
/// and row, its width and height), its time, s, and of each sample of the box row by row the depth of the liquid over
/// its ground, m (of the open liquid none), its velocity east and south, m/s, and when the liquid first stood on it, s
/// (NaN: not yet), and its records so far as the flood's force reads them at the end (`Kept`, `World::press`): the most
/// of depth squared times speed squared over its banks, m⁴/s², the way it ran then (a unit vector east and south) and
/// the most of its speed squared, m²/s²; what its channel carries now, m³/s: the larger of the stream through it
/// (`Field::through`) and what the liquid the laying keeps standing on the land drains through it (`drains`), the flow
/// a shell swells its channel by (`flow::swollen`; at the course's end the laid world's `flow::flood_channels`); the
/// samples the laying would keep as flooded now (`keeps`: the flood's mark, `Aftermath::flood`); and the samples of the
/// open liquid the course gave liquid to so far, with how much, m³ (`offshore`).
#[derive(Clone, Debug, Default)]
pub struct Frame {
    pub first: [usize; 2],
    pub across: usize,
    pub down: usize,
    pub time: f64,
    pub depth: Vec<f32>,
    pub velocity: Vec<[f32; 2]>,
    pub arrive: Vec<f32>,
    pub push: Vec<f32>,
    pub lean: Vec<[f32; 2]>,
    pub rush: Vec<f32>,
    pub channel: Vec<f32>,
    /// The load of the water the channel gains, g/m³ (`FloodWater::load`)
    pub load: Vec<f32>,
    pub marked: Vec<u32>,
    pub offshore: Vec<(usize, f64)>,
}

impl Course {
    /// The frame of the course now on the world `w` it began on (`Frame`); an empty one where its set is empty.
    pub fn frame(&self, w: &World) -> Frame {
        let f = &self.field;
        let Some([x0, y0, across, down]) = f.bounds() else { return Frame { time: self.t, offshore: self.offshore(), ..Frame::default() } };
        let n = across * down;
        let drains = self.drains(w);
        let (none, still) = (vec![0.0; n], vec![[0.0; 2]; n]);
        let mut out = Frame {
            first: [x0, y0],
            across,
            down,
            time: self.t,
            depth: none.clone(),
            velocity: still.clone(),
            arrive: vec![f32::NAN; n],
            push: none.clone(),
            lean: still,
            rush: none.clone(),
            channel: none.clone(),
            load: none,
            marked: Vec::new(),
            offshore: self.offshore(),
        };
        for c in (0..f.len()).filter(|&c| !f.open[c]) {
            let k = f.k[c] as usize;
            let at = (k / f.grid.across - y0) * across + k % f.grid.across - x0;
            let v = f.velocity(c);
            (out.depth[at], out.velocity[at], out.arrive[at]) = (f.d[c] as f32, [v[0] as f32, v[1] as f32], f.arrive[c]);
            (out.push[at], out.lean[at], out.rush[at], out.channel[at]) =
                (f.push[c], f.lean[c], f.rush[c], f.through[c].max(drains[k].m3s as f32));
            out.load[at] = drains[k].load() as f32;
            if self.keeps(k, f.peak[c] as f64) {
                out.marked.push(k as u32);
            }
        }
        out
    }

    /// What the liquid the course would leave standing on the land now drains through each terrain sample
    /// (`flow::flood_runs`): of each sample the laying keeps (`keeps`), its depth over its area. Once laid, that depth is
    /// the one `Aftermath::flood` keeps, and `flow::flood_channels` drains it by the same rule.
    fn drains(&self, w: &World) -> Vec<FloodWater> {
        let f = &self.field;
        let standing = (0..f.len())
            .filter(|&c| !f.open[c] && self.keeps(f.k[c] as usize, f.peak[c] as f64))
            .map(|c| (f.k[c] as usize, f.d[c] * f.area(c)));
        flood_runs(&self.samples, standing, w.cfg.edit_sheet_days * crate::units::DAY, w.cfg.edit_settle_m)
    }
}
