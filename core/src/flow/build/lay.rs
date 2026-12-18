//! The lobes a build lays out of the load piled at the mouths (`Piles`), the solids they move between cells (`move_out`),
//! and each cell's offset over its samples (`offsets`).

use super::ponds::body_levels;
use crate::flow::{land::solid, range, runoff, Scratch};
use crate::space::{delta::flood_depth, lobing::Lobing, network::NONE, samples::Samples, terrain::SAMPLE_DEPTH};
use crate::World;

/// The load piled at the mouths since the last build (what was laid on the samples of the bodies since, `Relief::since`),
/// laid out as lobes on the samples as last built (`Terrain::lobing`) in three steps: the mouths
/// (`Piles::of`), the lobes (`Piles::lobing`, a job of their own) and what they laid (`Piles::lay`). Each body's liquid stands at its level
/// now (from what its parts hold), the samples of its liquid its pond's (a lobe stays in its mouth's body); each
/// mouth's top is its level and the flood's depth over its entry (`delta::flood_depth`), no higher than its pass. The
/// piles leave the relief, the lobes join it, and what found no room is matter of the entry cell, which its offset
/// spreads over it (as all matter the relief does not place). What a lobe laid in another cell moves there from the
/// entry cell's loose ground, by its mixture, with its heat and its potential energy (`runoff::book_solids`): of each
/// entry cell what leaves it, summed over its mouths, at most what it holds loose (the rest stays, for the offsets); it
/// mixes into the cell it reaches (`runoff::mix`).
#[derive(Default)]
pub(super) struct Piles {
    /// of each sample its body (`NONE` for none) and that body's level, m
    body: Vec<u32>,
    level: Vec<f64>,
    /// each mouth: its entry sample, the load piled there, m³, and its top, m
    mouths: Vec<(usize, f64, f64)>,
    /// the lobes of the mouths (`Terrain::lobing`), once laid
    lobing: Option<Lobing>,
}

impl Piles {
    /// The mouths of the load piled on the samples `samples` since the last build, which leaves the relief.
    pub(super) fn of(w: &mut World, s: &Scratch, samples: &Samples) -> Piles {
        let (n, b) = (samples.h.len(), &s.bodies);
        let levels = body_levels(w, s);
        let body: Vec<u32> = (0..n).map(|k| b.at.get(k).copied().unwrap_or(NONE)).collect();
        let level: Vec<f64> = body.iter().map(|&x| if x == NONE { f64::NEG_INFINITY } else { levels[x as usize] }).collect();
        let mut mouths = Vec::new();
        let piled: Vec<usize> = (0..n).filter(|&k| body[k] != NONE && w.relief.since(k) > 0.0).collect();
        for k in piled {
            let pond = samples.ponds[samples.pond[k] as usize];
            let pass = if pond.pass == NONE { f64::INFINITY } else { pond.level };
            mouths.push((k, w.relief.since(k) * samples.area(k), (level[k] + flood_depth(samples.up[k], samples.channel)).min(pass)));
            w.relief.laid.set(k, w.relief.built.get(k).copied().unwrap_or(0.0));
        }
        Piles { body, level, mouths, ..Piles::default() }
    }

    /// The job of the lobes of the mouths on the samples `samples`, where there are any (`Terrain::lobing`).
    pub(super) fn lobing(&self, w: &World, samples: &Samples) -> Option<Lobing> {
        let lat = (w.cfg.lat_south, w.cfg.lat_north);
        let years = w.cfg.build_years as f64;
        let mouths = (!self.mouths.is_empty()).then_some(&self.mouths)?;
        Some(w.terrain.lobing(&w.map, lat, samples, (&self.body, &self.level), mouths, years))
    }

    /// The stages of the lobes of the mouths, as far as they are known (none before the mouths are found).
    pub(super) fn stages(&self) -> usize {
        if self.mouths.is_empty() {
            0
        } else {
            Lobing::stages(self.mouths.len())
        }
    }

    /// The lobes of the mouths laid (their job done).
    pub(super) fn laid_by(&mut self, lobing: Lobing) {
        self.lobing = Some(lobing);
    }

    /// What each lobe laid, on the relief and by cell (`move_out`), where there are mouths.
    pub(super) fn lay(&self, w: &mut World, s: &mut Scratch, samples: &Samples) {
        let Some(lobing) = self.lobing.as_ref() else { return };
        let (lobes, unlaid) = lobing.parts();
        let (n, b) = (samples.h.len(), &s.bodies);
        // Of each sample laid on, its cells and their shares of its area.
        let cells = cells_of(w, samples);
        let mut out: Vec<((u32, u32), f64)> = Vec::new();
        let mut index = std::collections::HashMap::new();
        for &(k, v, m) in lobes {
            w.relief.lay(k, v / samples.area(k), n);
            let from = b.cell_of[self.mouths[m as usize].0];
            for &(to, share) in &cells[k] {
                if to != from {
                    let at = *index.entry((from, to)).or_insert_with(|| {
                        out.push(((from, to), 0.0));
                        out.len() - 1
                    });
                    out[at].1 += v * share;
                }
            }
        }
        let short = move_out(w, s, &out);
        (w.counts.load[5], w.counts.load[6]) = (w.counts.load[5] + unlaid.max(0.0), w.counts.load[6] + short);
    }
}

/// Of each sample the cell it lies in, with its share of the sample's area (all of it).
fn cells_of(w: &World, samples: &Samples) -> Vec<Vec<(u32, f64)>> {
    let mut cells = vec![Vec::new(); samples.h.len()];
    for (i, l) in w.map.leaves().iter().enumerate() {
        l.split(SAMPLE_DEPTH).for_each(|f| cells[samples.index(&f)] = vec![(i as u32, 1.0)]);
    }
    cells
}

/// The volumes `out` (m³ from a cell to another, in the order they came) moved as loose solids (`lay`): each entry
/// cell gives at most what it holds loose, every move from it scaled by the same share where it holds less. Returns
/// what the moves lacked, m³.
fn move_out(w: &mut World, s: &mut Scratch, out: &[((u32, u32), f64)]) -> f64 {
    let n = w.mesh.cells().n();
    let t = range(&s.state.tg);
    let sol = s.solids(t.0, &s.liquids(&w.chem, t, true));
    let mut leaving = vec![0.0; n];
    out.iter().for_each(|&((from, _), v)| leaving[from as usize] += v);
    let mut rows = Vec::with_capacity(out.len());
    let (mut mixed, mut short) = (vec![[0.0; runoff::CLASS_COUNT]; n], 0.0);
    {
        let s: &Scratch = s;
        // (The loose ground: its solids that are not soft cover lying on it at its land's temperature, `Sp::soft_at`.)
        let ground = |i: usize| {
            let t = runoff::land_t(s, i);
            move |k: usize| !s.sp[k].soft_at(t)
        };
        let loose = |i: usize| sol.iter().filter(|&&k| ground(i)(k)).map(|&k| solid(w, s, k, i) * s.sp[k].v[0]).sum::<f64>();
        for &((from, to), v) in out {
            let (i, held) = (from as usize, loose(from as usize));
            let gives = if leaving[i] > held { v * held / leaving[i] } else { v };
            short += v - gives.max(0.0);
            if gives <= 0.0 || held <= 0.0 {
                continue;
            }
            rows.push((from, to, runoff::loose_share(w, s, (&sol, ground(i)), i, gives / held)));
            let tx = &w.soil[i].texture;
            mixed[to as usize].iter_mut().zip([tx.fine, tx.middle(), tx.coarse]).for_each(|(m, c)| *m += gives * c);
        }
    }
    runoff::book_solids(w, s, &sol, &rows);
    runoff::mix(w, s, &mixed, &sol);
    short
}

/// Of each cell of `cells`, how far its ground (`World::ground_z`) stands over the mean by area of its samples as the
/// seed made them with what was laid on each by the build and what edits shaped (`Relief::ground`), m.
pub(super) fn offsets(w: &World, cells: std::ops::Range<usize>) -> Vec<f64> {
    let (seed, lat) = (w.terrain.seed, (w.cfg.lat_south, w.cfg.lat_north));
    let leaves = w.map.leaves();
    cells
        .map(|i| {
            let mean = w.terrain.over(seed, &w.map, leaves[i], lat, |s, k| s.h[k] + w.relief.ground(k));
            w.ground_z(i) - mean
        })
        .collect()
}
