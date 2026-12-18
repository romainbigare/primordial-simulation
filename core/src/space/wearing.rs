//! The wear at the world's start as a job (`job::Seq`; its law is `space::wear`): its steps on each grid of
//! `wear::STAGES` (`wear_grids::Grids`, a job of its own), then the ground the last leaves carried to the samples ("worn
//! ground"), and the end of the wear (`space::rise`, a job of its own). The ground is the same bit for bit however the
//! job is staged.

use super::grid::Grid;
use super::rise::{LastGround, LastStage, Rise};
use super::strata::Strata;
use super::wear::{Books, Worn};
use super::wear_grids::Grids;
use crate::job::{nothing, Entry, Seq};

/// The ground worn on grid `g` (`Worn`), where the terrain's noise stands at `rise`, m, on the grid `by` times coarser
/// (`wear::noise_grid`), and its bed's layers are folded `fold`, m, its bodies stand over the share `body` of each
/// sample (on that grid too) and their rims over the share `rim` (on `g`), and the strata are `strata`: flowing liquid
/// wears each sample's bed as fast as its make at the height it stands at (`Strata::make`, `Strata::cut`) times `CUT`,
/// the top of the stack rising with the land. Each stage's grid takes the noise's mean over each of its samples (a grid
/// finer than the noise's, the noise carried to it); the first starts from the low stand on land (`LOW_STAND_M`; the
/// noise's heights under it) and a roughness of `ROUGH_M` drawn from the seed, each later one from the last carried to
/// it, down to the samples'. On every grid the open low ground (under the low stand) stands at the noise's heights and
/// land no lower than the low stand. What reaches the open low ground lies there at the end as a shelf under the low
/// stand's shore (`shelf::Laying`) over `OOZE_M` of loose ground, and the last stage's marks give the land's loose ground
/// (`space::mantle`); the open low ground it ends with is what lies under 0 m joined to it. A job (the module's doc).
pub(super) struct Wear(Seq<Wearing, ()>);

crate::sequence_job!(Wear, ());

/// The wear as it goes: the seed, the samples' grid and the channel law; its steps on the grids once done, the ground
/// they leave on the samples with the wear's books, and the ground worn.
struct Wearing {
    seed: u64,
    g: Grid,
    channel: [f64; 2],
    grids: Option<Grids>,
    ground: Option<(Books, (LastGround, LastStage))>,
    worn: Option<Worn>,
}

impl Wear {
    /// The wear (the type's doc), none of it done.
    pub(super) fn new(
        seed: u64,
        g: &Grid,
        (by, rise): (usize, Vec<f64>),
        (fold, [body, rim], strata): (Vec<f64>, [Vec<f64>; 2], Strata),
        channel: [f64; 2],
    ) -> Wear {
        let wearing = Wearing { seed, g: g.clone(), channel, grids: None, ground: None, worn: None };
        let grids = Grids::new(seed, g, (by, rise), (fold, [body, rim], strata));
        let entries = vec![
            Entry::job(grids, nothing, |w: &mut Wearing, grids, _| w.grids = Some(grids)),
            Entry::stage("worn ground", |w: &mut Wearing, _: &mut ()| w.ground = w.grids.take().map(Grids::ground)),
            Entry::later(
                |w: &mut Wearing, _: &mut ()| {
                    let (books, ground) = w.ground.take().expect("the worn ground");
                    Some(Rise::new(w.seed, &w.g, w.channel, books, ground))
                },
                |w| Rise::stages(&w.g),
                nothing,
                |w, rise, _| w.worn = Some(rise.worn()),
            ),
        ];
        Wear(Seq::new(wearing, entries, &mut ()))
    }

    /// The ground worn; panics before the job is done.
    pub(super) fn worn(self) -> Worn {
        self.0.into_state().worn.expect("the ground is worn only when its job is done")
    }

    /// The stages of the wear on grid `g`, its noise on the grid `by` times coarser (the type's doc), as far as it knows
    /// them before it begins.
    pub(super) fn stages(g: &Grid, by: usize) -> usize {
        Grids::stages(g, by) + 1 + Rise::stages(g)
    }
}
