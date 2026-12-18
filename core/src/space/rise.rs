//! The end of the wear at the world's start as a job (`job::Job`; the law: `space::wear`): the ground the last stage
//! left on the samples (`Carried`) takes its loose ground (`space::mantle`), the shelf is laid on the open low ground
//! (`shelf::Laying`: its load, a try of its width a stage, its edge), the liquid rises to its stand and floods the
//! ground in slices (`drain::Flooding`), the high stand takes the catchments' load and lays its lobes from the shore
//! (`space::stand`),
//! and what lies under the stand and joins the open low ground is of it (`Worn`). In the same fixed serial order as
//! run whole.

use super::drain::{draws, open_low, starts, Flood, Flooding, FLOOD_SLICE};
use super::grid::Grid;
use super::mantle::{age, mantle};
use super::shelf::{Edge, Laying};
use super::stand::{high_lay, high_shore, high_take, Shore, Taken};
use super::wear::{Books, Marks, Worn, CREEP, LOW_STAND_M, OOZE_M, STAGES, STAND_M, WEAR_YEARS};
use super::wearing::slices;
use crate::job::Job;

/// The ground the wear's last stage left, carried to the samples (`wearing::Wear`): heights, the open low ground at the
/// low stand, the makes of the bed at the heights, the load passed to the open low ground, m³ per m², what settled, m,
/// and how fast the last step lowered each sample, m a year.
pub(super) struct Carried {
    pub(super) h: Vec<f64>,
    pub(super) low: Vec<bool>,
    pub(super) make: Vec<u8>,
    pub(super) offshore: Vec<f64>,
    pub(super) settled: Vec<f64>,
    pub(super) lowers: Vec<f64>,
}

/// The end of the wear on grid `g` (the module's doc) for `seed`, the channel law `channel`, from the ground `Carried`
/// and the last stage's grid, `from` samples a side to one, its heights and marks; the wear's books.
pub(super) struct Rise {
    seed: u64,
    g: Grid,
    channel: [f64; 2],
    books: Books,
    part: Option<Part>,
    at: usize,
}

/// Where the end of the wear stands.
enum Part {
    /// the loose ground to find from the last stage's grid, its heights and marks
    Mantle(Box<Carried>, (usize, Vec<f64>, Marks)),
    /// the shelf's load to gather, on the ground and its loose ground
    Load(Box<Carried>, Vec<f64>),
    /// the shelf's width under search
    Shelf(Box<Carried>, Vec<f64>, Box<Laying>),
    /// the shelf's edge to round and lay
    Edge(Box<Carried>, Vec<f64>, Option<Edge>),
    /// the high stand's flood over the open low ground (under `STAND_M`) with its draws, under way
    High(Box<Carried>, Vec<f64>, (Vec<bool>, Vec<f64>), Flooding),
    /// the high stand's take over its flood
    Take(Box<Carried>, Vec<f64>, Vec<bool>, Flood),
    /// the shore the high stand's lobes build out from
    Shore(Box<Carried>, Vec<f64>, Vec<bool>, Taken),
    /// the high stand's lobes
    Lobes(Box<Carried>, Vec<f64>, Vec<bool>, (Taken, Shore)),
    /// the ground worn
    Done(Worn),
}

/// The years of the last stage of the wear.
fn last_years() -> f64 {
    WEAR_YEARS * STAGES[STAGES.len() - 1].1
}

impl Rise {
    /// The end of the wear (the type's doc), none of it done.
    pub(super) fn new(seed: u64, g: &Grid, channel: [f64; 2], books: Books, (carried, last): (Carried, (usize, Vec<f64>, Marks))) -> Rise {
        Rise { seed, g: g.clone(), channel, books, part: Some(Part::Mantle(Box::new(carried), last)), at: 0 }
    }

    /// The ground worn; panics before the job is done.
    pub(super) fn worn(self) -> Worn {
        match self.part {
            Some(Part::Done(w)) => w,
            _ => panic!("the ground is worn only when its job is done"),
        }
    }

    /// The stages of the end of a wear on grid `g`, as far as it knows them before it begins: the mantle, the shelf's
    /// load, its edge, the high stand's flood, its take, its shore and its lobes (the tries of the shelf's width it
    /// learns of as it runs).
    pub(super) fn stages(g: &Grid) -> usize {
        6 + slices(g.n(), FLOOD_SLICE)
    }

    /// The loose ground (`space::mantle`) the last stage's marks give on its grid `from` samples a side to one, of
    /// heights `z`, carried to the samples; `OOZE_M` on the open low ground.
    fn mantle(&self, c: &Carried, (from, z, marks): (usize, Vec<f64>, Marks)) -> Vec<f64> {
        let g = &self.g;
        let soil = mantle(&g.coarser(from), (&z, &marks.drained), (&marks.settled, &marks.lowers), (CREEP, last_years()));
        g.carried((from, &soil), 1).iter().zip(&c.low).map(|(&d, &o)| if o { OOZE_M } else { d.max(0.0) }).collect()
    }

    /// Lay the shelf's edge `edge` on the ground `c` and its loose ground `loose` (none where there is no load; its load
    /// carried smooth from coarser grids, not to the samples of the shore its mouths reach: the waves take it all along
    /// the shore), and begin the high stand's flood.
    fn shelf(&mut self, mut c: Box<Carried>, mut loose: Vec<f64>, edge: Option<Edge>) -> Part {
        let g = &self.g;
        self.books.shelf = edge.map_or(0.0, |e| e.lay(g, (&mut c.h, &mut loose), &c.low));
        self.books.beyond = (0..g.n()).map(|k| c.offshore[k] * g.area(k)).sum::<f64>() - self.books.shelf;
        let open = open_low(g, &c.h, STAND_M);
        let flood = Flooding::new(&c.h, &open, &starts(g, &open, false));
        let draw = draws(self.seed, 1, g.n());
        Part::High(c, loose, (open, draw), flood)
    }

    /// The high stand's lobes `taken` from their shore on the ground `c` and its loose ground `loose` (none on ground
    /// with no land), and the liquid's rise to its stand: what lies under it and joins the open low ground `open` is of
    /// it.
    fn risen(&mut self, mut c: Carried, mut loose: Vec<f64>, open: &[bool], taken: Option<(Taken, Shore)>) -> Worn {
        let (g, n) = (&self.g, self.g.n());
        let (high, high_age) = match taken {
            Some(t) => high_lay(g, (&mut c.h, &mut loose), open, t, &mut self.books),
            None => (vec![0.0; n], vec![0.0; n]),
        };
        let Carried { h, low, make, settled, lowers, .. } = c;
        let settled: Vec<f64> = (0..n).map(|k| if low[k] { loose[k] } else { (settled[k] + high[k]).clamp(0.0, loose[k]) }).collect();
        // The age of the loose ground is the mean of its layers' by their depths: what the high stand laid (as old as
        // the high stand left its top) on what lay.
        let age: Vec<f64> = (0..n)
            .map(|k| {
                let under = (loose[k] - high[k]).max(0.0);
                let old = age(under, ((settled[k] - high[k]).clamp(0.0, under), last_years()), lowers[k]);
                if high[k] > 0.0 {
                    (high[k] * high_age[k] + under * old) / loose[k]
                } else {
                    old
                }
            })
            .collect();
        assert!(
            h.iter().chain(&age).chain(&loose).all(|x| x.is_finite()),
            "the start law leaves a height, a depth or an age that is not finite"
        );
        let open = open_low(g, &h, STAND_M);
        Worn { h, open, loose, settled, age, make, books: self.books }
    }
}

impl Job for Rise {
    type On = ();

    fn stage(&self) -> Option<&'static str> {
        Some(match self.part.as_ref()? {
            Part::Mantle(..) => "mantle",
            Part::Load(..) => "shelf load",
            Part::Shelf(..) => "shelf",
            Part::Edge(..) => "shelf edge",
            Part::High(..) => "high stand flood",
            Part::Take(..) => "high stand",
            Part::Shore(..) => "shore",
            Part::Lobes(..) => "lobes",
            Part::Done(_) => return None,
        })
    }

    fn step(&mut self, _: &mut ()) {
        let (part, g) = (self.part.take().expect("the rise's part"), &self.g);
        let done = matches!(part, Part::Done(_));
        self.part = Some(match part {
            Part::Mantle(c, last) => {
                let loose = self.mantle(&c, last);
                Part::Load(c, loose)
            }
            Part::Load(c, loose) => {
                let laying = Laying::new(g, &c.h, (&c.low, LOW_STAND_M, &c.offshore));
                Part::Shelf(c, loose, Box::new(laying))
            }
            Part::Shelf(c, loose, mut laying) => {
                if laying.try_width(g, &c.h, &c.low) {
                    let edge = laying.edge(g, &c.h, &c.low);
                    Part::Edge(c, loose, edge)
                } else {
                    Part::Shelf(c, loose, laying)
                }
            }
            Part::Edge(c, loose, edge) => self.shelf(c, loose, edge),
            Part::High(c, loose, (open, draw), mut flood) => {
                flood.take(g, (&c.h, &draw), FLOOD_SLICE);
                if flood.done() {
                    Part::Take(c, loose, open, flood.end())
                } else {
                    Part::High(c, loose, (open, draw), flood)
                }
            }
            Part::Take(mut c, loose, open, f) => match high_take(g, &mut c.h, (&c.lowers, self.channel), (&open, &f), &mut self.books) {
                Some(taken) => Part::Shore(c, loose, open, taken),
                None => Part::Done(self.risen(*c, loose, &open, None)),
            },
            Part::Shore(c, loose, open, taken) => {
                let shore = high_shore(g, &open);
                Part::Lobes(c, loose, open, (taken, shore))
            }
            Part::Lobes(c, loose, open, taken) => Part::Done(self.risen(*c, loose, &open, Some(taken))),
            done @ Part::Done(_) => done,
        });
        self.at += usize::from(!done);
    }

    fn at(&self) -> usize {
        self.at
    }

    fn of(&self) -> usize {
        let n = self.g.n();
        self.at
            + match self.part.as_ref().expect("the rise's part") {
                Part::Mantle(..) => Self::stages(&self.g),
                Part::Load(..) => Self::stages(&self.g) - 1,
                Part::Shelf(.., laying) => laying.tries() + 5 + slices(n, FLOOD_SLICE),
                Part::Edge(..) => 4 + slices(n, FLOOD_SLICE),
                Part::High(.., f) => slices(f.left(), FLOOD_SLICE) + 3,
                Part::Take(..) => 3,
                Part::Shore(..) => 2,
                Part::Lobes(..) => 1,
                Part::Done(_) => 0,
            }
    }
}
