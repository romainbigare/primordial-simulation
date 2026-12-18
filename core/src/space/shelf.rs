//! The shelf the wear at the world's start lays on the open low ground (laws.md 0 and 5): what flowing liquid and
//! creep carry off the land into the open low ground (`space::wear`) settles where the liquid slows, at the mouths of
//! the channels, and the waves spread it along the shore. Each sample of the shore takes the load that reached the
//! shore within `ALONG_M` of it, as a share of that stretch of shore; from it the load builds out a platform a little
//! under the level of its liquid (`TOPSET_M`, a delta's topset), its width in proportion to that load, and a front that
//! falls from the platform's edge at the slope of the load at rest under liquid (`FORESET`, a delta's foreset; Gilbert
//! 1885). So a
//! channel that brings much load builds a fan at its mouth, a coast that gets little keeps its steep drop, and the
//! width that makes the shelf hold all the load is found by false position (`TOLERANCE`).

use super::grid::Grid;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// The depth under the level of the low ground's liquid the load fills the open low ground up to, m: a delta's
/// platform, where the waves stir the bed.
const TOPSET_M: f64 = 10.0;
/// The slope of the front of the load under liquid, rise over run: its angle of rest there.
pub(super) const FORESET: f64 = 0.3;
/// Half the width over which the edge of the shelf is rounded, m: its front's top rolls over as a clinoform's does, not
/// at a corner (Pirmez, Pratson and Steckler 1998, from memory).
const ROUNDED_M: f64 = 250.0;
/// Half the length of shore the waves spread a mouth's load along, m.
const ALONG_M: f64 = 5e3;
/// The search for the shelf's width stops within this share of it, or where the shelf holds the load to this share; the
/// shelf is then thinned to hold it exactly.
const TOLERANCE: f64 = 1e-2;
/// The share of its load the rounded shelf holds it to, and the most rounds that thicken it where its top holds samples
/// back (`lay`).
const EXACT: f64 = 1e-12;
const ROUNDS: usize = 50;

/// A sample of the open low ground in the reach of the shelf (`shelf`): by how far it lies inside the platform's edge,
/// m (less than 0 past it), and the sample of the shore whose platform that is; the farthest first, then the least
/// indices.
struct Inside(f64, usize, usize);

impl Ord for Inside {
    fn cmp(&self, o: &Self) -> Ordering {
        self.0.total_cmp(&o.0).then(o.1.cmp(&self.1)).then(o.2.cmp(&self.2))
    }
}
impl PartialOrd for Inside {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Inside {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Inside {}

/// The shelf laid on the open low ground of grid `g` from the load `offshore` (m³ per m² of each sample, by the shore,
/// where it was carried from coarser grids smooth), adding it to the loose ground: the load each sample of the shore
/// takes, the volume, m³, the height of the platform and the lowest of the open low ground, m, and the search for the
/// width a m³ of load builds (`Width`), a try at a time (`try_width`), then its edge (`edge`).
pub(super) struct Laying {
    load: Vec<f64>,
    volume: f64,
    top: f64,
    floor: f64,
    width: Width,
}

impl Laying {
    /// The shelf of the load `offshore` on the open low ground `open` of heights `h` on grid `g`, its liquid at `stand`,
    /// m (the type's doc), no width tried yet.
    pub(super) fn new(g: &Grid, h: &[f64], (open, stand, offshore): (&[bool], f64, &[f64])) -> Laying {
        let n = g.n();
        let brought: Vec<f64> = (0..n).map(|k| offshore[k] * g.area(k)).collect();
        let volume: f64 = brought.iter().sum();
        let shore: Vec<f64> = (0..n).map(|k| if open[k] && g.around(k).any(|(j, _)| !open[j]) { 1.0 } else { 0.0 }).collect();
        let (along, shores) = (g.spread(&brought, ALONG_M), g.spread(&shore, ALONG_M));
        let load: Vec<f64> = (0..n).map(|k| if shore[k] > 0.0 { along[k] / shores[k] } else { 0.0 }).collect();
        let floor = (0..n).filter(|&k| open[k]).map(|k| h[k]).fold(0.0, f64::min);
        let width = Width::new(g, (&load, volume));
        Laying { load, volume, top: stand - TOPSET_M, floor, width }
    }

    /// Try the next width on the open low ground `open` of heights `h` on grid `g` (`Width`); returns whether the width
    /// is found.
    pub(super) fn try_width(&mut self, g: &Grid, h: &[f64], open: &[bool]) -> bool {
        let Some(wide) = self.width.next() else { return true };
        let held = self.laid(g, h, open, wide).iter().map(|&(k, t)| t * g.area(k)).sum::<f64>();
        self.width.held(held);
        false
    }

    /// The shelf's thickness on each sample it reaches at the width `wide` (`shelf`).
    fn laid(&self, g: &Grid, h: &[f64], open: &[bool], wide: f64) -> Vec<(usize, f64)> {
        shelf(g, h, open, (&self.load, wide), (self.top, self.floor))
    }

    /// The shelf at the width found on the heights `h` (`Edge`): none where there is no load.
    pub(super) fn edge(self, g: &Grid, h: &[f64], open: &[bool]) -> Option<Edge> {
        if self.volume <= 0.0 {
            return None;
        }
        let n = g.n();
        let mut thick = vec![0.0; n];
        self.laid(g, h, open, self.width.hi.0).iter().for_each(|&(k, t)| thick[k] = t);
        let target = self.volume.min((0..n).map(|k| thick[k] * g.area(k)).sum::<f64>());
        let room: Vec<f64> = h.iter().map(|&z| (self.top - z).max(0.0)).collect();
        Some(Edge { thick, room, target })
    }

    /// The tries the search may still take, as far as it knows them.
    pub(super) fn tries(&self) -> usize {
        self.width.tries()
    }
}

/// The search for the width a m³ of the load of each sample of the shore builds, m per m³, at which the shelf holds
/// the volume, m³, a try at a time (`next`, `held`): first as if the shelf stood `TOPSET_M` thick along a shore of the
/// samples' side, doubled until the shelf holds the load (where the open low ground is full to the platform before,
/// the rest leaves the map), then by false position between the two last (Illinois: Dowell and Jarratt 1971). Its
/// lowest and highest widths tried, each with what the shelf held there less the volume, m³, and the side the last
/// false position moved.
struct Width {
    volume: f64,
    lo: (f64, f64),
    hi: (f64, f64),
    side: i8,
    ask: Ask,
}

/// What the search tries next: the first width, twice the highest, none (where the first held more than the load), a
/// width between the lowest and the highest by false position; or nothing, the width found (the highest).
#[derive(Clone, Copy)]
enum Ask {
    First,
    Twice,
    Zero,
    Between,
    Found,
}

impl Width {
    /// The search for the load `load` of each sample of grid `g` and its volume `volume`, m³ (the type's doc): none to
    /// search where there is no load.
    fn new(g: &Grid, (load, volume): (&[f64], f64)) -> Width {
        let along_shore: f64 = load.iter().sum::<f64>() * g.dy * TOPSET_M;
        let ask = if volume > 0.0 { Ask::First } else { Ask::Found };
        Width { volume, lo: (0.0, f64::NAN), hi: (volume / along_shore / g.dy, 0.0), side: 0, ask }
    }

    /// The width to try next, m per m³; none once found.
    fn next(&self) -> Option<f64> {
        match self.ask {
            Ask::First => Some(self.hi.0),
            Ask::Twice => Some(2.0 * self.hi.0),
            Ask::Zero => Some(0.0),
            Ask::Between => Some(self.between()),
            Ask::Found => None,
        }
    }

    /// The width between the lowest and the highest by false position.
    fn between(&self) -> f64 {
        let (lo, hi) = (self.lo, self.hi);
        (lo.0 * hi.1 - hi.0 * lo.1) / (hi.1 - lo.1)
    }

    /// What the shelf holds at the width `next` gave, m³.
    fn held(&mut self, held: f64) {
        let f = held - self.volume;
        match self.ask {
            Ask::First => {
                self.hi.1 = f;
                self.doubling();
            }
            Ask::Twice if f <= self.hi.1 => self.doubled(),
            Ask::Twice => {
                (self.lo, self.hi) = (self.hi, (2.0 * self.hi.0, f));
                self.doubling();
            }
            Ask::Zero => {
                self.lo.1 = f;
                self.zeroed();
            }
            Ask::Between => {
                let w = self.between();
                if f < 0.0 {
                    self.lo = (w, f);
                    self.hi.1 /= if self.side == -1 { 2.0 } else { 1.0 };
                    self.side = -1;
                } else {
                    self.hi = (w, f);
                    self.lo.1 /= if self.side == 1 { 2.0 } else { 1.0 };
                    self.side = 1;
                }
                self.closing();
            }
            Ask::Found => {}
        }
    }

    /// The highest width doubled while the shelf holds less than the load there.
    fn doubling(&mut self) {
        if self.hi.1 < 0.0 {
            self.ask = Ask::Twice;
        } else {
            self.doubled();
        }
    }

    /// The doubling done: where no lower width was tried and the highest holds more, what none holds is tried.
    fn doubled(&mut self) {
        if self.lo.1.is_nan() && self.hi.1 > 0.0 {
            self.ask = Ask::Zero;
        } else {
            self.zeroed();
        }
    }

    /// Where the fronts alone, with no platform, hold more than the load, they are thinned to it; then the false
    /// position.
    fn zeroed(&mut self) {
        if self.lo.1 >= 0.0 {
            self.hi = self.lo;
        }
        self.closing();
    }

    /// False position while the highest holds more than `TOLERANCE` of the load over it, the lowest less, and they lie
    /// more than `TOLERANCE` of the highest apart.
    fn closing(&mut self) {
        let (lo, hi) = (self.lo, self.hi);
        let open = hi.1 > TOLERANCE * self.volume && lo.1 < 0.0 && hi.0 - lo.0 > TOLERANCE * hi.0;
        self.ask = if open { Ask::Between } else { Ask::Found };
    }

    /// The tries left, as far as the search knows them: the next one, till the width is found.
    fn tries(&self) -> usize {
        usize::from(!matches!(self.ask, Ask::Found))
    }
}

/// The shelf at the width found (`Laying::edge`): its thickness on each sample, m, the room each sample has under the
/// platform, m, and the volume it holds, m³: all the load, or on a map whose open low ground the platform fills, what
/// it holds.
pub(super) struct Edge {
    thick: Vec<f64>,
    room: Vec<f64>,
    target: f64,
}

impl Edge {
    /// Its thickness spread over `ROUNDED_M` on grid `g` (`Grid::spread`): the first stage of its rounding (`lay`).
    pub(super) fn spread(&self, g: &Grid) -> Vec<f64> {
        g.spread(&self.thick, ROUNDED_M)
    }

    /// Its thickness rounded over `ROUNDED_M` from its `spread` (`spread`): the mean over a square that wide, the land
    /// in it as none, on the open low ground `open` of grid `g` alone.
    pub(super) fn rounded(g: &Grid, open: &[bool], spread: Vec<f64>) -> Vec<f64> {
        let share = g.spread(&vec![1.0; g.n()], ROUNDED_M);
        (0..g.n()).map(|k| if open[k] { spread[k] / share[k] } else { 0.0 }).collect()
    }

    /// Lay the shelf with its edge rounded (`rounded`: its top's edge rounds off toward the shore), thinned or
    /// thickened to hold its volume, never over the room each sample has: where the rounding would raise a sample over
    /// it, the rest thickens the others, a round at a time. Laid on the heights `h` and the loose ground `loose`, m, of
    /// grid `g`; returns the volume laid, m³.
    pub(super) fn lay(self, g: &Grid, (h, loose): (&mut [f64], &mut [f64]), rounded: &[f64]) -> f64 {
        let Edge { room, target, .. } = self;
        let held = |scale: f64| (0..g.n()).map(|k| (rounded[k] * scale).min(room[k]) * g.area(k)).sum::<f64>();
        let mut scale = 1.0;
        for _ in 0..ROUNDS {
            let now = held(scale);
            if now <= 0.0 || (now - target).abs() <= EXACT * target {
                break;
            }
            scale *= target / now;
        }
        (0..g.n())
            .filter(|&k| rounded[k] > 0.0)
            .map(|k| {
                let t = (rounded[k] * scale).min(room[k]);
                h[k] += t;
                loose[k] += t;
                t * g.area(k)
            })
            .sum()
    }
}

/// The thickness of the shelf on each sample of the open low ground `open` it reaches, m, where each sample of the
/// shore builds a platform `wide` m per m³ of its `load` wide at the height `top`, fronted at `FORESET` down to the
/// lowest of the heights `h`, `floor`: a sample lies inside the edge by the most, over the samples of the shore whose
/// platform reaches it through the open low ground, of that one's width less the straight distance to it, so a
/// platform is a round lobe about its mouth as a delta's is (a distance summed step by step along the grid's eight
/// ways would make it an octagon with straight sides).
fn shelf(g: &Grid, h: &[f64], open: &[bool], (load, wide): (&[f64], f64), (top, floor): (f64, f64)) -> Vec<(usize, f64)> {
    let reach = (top - floor).max(0.0) / FORESET;
    let mut inside = vec![f64::NEG_INFINITY; g.n()];
    let mut heap: BinaryHeap<Inside> = (0..g.n()).filter(|&k| load[k] > 0.0).map(|k| Inside(wide * load[k], k, k)).collect();
    heap.iter().for_each(|i| inside[i.1] = i.0);
    let mut out = Vec::new();
    while let Some(Inside(v, k, from)) = heap.pop() {
        if v < inside[k] {
            continue;
        }
        let at = top - FORESET * (-v).max(0.0);
        if at > h[k] {
            out.push((k, at - h[k]));
        }
        for (j, _) in g.around(k) {
            let by = wide * load[from] - g.apart(j, from);
            if open[j] && by > inside[j] && by > -reach {
                inside[j] = by;
                heap.push(Inside(by, j, from));
            }
        }
    }
    out
}
