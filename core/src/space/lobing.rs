//! The lobes of a stand's mouths as a job (`job::Job`; the law: `space::delta`): how open the liquid is to the waves
//! (`delta::exposures`), the way out from the coast (`delta::Liquid`), the mouths' lobes in slices of `MOUTH_SLICE`
//! mouths (largest load first, then by entry; each fills its own load, `fill::fill`, on the heights the lobes before it
//! left), then the hollows they leave, in the liquid and in the valleys behind them (`behind`: ground that drains to a
//! mouth and lies under the highest top), filled from the lobe that shut each (`hollows::hollows`), at most what that
//! lobe holds (`delta::charge`); each lobe holds its own load, laid on the heights and the loose ground (`delta::Laid`).
//! In the same fixed serial order as run whole.

use super::delta::{charge, exposures, laid_by, Laid, Liquid, Mouth, HOLLOW_AGE};
use super::fill::{fill, Lobe, Seen};
use super::grid::Grid;
use super::hollows::hollows;
use super::network::NONE;
use crate::job::slices;
use crate::job::Job;

/// Mouths whose lobes a stage fills at most: a slice that keeps a stage short in a browser's worker.
const MOUTH_SLICE: usize = 1 << 11;

/// The lobes (the module's doc) on grid `g` of heights `h` and loose ground `loose`, m, of the `mouths` (laid in the
/// order `order` of their places as given) over a stand of `years`.
pub struct Lobing {
    g: Grid,
    h: Vec<f64>,
    loose: Vec<f64>,
    mouths: Vec<Mouth>,
    order: Vec<usize>,
    behind: Vec<bool>,
    years: f64,
    part: Option<LobingPart>,
    at: usize,
}

/// Where the lobes stand.
enum LobingPart {
    /// how open the open low ground is to the waves to find, with the level of its liquid, m, and its bodies
    Exposures(Vec<bool>, (Vec<f64>, Vec<u32>)),
    /// the way out from the coast to find
    Seaward((Vec<bool>, Vec<f64>), (Vec<f64>, Vec<u32>)),
    /// the lobes filled of the mouths before the next
    Fill(Box<Filling>),
    /// the hollows to fill and the lobes to lay
    Hollows(Box<Filling>),
    /// the lobes laid
    Done(Laid),
}

/// The lobes as they fill: the liquid, the heights the lobes laid so far, m, the searches' marks, the lobe that shut each
/// sample (`NONE` for none) and the lobes filled.
struct Filling {
    liquid: Liquid,
    built: Vec<f64>,
    seen: (Seen, Seen),
    shut_by: Vec<u32>,
    lobes: Vec<Lobe>,
}

impl Lobing {
    /// The lobes (the type's doc) of the `mouths` on the open low ground `open` of grid `g` of heights `h` and loose
    /// ground `loose`, m, its liquid at `level`, m, in its body `body` (`NONE` for none), with the ground `behind` them,
    /// over a stand of `years`; none of it done.
    pub(super) fn new(
        g: &Grid,
        (h, loose): (Vec<f64>, Vec<f64>),
        (open, level, body): (Vec<bool>, Vec<f64>, Vec<u32>),
        (mouths, behind): (Vec<Mouth>, Vec<bool>),
        years: f64,
    ) -> Lobing {
        let mut placed: Vec<(usize, Mouth)> = mouths.into_iter().enumerate().collect();
        placed.sort_by(|(_, a), (_, b)| b.load.total_cmp(&a.load).then(a.entry.cmp(&b.entry)));
        let (order, mouths) = placed.into_iter().unzip();
        let part = Some(LobingPart::Exposures(open, (level, body)));
        Lobing { g: g.clone(), h, loose, mouths, order, behind, years, part, at: 0 }
    }

    /// The stages of the lobes of `mouths` mouths: the exposures, the way out, the lobes' slices and the hollows.
    pub(crate) fn stages(mouths: usize) -> usize {
        3 + slices(mouths, MOUTH_SLICE)
    }

    /// The heights and the loose ground, m, with the lobes laid on them, and what the lobes laid; panics before the job
    /// is done.
    pub(super) fn end(self) -> ((Vec<f64>, Vec<f64>), Laid) {
        match self.part {
            Some(LobingPart::Done(laid)) => ((self.h, self.loose), laid),
            _ => panic!("the lobes are laid only when their job is done"),
        }
    }

    /// Each sample each lobe laid on, with the volume, m³, and the mouth's place as given; and the load they found no
    /// room for, m³. Panics before the job is done.
    pub fn parts(&self) -> (&[(usize, f64, u32)], f64) {
        match self.part.as_ref() {
            Some(LobingPart::Done(laid)) => (&laid.parts, laid.unlaid),
            _ => panic!("the lobes are laid only when their job is done"),
        }
    }

    /// Fill the lobes of the next `MOUTH_SLICE` mouths in `f`.
    fn fill(&self, f: &mut Filling) {
        let from = f.lobes.len();
        for (m, mouth) in self.mouths.iter().enumerate().skip(from).take(MOUTH_SLICE) {
            let lobe = fill(&self.g, &mut f.built, (&f.liquid, mouth, m as u32), (&mut f.seen.0, &mut f.seen.1));
            lobe.top.iter().chain(&lobe.front).for_each(|&(k, _)| f.shut_by[k] = m as u32);
            f.lobes.push(lobe);
        }
    }

    /// The hollows of the lobes filled in `f` filled from them, and the lobes laid on the heights and the loose ground.
    fn laid(&mut self, mut f: Filling) -> Laid {
        let (g, n, years) = (&self.g, self.g.n(), self.years);
        let (h, loose) = (&mut self.h, &mut self.loose);
        let lifts = hollows(g, (&mut f.built, h), &f.shut_by, (&f.liquid, &self.behind));
        let held = charge(g, &mut f.built, &mut f.lobes, &lifts);
        let was = h.to_vec();
        let (mut age, mut holds, mut parts) = (vec![0.0; n], vec![0.0; self.mouths.len()], Vec::new());
        for (m, (lobe, mouth)) in f.lobes.iter().zip(&self.mouths).enumerate() {
            for (k, put, laid) in laid_by(lobe, (mouth.load, years)) {
                (h[k], loose[k], age[k]) = (h[k] + put / g.area(k), loose[k] + put / g.area(k), laid);
                holds[m] += put;
                parts.push((k, put, m as u32));
            }
        }
        for &(k, by, m) in &held {
            (h[k], loose[k], age[k]) = (h[k] + by, loose[k] + by, HOLLOW_AGE * years);
            holds[m as usize] += by * g.area(k);
            parts.push((k, by * g.area(k), m));
        }
        let volume = holds.iter().sum();
        let unlaid = self.mouths.iter().zip(&holds).map(|(mouth, held)| mouth.load - held).sum();
        let on = (0..n).map(|k| (h[k] - was[k]).max(0.0)).collect();
        let parts = parts.into_iter().map(|(k, v, m)| (k, v, self.order[m as usize] as u32)).collect();
        Laid { volume, on, age, unlaid, parts }
    }
}

impl Job for Lobing {
    type On = ();

    fn stage(&self) -> Option<&'static str> {
        Some(match self.part.as_ref()? {
            LobingPart::Exposures(..) => "exposures",
            LobingPart::Seaward(..) => "seaward",
            LobingPart::Fill(_) => "lobes",
            LobingPart::Hollows(_) => "hollows",
            LobingPart::Done(_) => return None,
        })
    }

    fn step(&mut self, _: &mut ()) {
        let (part, g, n) = (self.part.take().expect("the lobes' part"), &self.g, self.g.n());
        let done = matches!(part, LobingPart::Done(_));
        self.part = Some(match part {
            LobingPart::Exposures(open, liquid) => {
                let exposed = exposures(g, &open);
                LobingPart::Seaward((open, exposed), liquid)
            }
            LobingPart::Seaward(open, liquid) => {
                let liquid = Liquid::new(g, open, liquid);
                let (built, seen) = (self.h.clone(), (Seen::new(n), Seen::new(n)));
                let lobes = Vec::with_capacity(self.mouths.len());
                LobingPart::Fill(Box::new(Filling { liquid, built, seen, shut_by: vec![NONE; n], lobes }))
            }
            LobingPart::Fill(mut f) => {
                self.fill(&mut f);
                if f.lobes.len() == self.mouths.len() {
                    LobingPart::Hollows(f)
                } else {
                    LobingPart::Fill(f)
                }
            }
            LobingPart::Hollows(f) => LobingPart::Done(self.laid(*f)),
            done @ LobingPart::Done(_) => done,
        });
        self.at += usize::from(!done);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        self.at
            + match self.part.as_ref().expect("the lobes' part") {
                LobingPart::Exposures(..) => Self::stages(self.mouths.len()),
                LobingPart::Seaward(..) => Self::stages(self.mouths.len()) - 1,
                LobingPart::Fill(f) => slices(self.mouths.len() - f.lobes.len(), MOUTH_SLICE) + 1,
                LobingPart::Hollows(_) => 1,
                LobingPart::Done(_) => 0,
            }
    }
}
