//! An edit that breaks the stems of a share of a cell (`World::break_stems`): the force of a flood's flow on the plants
//! it runs through (`edit::force`) breaks the stems it presses harder than they bear, or turns their roots out of the
//! ground (`stand::bears`). It kills by group: of a slot its tall plants whose stems broke die, the rest of it lives.

use super::budget::{held, DIED};
use super::patches::{hit, open_event, settle, Hit};
use super::{soft_in, Cover, Footprint, Parts, FUEL, GROUPS, MATTER, NP, SLOTS, WALL};
use crate::life::BROKEN;
use crate::{Physics, World};

/// What a cell's breaking reads and keeps: the physics, the mass a mol of each part, the density of the walls, kg/m³,
/// the share of the broken stems that lie whole (`Config::edit_stand`), what died, mol of each part, and the walls of
/// the stems that lie whole.
struct Fall<'a> {
    ph: &'a Physics,
    mm: [f64; NP],
    rho: f64,
    stand: f64,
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

/// A group of tall plants: the width of one's main stem and its height, m, the walls of one, kg, and how many there
/// are.
#[derive(Clone, Copy, Debug)]
pub struct Tall {
    pub width: f64,
    pub height: f64,
    pub walls: f64,
    pub count: f64,
}

impl Cover {
    /// Each group of each slot whose plants stand taller than `Physics::surface_m` (those a flow breaks, `broken`), the
    /// walls of density `rho` kg/m³.
    pub fn tall_stems(&self, ph: &Physics, mm: &[f64; NP], rho: f64) -> Vec<Tall> {
        let mut out = Vec::new();
        for x in self.held() {
            let s = self.sizes(ph, mm, x);
            out.extend(
                (0..s.held)
                    .map(|g| Tall {
                        width: s.stem(ph, rho, g),
                        height: s.height(ph, rho, g),
                        walls: s.mass[g] * s.walls[g],
                        count: s.count[g],
                    })
                    .filter(|t| t.height > ph.surface_m),
            );
        }
        out
    }
}

/// The plants of slot `x` of cover `c` whose stems break die (`broken`, `Cover::die_by`): their soft tissue, the fuel
/// in it by their share of the built cover and the walls of their leaves go to `fall.dead`; of their stems the share
/// `fall.stand` lies whole (`fall.felled`), the rest goes to `fall.dead`.
fn snap(c: &mut Cover, fall: &mut Fall, x: usize, shares: &[f64; GROUPS]) {
    let (ph, mm, rho) = (fall.ph, fall.mm, fall.rho);
    let (built, soft, leaf_walls) = (c.built(&mm, x), c.mol[x], c.leaf_walls(ph, &mm, x));
    let ([_, whole], _, _) = c.die_by(ph, (&mm, rho), x, shares);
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
    /// ground (`snap`): their stems and soft tissue lie as remains on the cell's ground, booked as the cover's deaths
    /// (`DIED`) and counted as `BROKEN`, the share `Config::edit_stand` of the stems whole (the logs, `edit::logs`).
    /// Returns what lies dead on the cell's ground besides those, mol of each substance, and the walls of the whole
    /// stems, mol of the walls (none: nothing broke).
    pub fn break_stems(&mut self, i: usize, breaks: &dyn Fn(f64, f64, f64) -> f64, foot: Footprint) -> Option<(Vec<(usize, f64)>, f64)> {
        let p = Parts::of(&self.chem)?;
        let (Footprint::Near(at) | Footprint::Flood { at, .. }) = foot;
        let point = self.sample_in(i, at.map(f64::from)) as u32;
        let (chem, cfg) = (&self.chem, &self.cfg);
        let mut fall = Fall {
            ph: &cfg.phys,
            mm: p.mm(chem),
            rho: chem.subs[p.sub[WALL]].density[0],
            stand: cfg.edit_stand,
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
        let mut broke = fall.dead;
        broke[WALL] += fall.felled;
        let heat = (chem.heat_cap(&p.sub, &broke) * t).min(c.e);
        c.e -= heat;
        let e = p.content(chem);
        let (dead, felled) = (fall.dead, fall.felled);
        let mut all = dead;
        all[WALL] += felled;
        let kg = (0..NP).map(|q| all[q] * fall.mm[q]).sum::<f64>();
        self.counts.cover_budget[DIED] -= held(&e, &all);
        self.counts.cover_lost[BROKEN as usize] += kg;
        crate::contract::died_at(self, i, (0..NP).map(|q| (p.sub[q], all[q])), heat);
        Some(((0..NP).map(|q| (p.sub[q], dead[q])).filter(|d| d.1 > 0.0).collect(), felled))
    }
}
