//! Edits that kill the plants of a share of a cell (`World::clear`, `World::drown`, `World::flatten`): a new patch whose
//! plants died above the ground, as a clearing, a flood or a blast makes it.

use super::budget::{held, DIED};
use super::patches::{clear_whole, open};
use super::{Cover, Footprint, Parts, NO_ROOT, NP, SLOTS, WALL};
use crate::World;

impl Cover {
    /// The slots whose plants stand taller than `surface_m` (`Cover::height`, their walls at density `rho`).
    fn tall_slots(&self, ph: &crate::Physics, mm: &[f64; NP], rho: f64) -> [bool; SLOTS] {
        std::array::from_fn(|x| self.root[x] != NO_ROOT && self.height(ph, mm, rho, x) > ph.surface_m)
    }

    /// The stems of the plants taller than `surface_m` the share `s` of its ground kills, the share `stand` of them
    /// left standing dead: their amount, mol, and the mean height they stood to, m (by amount; 0 for none).
    fn walls_left_standing(&self, w: &World, p: &Parts, (s, stand): (f64, f64)) -> (f64, f64) {
        let mm = p.mm(&w.chem);
        let rho = w.chem.subs[p.sub[WALL]].density[0];
        let (mut mol, mut tall) = (0.0, 0.0);
        for x in (0..SLOTS).filter(|&x| self.root[x] != NO_ROOT) {
            let h = self.height(&w.cfg.phys, &mm, rho, x);
            if h > w.cfg.phys.surface_m {
                let m = self.walls(&w.cfg.phys, &mm, x) / mm[WALL] * s * stand;
                (mol, tall) = (mol + m, tall + m * h);
            }
        }
        (mol, if mol > 0.0 { tall / mol } else { 0.0 })
    }
}

/// How a clearing kills (`World::kill`): the share of the walls of its tall plants left dead on the new patch, whether
/// the seeds lying there are washed away, and how those walls lie (`Patch::lie`: a unit vector along them, foot to
/// top; none: they stand), whether it takes only the slots of tall plants (`tall`), and whether the dead ground is a
/// patch of its own (`opens`) or the share is taken evenly from every patch (a thinning).
struct Death {
    stand: f64,
    washed: bool,
    lie: [f64; 2],
    tall: bool,
    opens: bool,
}

impl World {
    /// An edit: the share `s` (above 0, at most 1) of cell `i` becomes a new patch of its cover (`open`; the whole cell:
    /// its patches one, `clear_whole`), on the ground of the cell `foot` says (`Patch::foot`; its sample the cell's
    /// sample nearest its point, `World::sample_in`; none: about the cell's centre, `World::centre_sample`), whose
    /// plants all die above
    /// the ground, a clearing: of every slot the share `s` of its amounts goes to the cell's ground as remains with its
    /// heat, its plants with it (`Cover::cut`), booked as the cover's deaths (`DIED`). Its seeds lying, its cured leaves
    /// and its dead walls stay. False (nothing done) for a share outside that or a chemistry with no cover.
    pub fn clear(&mut self, i: usize, s: f64, foot: Option<Footprint>) -> bool {
        self.kill(i, s, foot, Death { stand: 0.0, washed: false, lie: [0.0; 2], tall: false, opens: true }).is_some()
    }

    /// A clearing as a flood makes it (`clear`), but of the walls of the plants taller than `Physics::surface_m` the
    /// share `Config::edit_stand` stays standing dead on the new patch (`Patch::snag`, as a flame's dead walls do), its
    /// trees dead on their feet; the rest lie as remains. The standing walls stay in the cover, so only the amounts that
    /// lie are booked as dying. The seeds lying on that ground are washed away with the mud. Returns what lies dead on
    /// the cell's ground, mol of each substance (none: nothing done), which the flood may carry on.
    pub fn drown(&mut self, i: usize, s: f64, foot: Option<Footprint>) -> Option<Vec<(usize, f64)>> {
        self.kill(i, s, foot, Death { stand: self.cfg.edit_stand, washed: true, lie: [0.0; 2], tall: false, opens: true })
    }

    /// A clearing as a blast makes it (`clear`): the air blast of an impact throws the trees down (Melosh 1989, ch. 6;
    /// at Tunguska the trunks lie pointing away from the blast: Florenskiy 1963), so of the walls of the plants taller
    /// than `Physics::surface_m` the share `Config::edit_stand` lies dead on the new patch, felled along `way` (a unit
    /// vector, east and south, from the blast; `Patch::lie`), the rest broken up as remains. They stay in the cover as
    /// the standing dead do, and rot to remains as those fall (`grow::fall`). The seeds lying stay. The same blast breaks the
    /// takers on that share, all of them (the blast that felled the forest at Tunguska killed the animals under it:
    /// Florenskiy 1963, from memory; `slay`, cause `BROKEN`).
    pub fn flatten(&mut self, i: usize, s: f64, foot: Option<Footprint>, way: [f64; 2]) -> bool {
        let made = self.kill(i, s, foot, Death { stand: self.cfg.edit_stand, washed: false, lie: way, tall: false, opens: true }).is_some();
        if made {
            self.slay_under(i, (crate::life::BROKEN, way[0].to_bits() ^ way[1].to_bits().rotate_left(29) ^ s.to_bits().rotate_left(13)), s);
        }
        made
    }

    /// What the shape of a boot or a finger does to the plants of cell `i`: the share `s` of its land lies under the shape about `at`
    /// (squares), and the plants there all die and lie as remains (`tall` false), or only the tall plants do (`tall`;
    /// those taller than `Physics::surface_m`). The cover knows no place smaller than a sample of its ground, so a shape
    /// of under one sample's share (`World::sample_share`) opens no patch: it thins every patch of the cell by `s`
    /// (the cell's mean stand is felled, `s` of it), and so does one that takes the tall plants alone (the low plants
    /// stand over the ground of a patch whole). A wider shape of all plants is a clearing (`clear`). Returns what lies
    /// dead on the cell's ground, mol of each substance (none: nothing done).
    pub fn trample(&mut self, i: usize, s: f64, at: [f32; 2], tall: bool) -> Option<Vec<(usize, f64)>> {
        let opens = !tall && s >= self.sample_share(i);
        self.kill(i, s, Some(Footprint::Near(at)), Death { stand: 0.0, washed: false, lie: [0.0; 2], tall, opens })
    }

    /// The clearing of `clear` of the share `s` of cell `i`, the walls of its tall plants left dead and the seeds lying
    /// washed as `how` says. Where the new patch joins one in use (all are), the larger of the two keeps its place
    /// (`Patch::foot`). Returns what it laid dead on the cell's ground, mol of each substance (none: nothing done).
    fn kill(&mut self, i: usize, s: f64, foot: Option<Footprint>, how: Death) -> Option<Vec<(usize, f64)>> {
        let p = Parts::of(&self.chem)?;
        if !(s > 0.0 && s <= 1.0) {
            return None;
        }
        let point = match foot.filter(|_| how.opens) {
            Some(Footprint::Near(p) | Footprint::Flood { at: p, .. }) => self.sample_in(i, p.map(f64::from)),
            None => self.centre_sample(i),
        } as u32;
        let (mm, rho, e) = (p.mm(&self.chem), self.chem.subs[p.sub[WALL]].density[0], p.content(&self.chem));
        let (walls, tall) = self.life.cells[i].cover.walls_left_standing(self, &p, (s, how.stand));
        let c = &mut self.life.cells[i].cover;
        let t = c.temp(&self.chem, &p);
        let taken = if how.tall { c.tall_slots(&self.cfg.phys, &mm, rho) } else { [true; SLOTS] };
        let (mut dead, mut heat) = c.cut(&self.chem, &p, s, |x| taken[x]);
        // A flood washes the seeds lying on the ground it covers away with its mud; a clearing leaves them.
        if how.washed {
            let (gone, warmth) = c.wash_lying(&self.chem, &p, s);
            (0..NP).for_each(|q| dead[q] += gone[q]);
            heat += warmth;
        }
        // (The walls left standing stay in the cover with their heat: they leave neither its amounts nor its energy.)
        let mut left = [0.0; NP];
        left[WALL] = walls;
        dead[WALL] -= walls;
        let back = (walls * self.chem.subs[p.sub[WALL]].cp * t).min(heat);
        (heat, c.e) = (heat - back, c.e + back);
        for x in (0..SLOTS).filter(|&x| c.root[x] != NO_ROOT && taken[x]) {
            c.plants[x].iter_mut().for_each(|n| *n -= *n * s);
        }
        if how.opens {
            let patch = if s == 1.0 {
                clear_whole(c, point);
                0
            } else {
                let n = c.patch_count();
                let k = open(c, s, point, None, (&self.cfg.phys, &mm, rho)).unwrap_or(0);
                // (A new patch is the clearing's; one it joined, the larger's.)
                if k >= n || s >= 0.5 * c.patches[k].share {
                    c.patches[k].foot = foot;
                }
                k
            };
            c.patches[patch].stand_dead(&left, tall, 0.0, how.lie);
        }
        self.counts.cover_budget[DIED] -= held(&e, &dead);
        crate::contract::died_at(self, i, (0..NP).map(|q| (p.sub[q], dead[q])), heat);
        Some((0..NP).map(|q| (p.sub[q], dead[q])).filter(|d| d.1 > 0.0).collect())
    }
}
