//! An edit that breaks the stems of a share of a cell (`World::break_stems`): the force of a flood's flow on the plants
//! it runs through (`edit::force`) breaks the stems it presses harder than they bear, or turns their roots out of the
//! ground (`stand::bears`). It kills by group: of a slot its tall plants whose stems broke die, the rest of it lives.

use super::budget::{held, DIED};
use super::patches::{hit, open_event, settle, Hit};
use super::{soft_in, Cover, Footprint, Parts, FUEL, GROUPS, MATTER, NP, SLOTS, WALL};
use crate::life::BROKEN;
use crate::{Physics, World};

/// What a cell's breaking reads and keeps: the physics, the mass a mol of each part, the density of the walls, kg/m³,
/// the share of the felled stems that lie whole (`Config::edit_stand`), the way they fall, and what died, mol of each
/// part, with the walls that lie felled.
struct Fall<'a> {
    ph: &'a Physics,
    mm: [f64; NP],
    rho: f64,
    stand: f64,
    way: [f64; 2],
    dead: [f64; NP],
    felled: f64,
}

/// Of each group of slot `x` of cover `c`, the share of its plants whose stems break (`World::break_stems`): `breaks`
/// of a stem's width, height and walls, times `scale`, at most all; none for plants no taller than `surface_m`, which
/// bend under the flow.
fn broken(c: &Cover, fall: &Fall, x: usize, breaks: &dyn Fn(f64, f64, f64) -> f64, scale: f64) -> [f64; GROUPS] {
    let (ph, rho) = (fall.ph, fall.rho);
    let s = c.sizes(ph, &fall.mm, x);
    std::array::from_fn(|g| {
        let h = if g < s.held { s.height(ph, rho, g) } else { 0.0 };
        if h > ph.surface_m {
            (scale * breaks(s.stem(ph, rho, g), h, s.mass[g] * s.walls[g])).min(1.0)
        } else {
            0.0
        }
    })
}

impl Cover {
    /// Of each group of each slot whose plants stand taller than `Physics::surface_m` (those a flow breaks, `broken`),
    /// the width of their main stem and their height, m, and the walls of one, kg; the walls of density `rho` kg/m³.
    pub fn tall_stems(&self, ph: &Physics, mm: &[f64; NP], rho: f64) -> Vec<[f64; 3]> {
        let mut out = Vec::new();
        for x in self.held() {
            let s = self.sizes(ph, mm, x);
            out.extend(
                (0..s.held).map(|g| [s.stem(ph, rho, g), s.height(ph, rho, g), s.mass[g] * s.walls[g]]).filter(|v| v[1] > ph.surface_m),
            );
        }
        out
    }
}

/// The plants of slot `x` of cover `c` whose stems break die (`broken`, `Cover::die_by`): their soft tissue, the fuel
/// in it by their share of the built cover and the walls of their leaves go to `fall.dead`; of their stems the share
/// `fall.stand` lies felled on the slot's patch along `fall.way` (`Patch::stand_dead`), the rest goes to `fall.dead`.
fn snap(c: &mut Cover, fall: &mut Fall, x: usize, shares: &[f64; GROUPS]) {
    let (ph, mm, rho) = (fall.ph, fall.mm, fall.rho);
    let (built, soft, leaf_walls) = (c.built(&mm, x), c.mol[x], c.leaf_walls(ph, &mm, x));
    let ([_, whole], _, tall) = c.die_by(ph, (&mm, rho), x, shares);
    if whole[0] + whole[1] <= 0.0 {
        return;
    }
    let mut dead = soft_in(&mm, &c.mol[x], whole[0]);
    if soft[MATTER] > 0.0 {
        dead[WALL] += leaf_walls * (dead[MATTER] / soft[MATTER]).clamp(0.0, 1.0);
    }
    let dead_built = whole[0] + whole[1] + dead[WALL] * mm[WALL];
    dead[FUEL] = soft[FUEL].max(0.0) * dead_built / built.max(f64::MIN_POSITIVE);
    let stems = (whole[1] / mm[WALL]).min((c.mol[x][WALL] - dead[WALL]).max(0.0));
    let felled = stems * fall.stand;
    dead[WALL] += stems - felled;
    for (q, want) in dead.iter().enumerate() {
        let d = want.min(c.mol[x][q].max(0.0));
        (c.mol[x][q], fall.dead[q]) = (c.mol[x][q] - d, fall.dead[q] + d);
    }
    // (No more fall than the walls left hold: where all of them die, the sums above may round past them.)
    let felled = felled.min(c.mol[x][WALL].max(0.0));
    c.mol[x][WALL] -= felled;
    let mut lying = [0.0; NP];
    lying[WALL] = felled;
    c.patches[c.patch[x] as usize].stand_dead(&lying, tall, 0.0, fall.way);
    fall.felled += felled;
}

impl World {
    /// The stems a flood's force breaks on cell `i` (`edit::force`): of each group of the plants of each slot taller
    /// than `Physics::surface_m`, `breaks(width, height, walls)` is the share of the cell's land where the flow pressed
    /// a stem of that width and height, m, holding those walls, kg, harder than it bears (`stand::bears`); lower plants
    /// bend under the flow. The ground where the stems of any group broke, the largest of those shares, becomes a new
    /// patch of each patch (`patches::open_event`, as an event's: the patch whole where that is all of it, `hit`; spread
    /// over it under `EVENT_LEAST`), which takes that share of the plants of each of its slots and lies on the ground
    /// `foot` (`Footprint`). On it the plants of each group whose stems broke there die above the
    /// ground (`snap`): of their stems the share `Config::edit_stand` lies felled along `way` (a unit vector east and
    /// south, the way the flow ran; `Patch::lie`), as the trees a tsunami broke lie pointing inland or seaward (Tanaka
    /// and others 2007), the rest breaks up as remains with their soft tissue, booked as the cover's deaths (`DIED`) and
    /// counted as `BROKEN`. Returns what lies dead on the cell's ground, mol of each substance (none: nothing broke).
    pub fn break_stems(
        &mut self,
        i: usize,
        breaks: &dyn Fn(f64, f64, f64) -> f64,
        foot: Footprint,
        way: [f64; 2],
    ) -> Option<Vec<(usize, f64)>> {
        let p = Parts::of(&self.chem)?;
        let (Footprint::Near(at) | Footprint::Flood { at, .. }) = foot;
        let point = self.sample_in(i, at.map(f64::from)) as u32;
        let (chem, cfg) = (&self.chem, &self.cfg);
        let mut fall = Fall {
            ph: &cfg.phys,
            mm: p.mm(chem),
            rho: chem.subs[p.sub[WALL]].density[0],
            stand: cfg.edit_stand,
            way,
            dead: [0.0; NP],
            felled: 0.0,
        };
        let c = &mut self.life.cells[i].cover;
        let s = c.held().flat_map(|x| broken(c, &fall, x, breaks, 1.0)).fold(0.0, f64::max);
        if s <= 0.0 {
            return None;
        }
        let t = c.temp(chem, &p);
        let mm = fall.mm;
        let (at, mut joined) = ((fall.ph, &mm, fall.rho), false);
        for k in 0..c.patch_count() {
            let n = c.patch_count();
            let opened = if hit(s) == Some(Hit::Part) {
                open_event(c, at, (k, s * c.patches[k].share, point), |_| [[s; GROUPS]; SLOTS])
            } else {
                None
            };
            // (On a new patch the share 1 / s of what broke over the patch breaks; on the patch whole, or spread, that.)
            let (slots, scale) = match opened {
                Some((into, slots)) => {
                    if into >= n {
                        c.patches[into].foot = Some(foot);
                    }
                    joined |= into < n;
                    (slots, 1.0 / s)
                }
                None => (c.held_in(k).collect(), 1.0),
            };
            for x in slots {
                let shares = broken(c, &fall, x, breaks, scale);
                snap(c, &mut fall, x, &shares);
            }
        }
        if joined {
            settle(c, (fall.ph, &mm), cfg.variety);
        }
        let heat = (chem.heat_cap(&p.sub, &fall.dead) * t).min(c.e);
        c.e -= heat;
        let e = p.content(chem);
        let kg = (0..NP).map(|q| fall.dead[q] * fall.mm[q]).sum::<f64>() + fall.felled * fall.mm[WALL];
        let dead = fall.dead;
        self.counts.cover_budget[DIED] -= held(&e, &dead);
        self.counts.cover_lost[BROKEN as usize] += kg;
        crate::contract::died_at(self, i, (0..NP).map(|q| (p.sub[q], dead[q])), heat);
        Some((0..NP).map(|q| (p.sub[q], dead[q])).filter(|d| d.1 > 0.0).collect())
    }
}
