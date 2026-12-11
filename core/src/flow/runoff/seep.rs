//! A channel gives to the ground it crosses (laws.md 1.2): where the liquid table under a cell's channel lies under its
//! bed and the store under the cell has room, the channel loses liquid into the store, Darcy's law at a unit gradient
//! through its wetted bed (`lost_share`). The cells that lose are found before the pass (`find`); in the pass the liquid
//! the cells sent that runs through such a channel is summed by its kinds (`Seeps::add`), and the share the channel
//! loses is taken from the cell where its liquid ends and booked into the store of the cell that loses it (`lose`), so
//! no cell's own ground is mixed with a channel's liquid and no node is asked for more than it holds.

use super::*;
use crate::{
    flow::{
        drain::{full_store, stores},
        inside::means_with,
        liquid::soil_share,
        on_land,
        parts::has,
    },
    inside::{drains_source, has_room_at},
    par,
    space::{samples::Samples, terrain::SAMPLE_DEPTH},
    store::Node,
    Physics,
};

/// No loser (`Seeps::near`).
const NO_LOSER: u16 = u16::MAX;

/// The most cells that lose in a pass: a loser is named by 16 bits at each sample (the cells with the most liquid
/// through them lose; a map of 128 cells a side has 16,384 cells in all).
const MOST_LOSERS: usize = NO_LOSER as usize;

/// A cell whose channel loses liquid into the store under it in the month: the cell, its outlet sample (its channel's
/// last sample: the one the most drains through), the length of the channel inside the cell, m, the room its store
/// has, m³, and the mol per m³ of the liquid it carries.
#[derive(Clone, Copy, Debug)]
pub(in crate::flow) struct Loser {
    cell: u32,
    outlet: u32,
    length: f64,
    room: f64,
    per_m3: f64,
}

/// The share of the `q` m³/s a channel of `length` m loses into its store over `dt` s: Darcy's law at a unit gradient
/// through its bed, `Physics::bed_seep` × the width of the channel (`Physics::channel`) × `length` × `dt`, within the
/// `room` m³ the store has and what runs through; none where nothing runs.
fn lost_share(ph: &Physics, q: f64, length: f64, dt: f64, room: f64) -> f64 {
    if q <= 0.0 {
        return 0.0;
    }
    ((ph.bed_seep * ph.channel(q).width * length * dt).min(room) / (q * dt)).min(1.0)
}

/// The cells whose channels lose liquid into their stores in the pass of `dt` seconds, in the order of the cells: land
/// cells of no parts, whose main channel ran over the past year (`World::liquid_flux`), that carry a liquid, whose store has
/// room and whose table lies under the bed of their channel at its outlet (`has_room_at`). At most `MOST_LOSERS`.
/// None over no time.
pub(in crate::flow) fn find(w: &World, s: &Scratch, tmin: f64, dt: f64) -> Vec<Loser> {
    if dt <= 0.0 {
        return Vec::new();
    }
    let (ph, area, held) = (w.cfg.phys, w.mesh.cells().area(), stores(w, s, tmin));
    let room = |i: usize| full_store(&ph, area[i]) - held[i];
    let runs = |i: usize| w.liquid_flux.get(i).is_some_and(|&q| q > 0.0);
    let cells: Vec<usize> =
        (0..area.len()).filter(|&i| runs(i) && on_land(s, i) && soil_share(s, i) == 1.0 && !has(s, i) && room(i) > 0.0).collect();
    let (means, smp, leaves) = (means_with(w, s, &cells), w.terrain_samples(), w.map.leaves());
    let one = |c: usize| {
        let i = cells[c];
        let ks = || leaves[i].split(SAMPLE_DEPTH).map(|f| smp.index(&f));
        let outlet = ks().max_by(|&a, &b| smp.up[a].total_cmp(&smp.up[b]))?;
        // The channel's own liquid would meet the table under its bed: it is not counted as soaked ground (`inside::wet_ground`).
        if smp.to[outlet] == NONE
            || !drains_source(&ph, &smp, outlet)
            || !has_room_at(&ph, means[c], ks().map(|k| smp.twi[k]), smp.twi[outlet])
        {
            return None;
        }
        let per_m3 = w.liquid_in(i, w.stock(Node::ground(i))).map(|l| l.1)?;
        Some(Loser { cell: i as u32, outlet: outlet as u32, length: stem(&ph, &smp, &s.bodies.cell_of, outlet), room: room(i), per_m3 })
    };
    let mut found: Vec<Loser> = par::map_n(cells.len(), par::UNCOUNTED, one).into_iter().flatten().collect();
    if found.len() > MOST_LOSERS {
        found.sort_by(|a, b| w.liquid_flux[b.cell as usize].total_cmp(&w.liquid_flux[a.cell as usize]).then(a.cell.cmp(&b.cell)));
        found.truncate(MOST_LOSERS);
        found.sort_by_key(|l| l.cell);
    }
    found
}

/// The length of the channel inside the cell its `outlet` sample lies in, m: the samples up the way the most drains
/// through (`Samples::main`) that still drain a channel's source (`drains_source`) and lie in the cell (`cell_of`), each
/// its distance to the sample it runs to (`Samples::run`).
fn stem(ph: &Physics, s: &Samples, cell_of: &[u32], outlet: usize) -> f64 {
    let (mut length, mut k) = (0.0, outlet);
    loop {
        length += s.run[k];
        let up = s.main[k] as usize;
        if s.main[k] == NONE || cell_of[up] != cell_of[outlet] || !drains_source(ph, s, up) {
            return length;
        }
        k = up;
    }
}

/// The losers of a pass, and what the pass follows of them: of each sample the nearest loser at or under it on its way
/// (`near`), the losers' outlets in the order the ways run (`order`, the last first), what the cells send through each
/// by kind (`rows`, then heat, per loser), and what each took of what ran through its outlet, mol and kg (`lost`).
#[derive(Default)]
pub(in crate::flow) struct Seeps {
    losers: Vec<Loser>,
    near: Vec<u16>,
    order: Vec<u16>,
    rows: Vec<f64>,
    lost: Vec<[f64; 2]>,
}

impl Seeps {
    /// The pass of the `losers` (`find`) over the ways of `b`, `width` numbers a row (the liquids and the heat); `near`
    /// is the room the samples' marks are made in (`Spare::near`).
    pub(super) fn of(losers: Vec<Loser>, b: &Bodies, s: &Samples, (width, mut near): (usize, Vec<u16>)) -> Seeps {
        near.clear();
        let mut order = Vec::with_capacity(losers.len());
        if !losers.is_empty() {
            near.resize(b.cell_of.len(), NO_LOSER);
            losers.iter().enumerate().for_each(|(j, l)| near[l.outlet as usize] = j as u16);
            for &k in b.down.iter().rev() {
                let k = k as usize;
                if near[k] != NO_LOSER {
                    order.push(near[k]);
                } else {
                    near[k] = near[s.to[k] as usize];
                }
            }
        }
        let n = losers.len();
        Seeps { losers, near, order, rows: vec![0.0; n * width], lost: vec![[0.0; 2]; n] }
    }

    /// The room of the samples' marks, to keep for the next pass.
    pub(super) fn into_room(self) -> Vec<u16> {
        self.near
    }

    /// The loser nearest on the way down from sample `k`, if any.
    #[inline]
    fn nearest(&self, k: usize) -> Option<usize> {
        self.near.get(k).filter(|&&j| j != NO_LOSER).map(|&j| j as usize)
    }

    /// What the cell sends through sample `k`: `scale` of its `row`, which the losers under it will take their share
    /// of.
    #[inline]
    pub(super) fn add(&mut self, k: usize, row: &[f64], scale: f64) {
        if let Some(j) = self.nearest(k) {
            let at = j * row.len();
            self.rows[at..at + row.len()].iter_mut().zip(row).for_each(|(a, m)| *a += m * scale);
        }
    }

    /// What reaches sample `k` of what ran through it, mol and kg, once its loser, if it is one, took its share.
    #[inline]
    pub(super) fn passes(&self, k: usize, through: [f64; 2]) -> [f64; 2] {
        match self.nearest(k).filter(|&j| self.losers[j].outlet as usize == k) {
            Some(j) => [(through[0] - self.lost[j][0]).max(0.0), (through[1] - self.lost[j][1]).max(0.0)],
            None => through,
        }
    }
}

/// Where the liquid that runs on from sample `k` down the ways ends: the cell that holds the first sample of a body or
/// the last of the way, and that cell's part of the body (`NONE` for none), as the sends reach it (`Bodies::ways`).
fn end_of(b: &Bodies, s: &Samples, mut k: usize) -> (usize, u32) {
    while b.at[k] == NONE && s.to[k] != NONE {
        k = s.to[k] as usize;
    }
    let cell = b.cell_of[k];
    let part = match b.at[k] {
        NONE => NONE,
        body => {
            let list = &b.list[body as usize];
            list.cells.binary_search(&cell).map_or(NONE, |c| list.part[c] as u32)
        }
    };
    (cell as usize, part)
}

/// Each loser, the last first, loses the share of what the cells sent through its outlet that its bed takes
/// (`lost_share`), mixed as it is (`Seeps::add`): the cell where that liquid ended in the pass gives it up (it holds at
/// least what the sends brought) and the cell that loses it gets it, into its store, through its own ground, which
/// holds none of it after (so what a channel carries is never mixed into the ground it crosses). What the loser lets on
/// runs through the next loser under it. The moves go into `x` (the cell the liquid ended in to the loser's ground)
/// and the returned moves (that ground into its store); the sends' sums in `h` are lowered by what was taken, and the
/// loser's `lost` is what `Seeps::passes` takes from its outlet's discharge. A loser whose liquid ends in its own cell
/// loses none (it sinks in the ground it ends in).
pub(super) fn lose(
    (w, s, b): (&World, &Scratch, &Bodies),
    seeps: &mut Seeps,
    (h, x): (&mut Held, &mut Crossings),
    (liq, mm, dt): (&[usize], &[f64], f64),
) -> Crossings {
    let (width, ph, smp) = (h.width, w.cfg.phys, w.terrain_samples());
    let mut deep = Crossings { a: Vec::new(), b: Vec::new(), rows: Vec::new(), width, class: [Class::Ground, Class::Deep] };
    let mut ends: Vec<(usize, u32)> = vec![(0, NONE); seeps.losers.len()];
    for &j in &seeps.order {
        let j = j as usize;
        let on = seeps.nearest(smp.to[seeps.losers[j].outlet as usize] as usize);
        ends[j] = on.map_or_else(|| end_of(b, &smp, seeps.losers[j].outlet as usize), |next| ends[next]);
    }
    for &j in seeps.order.iter().rev() {
        let j = j as usize;
        let (l, row) = (seeps.losers[j], seeps.rows[j * width..(j + 1) * width].to_vec());
        let q = row[..width - 1].iter().sum::<f64>() / l.per_m3 / dt;
        let (d, part) = ends[j];
        let share = if d == l.cell as usize { 0.0 } else { lost_share(&ph, q, l.length, dt, l.room) };
        // What the cell where the liquid ended holds of each liquid is the most it gives up.
        let took: Vec<f64> =
            (0..width).map(|r| if r + 1 < width { (row[r] * share).min(h.q[d * width + r].max(0.0)) } else { row[r] * share }).collect();
        let vol = gains(s, liq, d, &took[..width - 1]);
        let moved = || took[..width - 1].iter().copied().enumerate();
        if vol > 0.0 {
            x.push(d as u32, l.cell, moved(), took[width - 1]);
            deep.push(l.cell, l.cell, moved(), took[width - 1]);
            h.add((d, part), took.iter().map(|m| -m), -vol);
            (0..width - 1).for_each(|r| h.q[d * width + r] = h.q[d * width + r].max(0.0));
            h.vol[d] = h.vol[d].max(0.0);
            if part != NONE {
                h.part[d][part as usize] = h.part[d][part as usize].max(0.0);
            }
            seeps.lost[j] = [took[..width - 1].iter().sum(), took[..width - 1].iter().zip(mm).map(|(m, k)| m * k).sum()];
        }
        if let Some(next) = seeps.nearest(smp.to[l.outlet as usize] as usize) {
            let on = &mut seeps.rows[next * width..(next + 1) * width];
            on.iter_mut().zip(row.iter().zip(&took)).for_each(|(a, (r, t))| *a += r - t);
        }
    }
    deep
}
