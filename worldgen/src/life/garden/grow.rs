//! A garden: the cover of one real cell, its month by the cover's own law (`cover::live`) on a year kept (`Year`), with
//! no air and no flow. Its ground is a store of its own: the key liquid, which the year's rain fills and which keeps the
//! share of it the year's bare ground kept each month (`Month::keep`), less what its cover takes, from a start at which
//! the bare year closes (`Year::closed`); and the minerals of its ground, changed at the year's own rate, taken by its
//! cover and given back by the rot of its remains' body matter.

use super::year::{Month, Year};
use pcore::cover::{self, Cover, Parts, Soak, MATTER, NG, NO_ROOT, SLOTS};
use pcore::units::MAX_SUBSTANCES;
use pcore::{Counters, World};

/// A garden in cell `cell`: its cover; the light its cover has caught per m² of its capture area since it began, J/m²
/// (as `World::light`); the key liquid its ground holds, mol; the minerals in its ground, mol (`Chemistry::minerals`; the
/// rest of its ground is the year's), and the body matter of its remains, mol; the months it has run (they key its
/// seeds' draws); and what its cover lost and rounded (`Counters`, not read).
#[derive(Clone)]
pub struct Garden {
    pub cell: usize,
    pub cover: Cover,
    light: f64,
    pub liquid: f64,
    minerals: [f64; MAX_SUBSTANCES],
    remains: f64,
    months: u64,
    pub counts: Counters,
}

/// The garden's months key their seeds' draws from this tick on, far past any world's months (`World::month`).
const TICK: u64 = 1 << 60;

impl Garden {
    /// Bare ground in cell `cell` at the start of its year `months`: its liquid where the bare year closes
    /// (`Year::closed`), its minerals as the first month holds them.
    pub fn bare(w: &World, cell: usize, months: &[Month]) -> Garden {
        let mut minerals = [0.0; MAX_SUBSTANCES];
        w.chem.minerals().iter().for_each(|&(k, _)| minerals[k] = months[0].around.ground[k]);
        let liquid = Year::closed(months);
        Garden { cell, cover: Cover::default(), light: 0.0, liquid, minerals, remains: 0.0, months: 0, counts: Counters::default() }
    }

    /// How the ground of month `m` reads with the liquid `store` mol in it: the month's own ground (`Around::soak`) with
    /// its pores filled as far as the store fills them, what it holds for roots following. Returns the key liquid
    /// that is liquid, mol, and its soak.
    pub fn ground_of(m: &Month, store: f64) -> (f64, Soak) {
        let f = if m.held > 0.0 { store / m.held } else { 0.0 };
        (m.around.liquid * f, m.around.soak.filled_to(m.around.soak.filled * f))
    }

    /// `kg` per m² of cover of genes `genes` and starting kind `root` put here at the year's first month `m`, as seeds
    /// lodge (`cover::place_in`). False where it finds no ground or no room.
    pub fn put(&mut self, w: &World, p: &Parts, (genes, root): ([f32; NG], u32), kg: f64, m: &Month) -> bool {
        let soak = Garden::ground_of(m, self.liquid).1;
        let made = |w: &World, area: f64| (cover::sown(&w.chem, &w.cfg.phys, p, (self.cell, area, m.around.t), genes, root, kg), None);
        match cover::place_in(w, p, &mut self.cover, (self.cell, 0), (genes, &soak), made) {
            Some(s) => {
                if let Some((m, _)) = s.out {
                    self.remains += m[MATTER];
                }
                true
            }
            None => false,
        }
    }

    /// The light the sun gives each m² of the capture area of its cover, per m² of ground reached: what is caught
    /// shared over the leaves (`Stand::catch` over `Stand::canopy`, which is 1 where it holds no leaf), as the air's
    /// step finds it (`World::light`).
    fn per_capture_area(&self, w: &World, p: &Parts) -> f64 {
        let (stand, own) = (self.cover.stand(&w.chem, p), cover::ground(w, self.cell));
        let leaf = stand.canopy(own);
        if leaf > 0.0 {
            stand.catch(own) / leaf
        } else {
            1.0
        }
    }

    /// One month on the year's month `m`: its cover lives on the ground its store gives (`cover::live`), the bare year's
    /// rain comes in and its share stays, the minerals change as the year's do, and the open world's rot frees the
    /// minerals of its remains' body matter (`change::share_over` of the reaction that rots it, at the moisture its cover
    /// feels). Its seeds that land in its cell lie there; those that land off it are gone.
    pub fn month(&mut self, w: &World, p: &Parts, m: &Month) {
        let (chem, area, dt) = (&w.chem, w.mesh.cells().area()[self.cell], w.cfg.calendar().month as f64);
        self.light += m.sun * self.per_capture_area(w, p);
        let (liquid, soak) = Garden::ground_of(m, self.liquid);
        let mut a = m.around.clone();
        (a.liquid, a.soak, a.light, a.tick) = (liquid, soak, self.light, TICK + self.months);
        a.ground[p.liquid] = self.liquid;
        chem.minerals().iter().for_each(|&(k, _)| a.ground[k] = self.minerals[k]);
        let (b, _) = cover::live(w, &mut self.cover, p, &a, (self.cell, dt), &mut self.counts);
        // What its leaves lose through their pores' film (`Cover::film`), which the full world's ground evaporates day
        // by day, at the month's air, from the liquid its roots reach. (The vapour does not come back as rain here: the
        // garden has no air.)
        let film = if a.pores > 0.0 { self.cover.film as f64 * area * dt * a.thirst / a.pores } else { 0.0 };
        let kept = m.kept(self.liquid);
        let vapour = film.min(kept * self.cover.reach as f64);
        self.liquid = (kept - b.ext[p.liquid] - vapour).max(0.0);
        self.cover.e = self.cover.cap(chem, p) * a.t;
        self.months += 1;
        self.remains += b.dead[p.sub[MATTER]];
        self.land(w, p);
        let rotted = self.rot(w, p, &a);
        for (&(k, per), &(_, stays, comes)) in chem.minerals().iter().zip(&m.wash) {
            self.minerals[k] = ((self.minerals[k] - b.ext[k] + rotted * per).max(0.0)) * stays + comes;
        }
    }

    /// Its seeds that landed in its cell lie on its ground (`cover::land`'s own step); the rest left it.
    fn land(&mut self, w: &World, p: &Parts) {
        let (mm, cell) = (p.mm(&w.chem), self.cell);
        for s in std::mem::take(&mut self.cover.seeds).into_iter().filter(|s| s.to as usize == cell) {
            self.cover.lying.lodge(&mm, &s, w.cfg.phys.alike);
            self.cover.e += s.heat;
        }
    }

    /// The remains' body matter that rots in the month, mol, which it takes from the gas of the air the ground touches
    /// (`Around::air`): the remains' matter a solid of its own.
    fn rot(&mut self, w: &World, p: &Parts, a: &cover::Around) -> f64 {
        let (chem, matter) = (&w.chem, p.sub[MATTER]);
        let remains = self.remains;
        let gas = |k: usize| if a.air[k].is_finite() { a.air[k] } else { 0.0 };
        let air: f64 = (0..chem.ns()).map(gas).sum();
        let rots = chem.reactions.iter().find(|r| r.open > 1.0 && r.inputs.iter().any(|q| q.0 as usize == matter));
        let held = |k: usize| if k == matter { remains } else { gas(k) };
        let share = rots.map_or(0.0, |r| {
            pcore::change::share_over(
                r,
                (a.t, a.soak.moist),
                w.cfg.calendar().month as f64,
                held,
                |k| if k == matter { remains } else { air },
            )
        });
        self.remains -= remains * share;
        remains * share
    }

    /// Its slots that hold cover: their starting kind, genes and cover per m² of its ground, kg, heaviest first.
    pub fn stand(&self, w: &World, p: &Parts) -> Vec<(u32, [f32; NG], f64)> {
        let (mm, ground) = (p.mm(&w.chem), cover::ground(w, self.cell));
        let mut out: Vec<(u32, [f32; NG], f64)> = (0..SLOTS)
            .filter(|&x| self.cover.root[x] != NO_ROOT)
            .map(|x| (self.cover.root[x], self.cover.genes[x], self.cover.kg(&mm, x) / ground))
            .collect();
        out.sort_by(|a, b| b.2.total_cmp(&a.2).then(a.0.cmp(&b.0)));
        out
    }

    /// Run `years` of the year `months` (its months in turn).
    pub fn run(&mut self, w: &World, p: &Parts, months: &[Month], years: u32) {
        for k in 0..years as usize * months.len() {
            self.month(w, p, &months[k % months.len()]);
        }
    }
}
