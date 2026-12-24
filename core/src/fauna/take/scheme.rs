//! The scheme of the take (laws.md 3b): what a cell's eaters take of its layers over a month, by Holling's disk law in
//! steps, each layer shared by the rates of the eaters and never overdrawn.

use super::diet::{Menu, Rate, Rooms};

/// The steps of the month the take is found in: each short enough for the slots to switch to the next layer within days
/// of one running out (a rule of the model).
pub const SUBSTEPS: usize = 6;

/// A slot as a taker of the scheme (`scheme`): its members, the ground it searches a s per member, m²/s, and the ground
/// it searches for prey, m²/s (`Body::hunt`), how far it sees prey in the open, m (`Body::sight`), its working time, s a day, its chewing power, W, the walls its gut splits a
/// s per member, mol (`Body::gut`), the most energy a member digests a day, J (`satiety::most`), and the share of each
/// layer's reachable stock it reaches, and the time a kg of each layer costs it to chase and subdue besides breaking it, s (`kill_time`; none for cover).
pub struct Eater {
    pub n: f64,
    pub search: f64,
    pub hunt: f64,
    pub sight: f64,
    pub busy: f64,
    pub chew: f64,
    pub gut: f64,
    pub most: f64,
    pub reach: Vec<f64>,
    pub kill: Vec<f64>,
}

/// The layers of a cell as the scheme takes them: the stock within reach, kg, the energy to break a kg, J, the energy a kg
/// holds to digest besides its walls (fuel and body matter), J, the walls in a kg, mol, and the energy a mol of walls
/// split frees, J, and of each layer that is prey the eater its members are (searched at `Eater::hunt`, within
/// `Eater::sight` as far as the cover's capture area per m³ about it, `screen`, hides it: `visible`, and only while its
/// members are out: `Rate::out`). The fuel and body matter of a layer with walls count by the share of its cells that
/// chewing breaks, `chewed`, and the walls its gut splits as far as `opened` of them (`gut::freed`).
pub struct Forage<'a> {
    pub prey: &'a [Option<usize>],
    pub screen: &'a [f64],
    pub stock: &'a [f64],
    pub breaking: &'a [f64],
    pub energy: &'a [f64],
    pub walls: &'a [f64],
    pub per_wall: f64,
    pub chewed: f64,
    pub opened: f64,
}

/// What `scheme` finds: the kg each eater takes of each layer, and each eater's searching time and its time out eating, s a day
/// per member.
pub type Solved = (Vec<Vec<f64>>, Vec<f64>, Vec<f64>);

/// What `eaters` take over `days` days of the `layers` on a cell of `area` m²: kg of each layer per eater, and each
/// eater's searching time and its time out eating, searching and handling (`Rate::out` of its working time), s a day per
/// member, in the mean over the steps; no law reads the time out eating (it is for the tape, `fauna::TakerDay`). Per
/// member and day of layer l of its diet (`Menu`; D its stock per m², w the share it reaches, h = breaking / chewing
/// power its handling time a kg): I_l = T a w_l D_l /
/// (1 + a Σ_k w_k D_k h_k) (Holling's disk law: a thin layer is slow to find, a thick one slow to chew); a layer out
/// of the diet is met and chewed by no one, so as the layers that pay run low the diet widens within the month. A gut
/// splits walls at most as fast as its capacity: the walls of a layer count for an eater by the share
/// d = min(1, capacity / the walls a s its members would take of a diet that counts them in full), so a layer rich in
/// walls does not rank high for a gut that cannot split them. An eater that would digest more than it can use (its
/// `most` a member) eats and searches only the share of its day that digests its most, so a layer is taken only as far as
/// it is eaten, and what an eater leaves is for the others. Over a step of Δ days each layer falls by S (1 − e^(−k Δ)),
/// k = Σ n I_l / S (so it is never overdrawn), shared by the parts of k, the last eater taking what the others leave.
/// The denominators are those of the stocks at the step's middle, found by a half step at the start's rates (the
/// midpoint rule), so a layer that runs low within a step speeds its takers' handling of the rest as it does in time.
/// Prey are found only while they are out: a hunter meets the members of a prey layer at its search rate over the share
/// of its working time the members are out feeding (`Rate::out` of the eater they are, at the step before; all of it at
/// the first), a resting member in its shelter being hard to find as the risk of a prey grows with its activity (Lima
/// and Dill 1990; Werner and Anholt 1993), the hunters and the prey working in the same part of the day.
pub fn scheme(eaters: &[Eater], layers: &Forage, area: f64, days: f64) -> Solved {
    let (nl, step) = (layers.stock.len(), days / SUBSTEPS as f64);
    let mut table = Table::new(eaters, layers, area);
    let mut s = layers.stock.to_vec();
    let (mut taken, mut searching, mut eating) = (vec![vec![0.0; nl]; eaters.len()], vec![0.0; eaters.len()], vec![0.0; eaters.len()]);
    let (mut start, mut r, mut middle) = (Vec::new(), Vec::new(), vec![0.0; nl]);
    let mut out = vec![1.0; eaters.len()];
    if layers.prey.iter().any(Option::is_some) {
        table.rates(&s, &out, &mut r);
        out = r.iter().map(|r| r.out).collect();
    }
    for _ in 0..SUBSTEPS {
        table.rates(&s, &out, &mut start);
        for l in 0..nl {
            middle[l] = s[l] * (1.0 - fall(&start, l) * step / 2.0).max(0.0);
        }
        table.rates(&middle, &out, &mut r);
        out.iter_mut().zip(&r).for_each(|(o, x)| *o = x.out);
        r.iter().enumerate().for_each(|(e, x)| searching[e] += x.searching / SUBSTEPS as f64);
        r.iter().zip(eaters).enumerate().for_each(|(e, (x, eater))| eating[e] += x.out * eater.busy / SUBSTEPS as f64);
        share_step(&r, step, &mut s, &mut taken);
    }
    (taken, searching, eating)
}

/// The eaters of the month and what each keeps for it (`Menu`), on their ground.
struct Table<'a> {
    eaters: &'a [Eater],
    layers: &'a Forage<'a>,
    area: f64,
    menus: Vec<Menu>,
    rooms: Rooms,
}

impl<'a> Table<'a> {
    fn new(eaters: &'a [Eater], layers: &'a Forage<'a>, area: f64) -> Table<'a> {
        let menus = eaters.iter().map(|x| Menu::new(x, layers)).collect();
        Table { eaters, layers, area, menus, rooms: Rooms::default() }
    }

    /// What each eater does at stocks `at`, the prey out as `out` says, into `into`: first with its walls counted in full,
    /// and where its members would then take more walls than its gut splits, again with that share of them.
    fn rates(&mut self, at: &[f64], out: &[f64], into: &mut Vec<Rate>) {
        into.resize_with(self.eaters.len(), Rate::default);
        let ground = (self.layers, self.area);
        for ((x, menu), r) in self.eaters.iter().zip(&mut self.menus).zip(into.iter_mut()) {
            menu.rate(x, ground, (at, 1.0, out), (&mut self.rooms, r));
            if r.walls > x.gut {
                menu.rate(x, ground, (at, x.gut / r.walls, out), (&mut self.rooms, r));
            }
        }
    }
}

/// The fall a day of layer `l`'s stock by all the eaters' rates `r`.
fn fall(r: &[Rate], l: usize) -> f64 {
    r.iter().map(|e| e.fall[l]).sum::<f64>()
}

/// A step of `step` days at the rates `r`: each layer of stock `s` falls, and its eaters take what it loses by their parts
/// of its fall, into `taken`.
fn share_step(r: &[Rate], step: f64, s: &mut [f64], taken: &mut [Vec<f64>]) {
    for l in 0..s.len() {
        let all = fall(r, l);
        if all <= 0.0 || s[l] <= 0.0 {
            continue;
        }
        let got = s[l] * crate::math::one_minus_exp(all * step);
        let mut left = got;
        let last = (0..r.len()).rev().find(|&e| r[e].fall[l] > 0.0).unwrap_or(0);
        for (e, x) in r.iter().enumerate().filter(|(e, x)| x.fall[l] > 0.0 && *e != last) {
            let part = got * x.fall[l] / all;
            (taken[e][l], left) = (taken[e][l] + part, left - part);
        }
        taken[last][l] += left.max(0.0);
        s[l] -= got;
    }
}
