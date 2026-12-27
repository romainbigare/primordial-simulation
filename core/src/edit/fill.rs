//! A basin of liquid made by an edit (`Act::Basin`, `basin`) as a job: the ground read anew where the samples are
//! stale, the basin dug, the samples built again over it, and its liquid poured in.

use super::anew::anew;
use super::basin::Undug;
use super::{Act, Brush, Edit};
use crate::flow::build::Rebuild;
use crate::job::{same, Entry, Job, Seq};
use crate::World;

/// A basin of liquid made by an edit, as a job (`job::Seq`). Where the samples are stale (`World::stale`, known as it
/// begins), the ground is read anew first (`anew`), as the basin reads the ground on them; the basin is dug ("dig",
/// `World::dig`); where it was, the samples are built again over the ground it moved (`Rebuild::reshape`, a job of its
/// own) and its liquid poured in ("filled", `World::fill_basin`); where none was dug but the ground was read anew, the
/// liquid settles over it as `World::settle` would have (which finds nothing due then). It has no stage where its edit's
/// numbers cannot be made (`Edit::valid`), the world has no key liquid or the basin no depth.
pub struct Fill(Seq<Digging, World>);

crate::sequence_job!(Fill, World);

/// What passes from one stage of a fill to the next: its edit, the basin's brush and depth, m, the key liquid, whether
/// the ground was read anew, and once the dig ran, what it dug (`World::dig`).
struct Digging {
    e: Edit,
    b: Brush,
    depth: f64,
    liquid: usize,
    read: bool,
    dug: Option<Result<usize, Undug>>,
}

impl Fill {
    /// The basin of the edit `e` (`Act::Basin`: one `depth_m` deep under a brush of radius `radius_m` about its place)
    /// on world `w`.
    pub fn new(w: &mut World, e: Edit) -> Fill {
        crate::flow::ensure(w);
        let Act::Basin { radius_m, depth_m: depth } = e.act else { panic!("a fill of no basin") };
        let b = Brush { centre: e.place, radius_m };
        let liquid = crate::cover::Parts::of(&w.chem).map(|p| p.liquid).filter(|_| e.valid() && depth > 0.0);
        let read = liquid.is_some() && w.stale();
        let mut entries = if read { anew(w) } else { Vec::new() };
        if liquid.is_some() {
            let reshape = Rebuild::reshape(w).of();
            entries.extend([
                Entry::stage("dig", |d: &mut Digging, w: &mut World| d.dug = Some(w.dig(d.b, d.depth))),
                Entry::later(
                    |d: &mut Digging, w: &mut World| d.made().then(|| Rebuild::reshape(w)),
                    move |d: &Digging| if matches!(d.dug, Some(Err(_))) { 0 } else { reshape },
                    same,
                    |_, _, _| {},
                ),
                Entry::stage("filled", |d: &mut Digging, w: &mut World| match d.dug {
                    Some(Ok(centre)) => w.fill_basin(centre, d.liquid),
                    _ if d.read => crate::flow::settle(w),
                    _ => {}
                }),
            ]);
        }
        let state = Digging { e, b, depth, liquid: liquid.unwrap_or(0), read, dug: None };
        Fill(Seq::new(state, entries, w))
    }

    /// Its stages on ground that is not stale (`World::stale`): the dig, the reshape and the fill.
    pub fn stages(w: &mut World) -> usize {
        2 + Rebuild::reshape(w).of()
    }

    /// Whether the basin was made (none before it is dug).
    fn made(&self) -> bool {
        self.0.state().made()
    }

    /// Why the basin was not dug (none where it was, or before it is dug).
    pub fn refused(&self) -> Option<Undug> {
        self.0.state().dug.and_then(Result::err)
    }

    /// Its edit told as `World::edit` tells it (`World::tell`), made where the basin was; whether it was.
    pub fn tell(self, w: &mut World) -> bool {
        let made = self.made();
        w.tell(&self.0.into_state().e, made);
        made
    }
}

impl Digging {
    /// Whether the basin was dug.
    fn made(&self) -> bool {
        matches!(self.dug, Some(Ok(_)))
    }
}

impl World {
    /// The basin of liquid of the edit `e` (`Act::Basin`, the job `Fill` straight through): whether it was made.
    pub(crate) fn basin(&mut self, e: &Edit) -> bool {
        let mut fill = Fill::new(self, e.clone());
        fill.run(self);
        fill.made()
    }
}
