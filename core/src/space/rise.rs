//! The end of the wear at the world's start as a job (`job::Seq`; the law: `space::wear`): the ground the last stage
//! left on the samples (`LastGround`) takes its loose ground (`space::mantle`), the shelf is laid on the open low ground
//! (`shelf::Laying`: its load, a try of its width a stage, its edge), the liquid rises to its stand and floods the
//! ground in slices (`drain::Flooding`), the high stand takes the catchments' load and lays its lobes from the shore
//! (`space::stand`), and what lies under the stand and joins the open low ground is of it (`Worn`). In the same fixed
//! serial order as run whole.

use super::delta::Laid;
use super::drain::{draws, open_low, starts, Flood, Flooding, FLOOD_SLICE};
use super::grid::Grid;
use super::lobing::Lobing;
use super::mantle::{age, mantle};
use super::shelf::{Edge, Laying};
use super::stand::{high_book, high_lobing, high_take, HighTake};
use super::wear::{Books, Marks, Worn, CREEP, LOW_STAND_M, OOZE_M, STAGES, STAND_M, WEAR_YEARS};
use crate::job::{nothing, slices, Entry, Seq};

/// The ground the wear's last stage left, carried to the samples (`wearing::Wear`): heights, the open low ground at the
/// low stand, the makes of the bed at the heights, the load passed to the open low ground, m³ per m², what settled, m,
/// and how fast the last step lowered each sample, m a year.
pub(super) struct LastGround {
    pub(super) h: Vec<f64>,
    pub(super) low: Vec<bool>,
    pub(super) make: Vec<u8>,
    pub(super) offshore: Vec<f64>,
    pub(super) settled: Vec<f64>,
    pub(super) lowers: Vec<f64>,
}

/// The last stage of the wear: its grid, samples a side to one to the samples' grid, its heights, m, and its marks.
pub(super) type LastStage = (usize, Vec<f64>, Marks);

/// The end of the wear (the module's doc) as a job (`job::Seq`): "mantle", "shelf load", "shelf" (a try of its width a
/// stage), "shelf spread", "shelf round", "shelf edge", "high stand flood" (in slices), "high stand" (its take), "high
/// stand bodies" (the bodies its lobes build into) and its lobes (`lobing::Lobing`, a job of their own).
pub(super) struct Rise(Seq<Rising, ()>);

crate::sequence_job!(Rise, ());

/// The end of the wear on grid `g` for `seed`, the channel law `channel`, as it goes: the wear's books; the ground the
/// last stage left (`LastGround`, out of it while the lobes lay) and the last stage's grid, `from` samples a side to one,
/// its heights and marks; the loose ground; the shelf's width under search, its edge and the edge's spread, rounded;
/// the high stand's open low ground and draws, its flood under way and found, its take, the load taken, m³, and its
/// lobes; and the ground worn.
struct Rising {
    seed: u64,
    g: Grid,
    channel: [f64; 2],
    books: Books,
    c: Option<Box<LastGround>>,
    last: Option<LastStage>,
    loose: Vec<f64>,
    laying: Option<Box<Laying>>,
    edge: Option<Edge>,
    spread: Vec<f64>,
    open: Vec<bool>,
    draw: Vec<f64>,
    flooding: Option<Flooding>,
    flood: Option<Flood>,
    take: Option<HighTake>,
    taken: f64,
    lobing: Option<Lobing>,
    worn: Option<Worn>,
}

/// What a stage of the end of the wear finds before the last stage's ground is carried to it, or while the lobes lay.
const NO_GROUND: &str = "the ground the wear's last stage left";

impl Rise {
    /// The end of the wear (the type's doc), none of it done.
    pub(super) fn new(seed: u64, g: &Grid, channel: [f64; 2], books: Books, (c, last): (LastGround, LastStage)) -> Rise {
        let rising = Rising {
            seed,
            g: g.clone(),
            channel,
            books,
            c: Some(Box::new(c)),
            last: Some(last),
            loose: Vec::new(),
            laying: None,
            edge: None,
            spread: Vec::new(),
            open: Vec::new(),
            draw: Vec::new(),
            flooding: None,
            flood: None,
            take: None,
            taken: 0.0,
            lobing: None,
            worn: None,
        };
        let entries = vec![
            Entry::stage("mantle", |r: &mut Rising, _: &mut ()| {
                let last = r.last.take().expect("the last stage's grid");
                r.loose = r.mantle(r.c.as_deref().expect(NO_GROUND), last);
            }),
            Entry::stage("shelf load", |r: &mut Rising, _: &mut ()| {
                let c = r.c.as_deref().expect(NO_GROUND);
                r.laying = Some(Box::new(Laying::new(&r.g, &c.h, (&c.low, LOW_STAND_M, &c.offshore))));
            }),
            Entry::repeat("shelf", Rising::width, |r| r.laying.as_ref().map_or(1, |l| l.tries())),
            Entry::stage("shelf spread", |r: &mut Rising, _: &mut ()| r.spread = r.edge.as_ref().map_or_else(Vec::new, |e| e.spread(&r.g))),
            Entry::stage("shelf round", |r: &mut Rising, _: &mut ()| {
                let low = &r.c.as_deref().expect(NO_GROUND).low;
                r.spread = if r.edge.is_some() { Edge::rounded(&r.g, low, std::mem::take(&mut r.spread)) } else { Vec::new() };
            }),
            Entry::stage("shelf edge", Rising::shelf),
            Entry::repeat("high stand flood", Rising::flood, |r| {
                r.flooding.as_ref().map_or(slices(r.g.n(), FLOOD_SLICE), |f| slices(f.left(), FLOOD_SLICE))
            }),
            Entry::stage("high stand", |r: &mut Rising, _: &mut ()| {
                let (mut c, f) = (r.c.take().expect(NO_GROUND), r.flood.take().expect("the high stand's flood"));
                r.take = high_take(&r.g, &mut c.h, (&c.lowers, r.channel), (&r.open, &f), &mut r.books);
                if r.take.is_none() {
                    let loose = std::mem::take(&mut r.loose);
                    r.worn = Some(r.risen(*c, loose, None));
                } else {
                    r.c = Some(c);
                }
            }),
            Entry::stage("high stand bodies", |r: &mut Rising, _: &mut ()| {
                if let (Some(take), Some(c)) = (r.take.take(), r.c.as_deref_mut()) {
                    let (h, loose) = (std::mem::take(&mut c.h), std::mem::take(&mut r.loose));
                    let (taken, lobing) = high_lobing(&r.g, (h, loose), std::mem::take(&mut r.open), take);
                    (r.taken, r.lobing) = (taken, Some(lobing));
                }
            }),
            Entry::later(
                |r: &mut Rising, _: &mut ()| r.lobing.take(),
                |r| if r.worn.is_some() { 0 } else { Lobing::stages(0) },
                nothing,
                |r, lobing, _| {
                    let ((h, loose), laid) = lobing.end();
                    high_book(r.taken, &laid, &mut r.books);
                    let c = r.c.take().expect(NO_GROUND);
                    r.worn = Some(r.risen(LastGround { h, ..*c }, loose, Some(laid)));
                },
            ),
        ];
        Rise(Seq::new(rising, entries, &mut ()))
    }

    /// The ground worn; panics before the job is done.
    pub(super) fn worn(self) -> Worn {
        self.0.into_state().worn.expect("the ground is worn only when its job is done")
    }

    /// The stages of the end of a wear on grid `g`, as far as it knows them before it begins: the mantle, the shelf's
    /// load, a try of its width, its edge spread, rounded and laid, the high stand's flood, its take, its bodies and its
    /// lobes (the tries of the shelf's width and the slices of its mouths it learns of as it runs).
    pub(super) fn stages(g: &Grid) -> usize {
        8 + slices(g.n(), FLOOD_SLICE) + Lobing::stages(0)
    }
}

/// The years of the last stage of the wear.
fn last_years() -> f64 {
    WEAR_YEARS * STAGES[STAGES.len() - 1].1
}

impl Rising {
    /// The loose ground (`space::mantle`) the last stage's marks give on its grid `from` samples a side to one, of
    /// heights `z`, carried to the samples; `OOZE_M` on the open low ground.
    fn mantle(&self, c: &LastGround, (from, z, marks): LastStage) -> Vec<f64> {
        let g = &self.g;
        let soil = mantle(&g.coarser(from), (&z, &marks.drained), (&marks.settled, &marks.lowers), (CREEP, last_years()));
        g.carried((from, &soil), 1).iter().zip(&c.low).map(|(&d, &o)| if o { OOZE_M } else { d.max(0.0) }).collect()
    }

    /// The next try of the shelf's width on the ground: whether it is found, and then its edge.
    fn width(&mut self, _: &mut ()) -> bool {
        let (c, laying) = (self.c.as_deref().expect(NO_GROUND), self.laying.as_mut().expect("the shelf's load"));
        if !laying.try_width(&self.g, &c.h, &c.low) {
            return false;
        }
        self.edge = self.laying.take().expect("the shelf's load").edge(&self.g, &c.h, &c.low);
        true
    }

    /// Lay the shelf's edge, rounded, on the ground and its loose ground (none where there is no load; its load carried
    /// smooth from coarser grids, not to the samples of the shore its mouths reach: the waves take it all along the
    /// shore), and begin the high stand's flood.
    fn shelf(&mut self, _: &mut ()) {
        let (g, c) = (&self.g, self.c.as_deref_mut().expect(NO_GROUND));
        let rounded = std::mem::take(&mut self.spread);
        self.books.shelf = self.edge.take().map_or(0.0, |e| e.lay(g, (&mut c.h, &mut self.loose), &rounded));
        self.books.beyond = (0..g.n()).map(|k| c.offshore[k] * g.area(k)).sum::<f64>() - self.books.shelf;
        self.open = open_low(g, &c.h, STAND_M);
        self.flooding = Some(Flooding::new(&c.h, &self.open, &starts(g, &self.open, false)));
        self.draw = draws(self.seed, 1, g.n());
    }

    /// The next slice of the high stand's flood over the open low ground (under `STAND_M`) with its draws: whether it
    /// has taken all its samples, and then the flood.
    fn flood(&mut self, _: &mut ()) -> bool {
        let (c, flooding) = (self.c.as_deref().expect(NO_GROUND), self.flooding.as_mut().expect("the high stand's flood"));
        flooding.take(&self.g, (&c.h, &self.draw), FLOOD_SLICE);
        if !flooding.done() {
            return false;
        }
        self.flood = Some(self.flooding.take().expect("the high stand's flood").end());
        true
    }

    /// The high stand's lobes `laid` on the ground `c` and its loose ground `loose` (none on ground with no land), and
    /// the liquid's rise to its stand: what lies under it and joins the open low ground is of it.
    fn risen(&self, c: LastGround, loose: Vec<f64>, laid: Option<Laid>) -> Worn {
        let (g, n) = (&self.g, self.g.n());
        let (high, high_age) = laid.map_or_else(|| (vec![0.0; n], vec![0.0; n]), |l| (l.on, l.age));
        let LastGround { h, low, make, settled, lowers, .. } = c;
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
