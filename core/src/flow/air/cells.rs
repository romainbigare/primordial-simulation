//! The cells and their air (laws.md 1.4, 1.5): each cell's exchange over a step with the air it sees, solved once in its
//! own implicit surface balance at the air of the step's start and taken as linear in that air, its slopes from that
//! balance on the branch it ended on (`exchange`). The air level's days sum that one law over each node's cells
//! (`Response::ground`), and the book takes each cell's at the step's mean air (`Response::booked`), so the air and its
//! cells agree.

use super::super::parts::{LAND, TOP};
use super::super::Scratch;
use super::ground::Ground;
use super::lerp;
use super::outs::put;
use super::rain::Wet;
use super::soak::{cols, Soak};
use super::solve::{exchange, Work};
use super::step::Active;
use super::sun::{on_slope, sun_by_latitude};
use super::surf::{cell_canopy, part_canopy, parts_respond, Patch, Surf};
use crate::{World, AIR};

/// The outputs of a cell's exchange that change with its air: what its air node gains over the step, J (sensible heat,
/// the heat radiation the air absorbs less what it sends down, and the heat of the gas that goes up less its lift,
/// `potential`); the heat over its link to the air as the store books it, J (with the gas's latent heat); the heat it
/// sends to space, J; then per active gas what evaporates, mol.
pub(super) const GAINS: usize = 0;
pub(super) const LINK: usize = 1;
pub(super) const SPACE: usize = 2;
pub(super) const UP: usize = 3;
/// The outputs that do not: the sunlight it absorbs, J; the light incident on its cover, J/m²; the light
/// set aside for its cover, J; the sunlight the air over it and its cloud absorb on its way down and back up, J
/// (`Light::shares`); the cover’s total absorbed light, J; and the sunlight absorbed by reachable ground, J.
pub(super) const SUN: usize = 0;
pub(super) const LIGHT: usize = 1;
pub(super) const KEPT: usize = 2;
pub(super) const AIR_SUN: usize = 3;
pub(super) const ABSORBED: usize = 4;
pub(super) const GROUND_LIGHT: usize = 5;
pub(super) const FIXED: usize = 6;
/// The parts the changing outputs are made of (`put`), each laid out as an output is: the heat the cell gives its air
/// node and the heat it sends to space, J (`Balance`), then what evaporates of each active gas, mol.
pub(super) const TO_AIR: usize = 0;
pub(super) const TO_SPACE: usize = 1;
pub(super) const GAS: usize = 2;

/// What a pass reads: the world, the active gases, the air of the step's start (per node its temperature, K; per active
/// gas and node, `[x * na + j]`, mol), the step's length and the sun's declination on each of its days.
pub(super) struct Ctx<'a> {
    pub(super) w: &'a World,
    pub(super) s: &'a Scratch,
    pub(super) act: &'a [Active],
    pub(super) t0: &'a [f64],
    pub(super) x0: &'a [f64],
    pub(super) dt: f64,
    pub(super) decl: &'a [f64],
    /// What the air of each node does to sunlight (`Light`)
    pub(super) light: &'a [super::sun::Light],
}

/// Each cell's response to the air it sees: per cell the fixed outputs, then, of a cell alone, each changing output's
/// value at the air it sees at the step's start, its slope per K of that air, and per mol of each active gas there; and
/// that air. A body of standing liquid under each air node answers as one (`Patch`): its cells hold only their fixed outputs. A
/// cell whose land and liquid's top both face the air (`parts`) answers as those two, its rows their sum; of each such
/// cell, its top's rows too, its fixed outputs and then its changing ones (`wet`).
pub(super) struct Response {
    nx: usize,
    rows: Vec<f64>,
    seen: Vec<f64>,
    patches: Vec<Patch>,
    /// Per cell: does it answer alone (not in a patch)?
    alone: Vec<bool>,
    pub(super) wet: Vec<(u32, Vec<f64>)>,
}

impl Response {
    pub(super) fn width(nx: usize) -> usize {
        FIXED + changing(nx) + nx * cols(nx)
    }
    /// Its rows, for the next step's room (`spare::Spare`).
    pub(super) fn rows(self) -> Vec<f64> {
        self.rows
    }
    /// Fixed output `o` of cell `i`.
    pub(super) fn fixed(&self, i: usize, o: usize) -> f64 {
        self.rows[i * Self::width(self.nx) + o]
    }
    /// Each node's ground (`Ground`): what its air gains and what evaporates into it, summed over its cells alone and its
    /// patches, with its slopes with the air of each node they see, by their shares of it (`lerp`; a patch's by its
    /// cells' areas): node by node, its cells alone in the order of their indices, then its patches; each node it sees
    /// where one of its cells first does.
    pub(super) fn ground(&self, cx: &Ctx, wet: Wet) -> Ground {
        let (w, s, nx) = (cx.w, cx.s, self.nx);
        let (air, outs, width) = (w.mesh.level(AIR), 1 + nx, Self::width(nx));
        let per = outs * outs;
        let mut g = Ground::new(air.n(), nx, (cx.t0.to_vec(), cx.x0.to_vec()), wet);
        let c = &s.corners;
        (g.near, g.at, g.slope) = (c.sees.clone(), c.sees_at.clone(), vec![0.0; c.sees.len() * per]);
        let out = |o: usize| if o == 0 { GAINS } else { UP + o - 1 };
        // Its outputs `row` (as `put` lays them out) into node `j`, its slopes into each entry of the node's list by weight.
        let mut add = |j: usize, row: &[f64], sees: &mut dyn Iterator<Item = (usize, f64)>| {
            (0..outs).for_each(|o| g.base[j * outs + o] += row[out(o) * (2 + nx)]);
            for (at, wt) in sees {
                for (o, slope) in g.slope[at * per..(at + 1) * per].chunks_exact_mut(outs).enumerate() {
                    let by = &row[out(o) * (2 + nx) + 1..out(o) * (2 + nx) + 1 + outs];
                    slope.iter_mut().zip(by).for_each(|(d, r)| *d += wt * r);
                }
            }
        };
        for j in 0..air.n() {
            for &i in air.children(j).iter().filter(|&&i| self.alone[i as usize]) {
                let i = i as usize;
                let corners = c.entry[i].iter().zip(&s.wt[i]).filter(|e| *e.1 > 0.0).map(|(&at, &wt)| (at as usize, wt));
                add(j, &self.rows[i * width + FIXED..(i + 1) * width], &mut corners.into_iter());
            }
        }
        for p in &self.patches {
            add(w.mesh.cells().parent()[p.cells[0] as usize] as usize, &p.out, &mut p.sees.iter().map(|&(at, wt)| (at as usize, wt)));
        }
        // The sunlight the air of each node absorbs over its cells: a gain the air it sees does not move.
        for j in 0..air.n() {
            g.base[j * outs] += air.children(j).iter().map(|&i| self.rows[i as usize * width + AIR_SUN]).sum::<f64>();
        }
        g.soaks = self.soaks(w);
        g
    }
    /// The buckets the step's rain wets as it falls (`Soak`), of the cells alone in their order, each's active gases in
    /// theirs.
    pub(super) fn soaks(&self, w: &World) -> Vec<Soak> {
        let (nx, width, parent) = (self.nx, Self::width(self.nx), w.mesh.cells().parent());
        let at = |i: usize, y: usize| i * width + FIXED + changing(nx) + y * cols(nx);
        let each = |i: usize| (0..nx).filter_map(move |y| Soak::of(i, parent[i], y, &self.rows[at(i, y)..at(i, y) + cols(nx)]));
        (0..self.alone.len()).filter(|&i| self.alone[i]).flat_map(each).collect()
    }
    /// Each cell's changing outputs at the mean air of the step, as the book takes them (`[i * (UP + nx) + o]`): `t`
    /// per node, K, and `x[y]` per active gas, mol per node. A cell alone at the air it sees (`lerp`); a patch's at the
    /// air its cells see, by their areas, its parts shared to its cells (`Patch::share`).
    /// Of each cell of two faces (`wet`), its liquid's top's changing outputs at the same air, `[c * (UP + nx) + o]`.
    /// A cell's outputs move with what the rain added to what its buckets (`soaks`) evaporate, `soaked`, mol.
    pub(super) fn booked(&self, s: &Scratch, (t, x): (&[f64], &[&[f64]]), (soaks, soaked): (&[Soak], &[f64])) -> (Vec<f64>, Vec<f64>) {
        let (nx, width) = (self.nx, Self::width(self.nx));
        // Cell `i`'s changing outputs from its rows `rows` (as `rows` lays them out from `FIXED` on) at the mean air.
        let at = |i: usize, rows: &[f64], out: &mut [f64]| {
            let seen = &self.seen[i * (1 + nx)..(i + 1) * (1 + nx)];
            let (t, x) = (lerp(s, t, i) - seen[0], (0..nx).map(|y| lerp(s, x[y], i) - seen[1 + y]).collect::<Vec<f64>>());
            for (o, v) in out.iter_mut().enumerate() {
                let r = &rows[o * (2 + nx)..];
                *v = r[0] + r[1] * t + (0..nx).map(|y| r[2 + y] * x[y]).sum::<f64>();
            }
        };
        let mut out = vec![0.0; self.alone.len() * (UP + nx)];
        crate::par::rows(
            &mut out,
            UP + nx,
            crate::par::UNCOUNTED,
            || (),
            |_, i, row| {
                if self.alone[i] {
                    at(i, &self.rows[i * width + FIXED..(i + 1) * width], row);
                }
            },
        );
        let mut wet = vec![0.0; self.wet.len() * (UP + nx)];
        for ((i, rows), row) in self.wet.iter().zip(wet.chunks_exact_mut(UP + nx)) {
            at(*i as usize, &rows[FIXED..], row);
        }
        let stride = 2 + nx;
        let (mut parts, mut each) = (vec![0.0; (GAS + nx) * stride], vec![0.0; (UP + nx) * stride]);
        for p in &self.patches {
            let mean = |v: &[f64]| s.corners.mean(&p.sees, v);
            let (dt, dx): (f64, Vec<f64>) = (mean(t) - p.air[0], (0..nx).map(|y| mean(x[y]) - p.air[1 + y]).collect());
            let part = |r: usize| {
                p.parts[r * stride] + p.parts[r * stride + 1] * dt + (0..nx).map(|y| p.parts[r * stride + 2 + y] * dx[y]).sum::<f64>()
            };
            let at: Vec<f64> = (0..GAS + nx).map(part).collect();
            // Each cell's parts, its shares of the patch's (`Patch::share`), as its outputs (`put`).
            for (&i, share) in p.cells.iter().zip(p.share.chunks_exact(1 + nx)) {
                for (r, &v) in at.iter().enumerate() {
                    parts[r * stride] = v * if r < GAS { share[0] } else { share[1 + r - GAS] };
                }
                put(&parts, &p.carry, &mut each);
                out[i as usize * (UP + nx)..(i as usize + 1) * (UP + nx)].iter_mut().enumerate().for_each(|(o, v)| *v = each[o * stride]);
            }
        }
        for (soak, &m) in soaks.iter().zip(soaked) {
            let i = soak.cell as usize;
            out[i * (UP + nx)..(i + 1) * (UP + nx)].iter_mut().zip(&soak.per).for_each(|(v, per)| *v += m * per);
        }
        (out, wet)
    }
    /// Fixed output `o` of the liquid's top of the `c`-th cell of two faces (`wet`).
    pub(super) fn wet_fixed(&self, c: usize, o: usize) -> f64 {
        self.wet[c].1[o]
    }
}

/// Each cell's response over the step (`Response`), in parallel with `threads`, its rows in `room` (`spare::Spare`).
pub(super) fn respond(cx: &Ctx, patches: &[Vec<u32>], room: Vec<f64>) -> Response {
    let (n, nx, na) = (cx.w.mesh.cells().n(), cx.act.len(), cx.w.mesh.level(AIR).n());
    // A body under each air node solves one surface (`surf::patches`); the other cells each their own.
    let mut alone = vec![true; n];
    patches.iter().flatten().for_each(|&i| alone[i as usize] = false);
    let mut seen = vec![0.0; n * (1 + nx)];
    for (i, air) in seen.chunks_exact_mut(1 + nx).enumerate().filter(|e| alone[e.0]) {
        air[0] = lerp(cx.s, cx.t0, i);
        (0..nx).for_each(|y| air[1 + y] = lerp(cx.s, &cx.x0[y * na..(y + 1) * na], i));
    }
    let width = Response::width(nx);
    // Every cell's fixed outputs are written: alone, or of a patch.
    let mut rows = room;
    rows.resize(n * width, 0.0);
    // Each task keeps the last latitude and its mean sunlight over the step: neighbouring cells often share a latitude.
    crate::par::rows(
        &mut rows,
        width,
        crate::par::UNCOUNTED,
        || (f64::NAN, [0.0; 2], Work::default()),
        |(lat, q, work), i, row| {
            if !alone[i] || cx.s.two_faces(i) {
                return;
            }
            let at = cx.w.mesh.cells().lat()[i];
            if at != *lat {
                (*lat, *q) = (at, sunlight(cx.w, cx.decl, at));
            }
            let ground = Surf::of_cell(cx, i, on_slope(*q, rise(cx, i)));
            let fixed = exchange(cx, &ground, &seen[i * (1 + nx)..(i + 1) * (1 + nx)], work);
            put(&work.p, &work.carry, &mut row[FIXED..]);
            row[FIXED + changing(nx)..].copy_from_slice(&work.soak);
            row[..FIXED].copy_from_slice(&fixed);
        },
    );
    let mixed: Vec<usize> = (0..n).filter(|&i| alone[i] && cx.s.two_faces(i)).collect();
    let both = crate::par::map(&mixed, |&i| parts_respond(cx, i, &seen[i * (1 + nx)..(i + 1) * (1 + nx)]));
    let mut wet = Vec::with_capacity(mixed.len());
    for (&i, [land, liquid]) in mixed.iter().zip(both) {
        let row = &mut rows[i * width..(i + 1) * width];
        row.iter_mut().zip(land.iter().zip(&liquid)).for_each(|(r, (a, b))| *r = a + b);
        // Incident light is averaged over the ground available to plants in both parts.
        let area = cx.w.mesh.cells().area()[i];
        let ground = [LAND, TOP].map(|q| {
            let share = cx.s.mixed(i).map_or(0.0, |m| m.piece[q].share);
            part_canopy(cx, i, (q, share), area).ground * share
        });
        row[LIGHT] = ground_light_mean([land[LIGHT], liquid[LIGHT]], ground);
        wet.push((i as u32, liquid));
    }
    let patches = crate::par::map(patches, |cells| Patch::of(cx, cells));
    for p in &patches {
        for (&i, share) in p.cells.iter().zip(p.share.chunks_exact(1 + nx)) {
            let heat = share[0];
            let canopy = cell_canopy(cx, i as usize);
            rows[i as usize * width..i as usize * width + FIXED].copy_from_slice(&[
                p.fixed[SUN] * heat,
                p.fixed[LIGHT] * canopy.reach,
                p.fixed[KEPT] * heat,
                p.fixed[AIR_SUN] * heat,
                p.fixed[ABSORBED] * heat,
                p.fixed[SUN] * heat * canopy.open_ground(),
            ]);
        }
    }
    Response { nx, rows, seen, patches, alone, wet }
}

fn ground_light_mean(incident: [f64; 2], ground: [f64; 2]) -> f64 {
    let area = ground[0] + ground[1];
    if area > 0.0 {
        (incident[0] * ground[0] + incident[1] * ground[1]) / area
    } else {
        0.0
    }
}

/// The mean sunlight at the top of the air at latitude `lat`, degrees, over the days of the step, their sun's
/// declinations `decl`, W/m², and its slope with latitude, W/m² per radian (`sun_by_latitude`).
pub(super) fn sunlight(w: &World, decl: &[f64], lat: f64) -> [f64; 2] {
    let days = decl.iter().map(|&d| sun_by_latitude(w.cfg.sun, lat.to_radians(), d));
    days.fold([0.0; 2], |a, b| [a[0] + b[0], a[1] + b[1]]).map(|x| x / decl.len() as f64)
}

/// The rise toward the south of the surface of cell `i`, m per m (`World::rise_south`): none where it lies under the
/// body's liquid or all under its own, which stand level (`basin`, `Scratch::top_alone`).
pub(super) fn rise(cx: &Ctx, i: usize) -> f64 {
    if cx.s.basin.is[i] || cx.s.top_alone(i).is_some() {
        0.0
    } else {
        cx.w.rise_south[i]
    }
}

/// The numbers of a cell's changing outputs in its row: per output its value and its slopes (`put`).
fn changing(nx: usize) -> usize {
    (UP + nx) * (2 + nx)
}

#[cfg(test)]
mod tests {
    use super::ground_light_mean;

    #[test]
    fn incident_light_over_mixed_surfaces_is_weighted_by_plant_ground() {
        assert_eq!(ground_light_mean([100.0, 20.0], [0.25, 0.75]), 40.0);
        assert_eq!(ground_light_mean([100.0, 20.0], [0.25, 0.0]), 100.0);
        assert_eq!(ground_light_mean([100.0, 20.0], [0.0; 2]), 0.0);
    }
}
