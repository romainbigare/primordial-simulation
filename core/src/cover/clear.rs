//! Edits that kill the plants of a share of a cell (`World::clear`, `World::drown`): a new patch whose plants died above
//! the ground, as a clearing or a flood makes it.

use super::budget::{held, DIED};
use super::patches::{clear_whole, open};
use super::{Cover, Parts, NO_ROOT, NP, SLOTS, WALL};
use crate::World;

impl Cover {
    /// The walls of the plants taller than `surface_m` the share `s` of its ground kills, the share `stand` of them
    /// left standing dead: their amount, mol, and the mean height they stood to, m (by amount; 0 for none).
    fn walls_left_standing(&self, w: &World, p: &Parts, (s, stand): (f64, f64)) -> (f64, f64) {
        let (mm, rho) = (p.mm(&w.chem), w.chem.subs[p.sub[WALL]].density[0]);
        let (mut mol, mut tall) = (0.0, 0.0);
        for x in (0..SLOTS).filter(|&x| self.root[x] != NO_ROOT) {
            let h = self.height(&w.cfg.phys, &mm, rho, x);
            if h > w.cfg.phys.surface_m {
                let m = self.mol[x][WALL] * s * stand;
                (mol, tall) = (mol + m, tall + m * h);
            }
        }
        (mol, if mol > 0.0 { tall / mol } else { 0.0 })
    }
}

impl World {
    /// An edit: the share `s` (above 0, at most 1) of cell `i` becomes a new patch of its cover (`open`; the whole cell:
    /// its patches one, `clear_whole`), made at its sample `at` (`World::sample_in`; none: its centre,
    /// `World::centre_sample`), whose plants all die above
    /// the ground, a clearing: of every slot the share `s` of its amounts goes to the cell's ground as remains with its
    /// heat, its plants with it (`Cover::cut`), booked as the cover's deaths (`DIED`). Its seeds lying, its cured leaves
    /// and its dead walls stay. False (nothing done) for a share outside that or a chemistry with no cover.
    pub fn clear(&mut self, i: usize, s: f64, at: Option<usize>) -> bool {
        self.kill(i, s, at, 0.0).is_some()
    }

    /// A clearing as a flood makes it (`clear`), but of the walls of the plants taller than `Physics::surface_m` the
    /// share `Config::edit_stand` stays standing dead on the new patch (`Patch::snag`, as a flame's dead walls do), its
    /// trees dead on their feet; the rest lie as remains. The standing walls stay in the cover, so only the amounts that
    /// lie are booked as dying. The seeds lying on that ground are washed away with the mud. Returns what lies dead on
    /// the cell's ground, mol of each substance (none: nothing done), which the flood may carry on.
    pub fn drown(&mut self, i: usize, s: f64, at: Option<usize>) -> Option<Vec<(usize, f64)>> {
        self.kill(i, s, at, self.cfg.edit_stand)
    }

    /// The clearing of `clear` of the share `s` of cell `i`, the share `stand` of the walls of its tall plants left
    /// standing. Returns what it laid dead on the cell's ground, mol of each substance (none: nothing done).
    fn kill(&mut self, i: usize, s: f64, at: Option<usize>, stand: f64) -> Option<Vec<(usize, f64)>> {
        let p = Parts::of(&self.chem)?;
        if !(s > 0.0 && s <= 1.0) {
            return None;
        }
        let point = at.unwrap_or_else(|| self.centre_sample(i)) as u32;
        let (mm, rho, e) = (p.mm(&self.chem), self.chem.subs[p.sub[WALL]].density[0], p.content(&self.chem));
        let (walls, tall) = self.life.cells[i].cover.walls_left_standing(self, &p, (s, stand));
        let c = &mut self.life.cells[i].cover;
        let t = c.temp(&self.chem, &p);
        let (mut dead, mut heat) = c.cut(&self.chem, &p, s);
        // A flood washes the seeds lying on the ground it covers away with its mud; a clearing leaves them.
        if stand > 0.0 {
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
        for x in (0..SLOTS).filter(|&x| c.root[x] != NO_ROOT) {
            c.plants[x].iter_mut().for_each(|n| *n -= *n * s);
        }
        let patch = if s == 1.0 {
            clear_whole(c, point);
            0
        } else {
            open(c, s, point, None, (&self.cfg.phys, &mm, rho)).unwrap_or(0)
        };
        c.patches[patch].stand_dead(&left, tall, 0.0);
        self.counts.cover_budget[DIED] -= held(&e, &dead);
        crate::contract::died_at(self, i, (0..NP).map(|q| (p.sub[q], dead[q])), heat);
        Some((0..NP).map(|q| (p.sub[q], dead[q])).filter(|d| d.1 > 0.0).collect())
    }
}
