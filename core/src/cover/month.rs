//! The cover's passes of a month: after its month on the chunks of `life` (`life::month`) its seeds land and what it
//! built is counted (`landed`), and before each air step the light set aside in each cell's aside node that its cover
//! does not claim goes back to the ground (`claims`, `release`; laws.md 1.4).

use crate::store::{apply, Batch, Class};
use crate::World;
use serde::{Deserialize, Serialize};

/// The plants lost to competition between crowns, before light capture and after growth. Each pair
/// counts the kg of all parts returned to the ground and the number of plants that held them.
#[derive(Clone, Copy, Debug, Default)]
pub struct Turnover {
    /// Body matter and walls falling from cover and its bank in the monthly books, kg.
    pub litter: f64,
    pub before_light: (f64, f64),
    pub after_growth: (f64, f64),
}

impl Turnover {
    /// Add the losses of a cell or a chunk in the order of the work.
    pub(crate) fn add(&mut self, other: Self) {
        self.litter += other.litter;
        self.before_light.0 += other.before_light.0;
        self.before_light.1 += other.before_light.1;
        self.after_growth.0 += other.after_growth.0;
        self.after_growth.1 += other.after_growth.1;
    }
}

/// What a slot of cover ran at in its cell's month, as the law used it, for the tape (`Counters::ran_month`; no law
/// reads it): its activity (`cover::activity` of its footing, under the liquid full), the share of it frozen
/// (`cover::frozen`), the share of its leaves it lost to the cold and the season, and the share of its ground under the
/// liquid (`Footing::wet`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Ran {
    pub act: f32,
    pub frozen: f32,
    pub fell: f32,
    pub wet: f32,
}

/// What a cell's cover ran at in its month, for the tape (`Counters::ran_month`; no law reads it): the share of what
/// the drier rest of its land holds for roots that it held, as its roots read it (`cover::moist` off the strips; on
/// the saturated strips they read all of it; none where it holds no land), and what each slot ran at (`Ran`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct CellRan {
    pub roots: f32,
    pub slots: [Ran; super::SLOTS],
}

impl Default for CellRan {
    fn default() -> Self {
        CellRan { roots: f32::NAN, slots: [Ran::default(); super::SLOTS] }
    }
}

/// After the month of every chunk (`life::month`): the cover's seeds land (`cover::land`), what each cell's cover
/// built is counted into its year (`grown`), and what its slots ran at becomes its last month's (`ran`); after the
/// year's last month its patches age and alike ones fuse (`patches::year`).
pub fn landed(w: &mut World) {
    super::land(w);
    grown(w);
    ran(w);
    let year = w.cfg.months_per_year as u64;
    if w.month() % year == year - 1 {
        super::patches::year(w);
    }
}

/// What each cell's cover ran at in the month (`Counters::ran`) becomes its last month's (`Counters::ran_month`); a
/// cell whose cover did not run holds none.
fn ran(w: &mut World) {
    let (n, c) = (w.mesh.cells().n(), &mut w.counts);
    c.ran_month.clear();
    c.ran_month.resize(n, CellRan::default());
    for (i, r) in std::mem::take(&mut c.ran) {
        c.ran_month[i as usize] = r;
    }
}

/// What each cell's cover built in the month is added to its year (`Counters::grown_year`); after the year's last
/// month that year is the last whole one (`Counters::grown_last`), for the tape.
fn grown(w: &mut World) {
    let (n, year) = (w.mesh.cells().n(), w.cfg.months_per_year as u64);
    let last = w.month() % year == year - 1;
    let c = &mut w.counts;
    c.grown_year.resize(n, 0.0);
    for (i, kg) in std::mem::take(&mut c.grown) {
        c.grown_year[i as usize] += kg;
    }
    if last {
        c.grown_last = std::mem::take(&mut c.grown_year);
    }
}

/// Per cell, what its cover claims of its aside node, J: the light set aside for it since its last month
/// (`cover::step`), its `Cover::keep` of what its capture area absorbed since.
fn claims(w: &World) -> Vec<f64> {
    let mut claim = vec![0.0; w.mesh.cells().n()];
    let Some(p) = super::Parts::of(&w.chem) else { return claim };
    let mm = p.mm(&w.chem);
    for (i, c) in w.life.cells.iter().map(|x| &x.cover).enumerate().filter(|e| e.1.keep > 0.0) {
        let abs: f64 = c.held().map(|x| c.leaf(&mm, x) * (1.0 - c.reflectance(&w.chem, &p, x))).sum();
        claim[i] += c.keep as f64 * abs * (w.light[i] - c.mark);
    }
    claim
}

/// Before an air step: the heat each aside node holds that its cover does not claim (`claims`) goes back to its
/// ground, so the step starts from it.
pub fn release(w: &mut World) {
    let mut back = Batch::new([Class::Aside, Class::Ground], &[]);
    for (i, c) in claims(w).into_iter().enumerate() {
        let free = w.store.heat(Class::Aside)[i] - c;
        if free > 0.0 {
            back.link((i, i), free);
        }
    }
    apply(w, &[back.flux()], &[]);
}
