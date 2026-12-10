//! The scheme of the take (laws.md 3b): what a cell's eaters take of its layers over a month, by Holling's disk law in
//! steps, each layer shared by the rates of the eaters and never overdrawn.

use super::visible;
use crate::fauna::gut::digested_per_kg;
use crate::units::DAY;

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

/// What an eater's members do at some stocks of the scheme: the fall a day of each layer's stock (k), its searching
/// time, s a day per member, the walls its members take a s, mol a member (all at the share of the day it eats, `scheme`),
/// and the share of its working time its members are out (`out`: that share of the day it eats).
#[derive(Clone, Default)]
struct Rate {
    fall: Vec<f64>,
    searching: f64,
    walls: f64,
    out: f64,
}

/// The rooms `rate` works in, one set for the whole scheme: what each layer meets, costs and holds for one eater, the
/// diet and the order that ranks it, and the take of each layer a member makes.
#[derive(Default)]
struct Rooms {
    meet: Vec<f64>,
    handle: Vec<f64>,
    energy: Vec<f64>,
    each: Vec<f64>,
    on: Vec<bool>,
    order: Vec<usize>,
}

/// The layers an eater takes: the prey model's zero-one rule (MacArthur and Pianka 1966; Charnov 1976; Stephens and
/// Krebs 1986). A layer is met `meet` kg a s of search and takes `handle` s a kg to break and holds `energy` J a kg that
/// its member digests (gross: the heat of digesting it, `Physics::feeding_heat`, is the same share of every layer's, so it
/// changes no ranking). Layers are ranked by their profit, energy over handling time, and taken from the best down
/// while a layer's profit is more than the rate of the layers taken before it, Σ meet energy / (1 + Σ meet handle) J a s
/// (Holling's disk law): a layer that pays less than that costs more of the time than it brings. A layer that holds
/// nothing to digest is not taken; one that is not met adds nothing to the rate, and is taken as it is found. The
/// `energy` of a layer is for the eater that ranks it: its walls count as far as its gut splits them (`scheme`).
fn diet(rooms: &mut Rooms) {
    let Rooms { meet, handle, energy, on, order, .. } = rooms;
    let profit = |l: usize| energy[l] / handle[l].max(1e-300);
    order.clear();
    order.extend((0..meet.len()).filter(|&l| energy[l] > 0.0));
    order.sort_by(|&a, &b| profit(b).total_cmp(&profit(a)));
    let (mut gain, mut time) = (0.0, 1.0);
    on.clear();
    on.resize(meet.len(), false);
    for &l in order.iter() {
        if profit(l) <= gain / time {
            break;
        }
        (on[l], gain, time) = (true, gain + meet[l] * energy[l], time + meet[l] * handle[l]);
    }
}

/// What `scheme` finds: the kg each eater takes of each layer, and each eater's searching time and its time out eating, s a day
/// per member.
pub type Solved = (Vec<Vec<f64>>, Vec<f64>, Vec<f64>);

/// What `eaters` take over `days` days of the `layers` on a cell of `area` m²: kg of each layer per eater, and each
/// eater's searching time and its time out eating, searching and handling (`Rate::out` of its working time), s a day per
/// member, in the mean over the steps; no law reads the time out eating (it is for the tape, `fauna::TakerDay`). Per
/// member and day of layer l of its diet (`diet`; D its stock per m², w the share it reaches, h = breaking / chewing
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
    let (nl, step, stock) = (layers.stock.len(), days / SUBSTEPS as f64, layers.stock);
    let mut s = stock.to_vec();
    let (mut taken, mut searching, mut eating) = (vec![vec![0.0; nl]; eaters.len()], vec![0.0; eaters.len()], vec![0.0; eaters.len()]);
    let mut rooms = Rooms::default();
    // What the members of eater `x` do at stocks `at`, its walls counting by the share `d`. An eater with no working
    // time (the body of an empty group) takes and searches nothing, and all its members are out.
    let mut rate = |x: &Eater, at: &[f64], d: f64, out: &[f64], into: &mut Rate| {
        into.fall.clear();
        if x.busy <= 0.0 {
            into.fall.resize(nl, 0.0);
            (into.searching, into.walls, into.out) = (0.0, 0.0, 1.0);
            return;
        }
        let found = |l: usize| layers.prey[l].map_or(x.search, |e| x.hunt * visible(layers.screen[l], x.sight) * out[e]);
        rooms.meet.clear();
        rooms.meet.extend((0..nl).map(|l| found(l) * x.reach[l] * at[l] / area));
        rooms.handle.clear();
        rooms.handle.extend((0..nl).map(|l| layers.breaking[l] / x.chew.max(1e-300) + x.kill[l]));
        rooms.energy.clear();
        rooms.energy.extend(
            (0..nl).map(|l| digested_per_kg((layers.energy[l], layers.walls[l]), layers.per_wall, (layers.chewed, layers.opened), d)),
        );
        diet(&mut rooms);
        let Rooms { meet, handle, energy, each, on, .. } = &mut rooms;
        let slow = 1.0 + (0..nl).filter(|&l| on[l]).map(|l| meet[l] * handle[l]).sum::<f64>();
        each.clear();
        each.extend((0..nl).map(|l| if on[l] { x.busy * found(l) * x.reach[l] / area / slow } else { 0.0 }));
        let digested: f64 = (0..nl).map(|l| each[l] * at[l] * energy[l]).sum();
        let full = if digested > x.most { x.most / digested } else { 1.0 };
        into.walls = full * (0..nl).map(|l| each[l] * at[l] * layers.walls[l]).sum::<f64>() / DAY;
        into.fall.extend(each.iter().map(|k| x.n * k * full));
        (into.searching, into.out) = (full * x.busy / slow, full);
    };
    let mut rates = |at: &[f64], out: &[f64], into: &mut Vec<Rate>| {
        into.resize_with(eaters.len(), Rate::default);
        for (x, r) in eaters.iter().zip(into.iter_mut()) {
            rate(x, at, 1.0, out, r);
            if r.walls > x.gut {
                rate(x, at, x.gut / r.walls, out, r);
            }
        }
    };
    let (mut start, mut r) = (Vec::new(), Vec::new());
    let mut out = vec![1.0; eaters.len()];
    if layers.prey.iter().any(Option::is_some) {
        rates(&s, &out, &mut r);
        out = r.iter().map(|r| r.out).collect();
    }
    let fall = |r: &[Rate], l: usize| r.iter().map(|e| e.fall[l]).sum::<f64>();
    let mut middle = vec![0.0; nl];
    for _ in 0..SUBSTEPS {
        rates(&s, &out, &mut start);
        for l in 0..nl {
            middle[l] = s[l] * (1.0 - fall(&start, l) * step / 2.0).max(0.0);
        }
        rates(&middle, &out, &mut r);
        out.iter_mut().zip(&r).for_each(|(o, x)| *o = x.out);
        r.iter().enumerate().for_each(|(e, x)| searching[e] += x.searching / SUBSTEPS as f64);
        r.iter().zip(eaters).enumerate().for_each(|(e, (x, eater))| eating[e] += x.out * eater.busy / SUBSTEPS as f64);
        for l in 0..nl {
            let all = fall(&r, l);
            if all <= 0.0 || s[l] <= 0.0 {
                continue;
            }
            let got = s[l] * crate::math::one_minus_exp(all * step);
            let mut left = got;
            let last = (0..eaters.len()).rev().find(|&e| r[e].fall[l] > 0.0).unwrap_or(0);
            for (e, x) in r.iter().enumerate().filter(|(e, x)| x.fall[l] > 0.0 && *e != last) {
                let part = got * x.fall[l] / all;
                (taken[e][l], left) = (taken[e][l] + part, left - part);
            }
            taken[last][l] += left.max(0.0);
            s[l] -= got;
        }
    }
    (taken, searching, eating)
}
