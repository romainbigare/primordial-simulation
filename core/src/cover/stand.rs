//! The plants of a slot of cover (laws.md 3): the model holds a slot's mass and its plants by size group (`groups`), so
//! each group's plant's mass is known, and from it the plant's height by the buckling limit (McMahon 1973), how many
//! plants a stand of its mean mass holds at most (the self-thinning law, Yoda and others 1963), how deep its roots reach
//! (Schenk and Jackson 2002), and the share of its cell whose loose ground holds them. One place for these laws: the light's layers
//! (`grow`), the seeds (`seed`) and the page's drawing (`view::stands`) read them.

use super::budget::{self, DIED};
use super::grow::Books;
use super::{Cover, Parts, GROUPS, NO_ROOT, NP, SLOTS};
use crate::life::kin;
use crate::space::terrain::SAMPLE_DEPTH;
use crate::Physics;
use std::f64::consts::FRAC_PI_4;

/// A cell's loose ground is kept as the share of its area in each of `BINS` bins of depth, spaced evenly in the log of
/// the depth from `LEAST_M` to `MOST_M` m (all under the first in the first, all over the last in the last): the
/// resolution at which a kind's rooted share is known (the page draws with that share, `view::stands`).
pub const BINS: usize = 24;
pub const LEAST_M: f64 = 0.005;
pub const MOST_M: f64 = 20.0;

/// The loose depth bin `b` stands for, m: its middle on the log scale.
fn bin_m(b: usize) -> f64 {
    LEAST_M * (MOST_M / LEAST_M).powf((b as f64 + 0.5) / BINS as f64)
}

/// The width of a bin in the log of the depth.
fn bin_width() -> f64 {
    (MOST_M / LEAST_M).ln() / BINS as f64
}

/// The width of the stem of a plant of `mass` kg of built cover, the share `walls` of it walls of density `rho` kg/m³,
/// m: the cylinder of `stem_form` and `stem_solid` that holds its walls, as tall as the buckling limit lets it stand
/// (walls = form × solid × rho × π/4 × D² × `tall` × D^(2/3), so D^(8/3) is `width_eight_thirds`).
pub fn stem(ph: &Physics, mass: f64, walls: f64, rho: f64) -> f64 {
    width_eight_thirds(ph, mass * walls, rho).powf(3.0 / 8.0)
}

/// The height of that plant, m: `tall` × its stem's width^(2/3), the elastic buckling limit (McMahon 1973), which is
/// `tall` × (D^(8/3))^(1/4).
pub fn height(ph: &Physics, mass: f64, walls: f64, rho: f64) -> f64 {
    ph.tall * width_eight_thirds(ph, mass * walls, rho).sqrt().sqrt()
}

/// The moment about its foot a stem `width` m wide of `walls` kg of walls bears before it breaks or its roots turn out
/// of the ground, N m: the lesser of the moment that breaks it, the stress `rupture` Pa its walls' solid breaks at over
/// the share `stem_solid` of its section, times the section's modulus π D³ / 32 (Gardiner, Peltola and Kellomäki
/// 2000; trees a tsunami broke bore a moment that goes with their width cubed, Tanaka and others 2007), and the moment
/// its roots hold, `uproot` a kg of its walls (Gardiner and others 2000; Nicoll and others 2006).
pub fn bears(ph: &Physics, rupture: f64, width: f64, walls: f64) -> f64 {
    (rupture * ph.stem_solid * std::f64::consts::PI * width.powi(3) / 32.0).min(ph.uproot * walls)
}

/// D^(8/3) of the stem that holds `kg` of walls of density `rho` kg/m³ as tall as the buckling limit lets it stand
/// (`stem`), m^(8/3).
fn width_eight_thirds(ph: &Physics, kg: f64, rho: f64) -> f64 {
    (kg / (ph.stem_form * ph.stem_solid * rho * FRAC_PI_4 * ph.tall)).max(0.0)
}

/// The share of the walls its `WALLS` gene sets that a plant of `mass` kg of built cover builds: mass / (mass +
/// `wall_kg`). A seedling is mostly leaf and the share of stem grows with a plant's size (Poorter and others 2012), so a
/// small plant of a kind of many walls catches light as a leafy one does, and its walls come as it grows tall.
pub(super) fn walled(ph: &Physics, mass: f64) -> f64 {
    mass / (mass + ph.wall_kg)
}

/// The walls of a slot of `leaf` m² of capture area whose plants stand `height` m tall that conduct liquid to its leaves,
/// kg, at most its walls `walls` kg of density `rho`: by the pipe model their cross-section goes with the leaf area they
/// feed, `huber` m² a m² (Shinozaki and others 1964; Tyree and Ewers 1991), as tall as the plant, in stems of
/// `stem_form` and `stem_solid`. They are alive and breathe (`c_sapwood`); the core inside them is dead.
pub(super) fn sapwood(ph: &Physics, (leaf, height): (f64, f64), walls: f64, rho: f64) -> f64 {
    (ph.huber * leaf * height * ph.stem_form * ph.stem_solid * rho).min(walls)
}

/// The most plants a m² a stand of `kg` per m² holds: (`thin_kg` / kg)², the self-thinning law, mean plant mass =
/// `thin_kg` × (plants per m²)^(-3/2) (Yoda and others 1963; White 1981).
pub(super) fn most_plants(ph: &Physics, kg: f64) -> f64 {
    (ph.thin_kg / kg.max(1e-300)).powi(2)
}

/// The ground a plant of `mass` kg of built cover holds where its stand is as dense as the self-thinning law allows, m²:
/// (mass / `thin_kg`)^(2/3) (`most_plants`: n plants a m² of mean mass m fill the ground at n (m / thin_kg)^(2/3) = 1).
pub fn plant_ground(ph: &Physics, mass: f64) -> f64 {
    (mass / ph.thin_kg).powf(2.0 / 3.0)
}

/// Ground and crowns before thinning: the slot, its available ground, its crown, and the occupied ground of each
/// group, m². The largest group is last.
#[derive(Clone, Copy, Default)]
struct Crowding {
    slot: usize,
    room: f64,
    crown: (f64, f64),
    group: [f64; GROUPS],
    held: usize,
}

impl Crowding {
    /// Occupied ground, m², of the smaller plants and of the largest plants.
    fn occupied(&self) -> (f64, f64) {
        let (large, small) = self.group[..self.held].split_last().expect("held groups");
        (small.iter().sum(), *large)
    }
}

/// The rooted slots of cover `c` on the cell's ground of `area` m² thin with the crowns that share their layer and
/// ground. Each group occupies the ground its plants hold at their own mass (`plant_ground`). Large plants compete
/// with other large plants first. The smaller plants share the ground left in the layer and die smallest first
/// (Yoda and others 1963; Weiner 1990; Purves and others 2008). Within each group the smallest plants die first
/// (`survivors`). The remains take their matter and heat through the monthly books.
pub(super) fn thin(
    c: &mut Cover,
    (p, mm, e): (&Parts, &[f64; NP], &[f64; NP]),
    (ph, rho, n): (&Physics, f64, usize),
    area: f64,
    b: &mut Books,
) {
    let (mut stands, mut k) = ([Crowding::default(); SLOTS], 0);
    for x in (0..n).filter(|&x| c.root[x] != NO_ROOT && c.built(mm, x) > 0.0) {
        let (groups, held) = c.groups(mm, x);
        if held == 0 {
            continue;
        }
        let mut stand = Crowding { slot: x, room: area * c.patch_share(x) * c.stands[x] as f64, held, ..Default::default() };
        for (room, g) in stand.group.iter_mut().zip(&groups[..held]) {
            *room = g.n * plant_ground(ph, g.plant());
        }
        (stands[k], k) = (stand, k + 1);
    }
    let stands = &mut stands[..k];
    if k > 1 {
        for s in stands.iter_mut() {
            s.crown = c.crown(ph, mm, area, s.slot, c.height(ph, mm, rho, s.slot));
        }
    }
    let patch = c.patch;
    for s in stands.iter() {
        let (mut small, mut large) = (0.0, 0.0);
        for r in stands.iter().filter(|r| patch[r.slot] == patch[s.slot]) {
            // The grounds are nested, so only the part of the other stand over this stand counts.
            let overlap = if r.slot == s.slot { 1.0 } else { shared(s.crown, r.crown) * s.room.min(r.room) / r.room.max(1e-300) };
            let (small_area, large_area) = r.occupied();
            (small, large) = (small + overlap * small_area, large + overlap * large_area);
        }
        if small + large <= s.room {
            continue;
        }
        let small_room = ((s.room - large).max(0.0) / small.max(1e-300)).min(1.0);
        let large_room = (s.room / large.max(1e-300)).min(1.0);
        let dead = lose(c, ph, mm, s, (small_room, large_room));
        for (q, d) in dead.into_iter().enumerate() {
            b.dead[p.sub[q]] += d;
        }
        b.budget[DIED] -= budget::held(e, &dead);
    }
}

/// The shares of a group's plants and mass that fit on fraction `room` of its occupied ground. Within a
/// group only the mean mass is known. Approximate the unresolved masses by the exponential distribution
/// (maximum entropy at fixed positive mean, Jaynes 1957). In units of that mean, plants above mass z
/// number exp(−z) of the group and hold (1 + z) exp(−z) of its mass. Their occupied area at the new mean
/// (`plant_ground`) is exp(−z) (1 + z)^(2/3) of the group's. Solve in logs, which stay finite at small areas.
fn survivors(room: f64) -> (f64, f64) {
    if room <= 0.0 || room >= 1.0 {
        return (room, room);
    }
    // z − (2/3) ln(1 + z) rises with slope at least 1/3. Newton steps from the upper bound 3 log(1/room)
    // approach the unique root from above.
    let target = -room.ln();
    let mut z = 3.0 * target;
    for _ in 0..ROOT_STEPS {
        let change = (z - (2.0 / 3.0) * z.ln_1p() - target) / (1.0 - (2.0 / 3.0) / (1.0 + z));
        z -= change;
        if change.abs() <= f64::EPSILON * z {
            break;
        }
    }
    ((-z).exp(), (z.ln_1p() - z).exp())
}

/// Upper bound for the quadratic solve in `survivors`, enough for 64-bit precision.
const ROOT_STEPS: usize = 8;

/// The largest plants have their own share of the ground. Fill the smaller plants' share from the
/// largest remaining group down, so only the smallest that still fits needs to thin.
fn lose(c: &mut Cover, ph: &Physics, mm: &[f64; NP], s: &Crowding, (small, large): (f64, f64)) -> [f64; NP] {
    let (x, last) = (s.slot, s.held - 1);
    if large == 1.0 && (last == 0 || small == 1.0) {
        return [0.0; NP];
    }
    let mut room = small * s.occupied().0;
    // Subtracting the ground of the other slots and larger groups can leave a rounding remnant.
    // A spurious fraction of a plant would hold a group and change where the next seedlings go.
    let roundoff = (SLOTS + GROUPS) as f64 * f64::EPSILON * s.room;
    let mut mass = [0.0; GROUPS];
    let (mut groups, held) = c.groups(mm, x);
    for k in (0..held).rev() {
        let part = if k == last {
            large
        } else {
            let left = if room <= roundoff && room < s.group[k] { 0.0 } else { room };
            let fits = (left / s.group[k].max(1e-300)).min(1.0);
            room = (room - s.group[k]).max(0.0);
            fits
        };
        let (plants, share) = survivors(part);
        groups[k].n *= plants;
        groups[k].kg *= share;
        mass[k] = share;
    }
    let by = c.shares_of(ph, mm, x, &mass);
    c.set_groups(x, &mut groups[..held]);
    std::array::from_fn(|q| {
        let before = c.mol[x][q];
        c.mol[x][q] *= by[q];
        before - c.mol[x][q]
    })
}

impl Cover {
    /// The share `dead` of the large plants of slot `x` (its last group) died of an event (upkeep unpaid, frost,
    /// drowning, flame): the ground their crowns held where their stand is closed (`plant_ground`) adds to its fallen
    /// crowns (`Cover::fell`), the opening a gap is made of (`gaps`). Plants worn out (`upkeep`) or crowded out
    /// (`thin`) open no ground: they are the stand's own turnover, and the crowns of the living fill the room they free
    /// (Yoda and others 1963).
    pub(super) fn fell(&mut self, ph: &Physics, mm: &[f64; NP], x: usize, dead: f64) {
        let (g, held) = self.groups(mm, x);
        if let Some(l) = held.checked_sub(1).map(|l| g[l]) {
            self.fell[x] += l.n * dead * plant_ground(ph, l.plant());
        }
    }
}

/// The share of the crown from `b` to `t` m that the crown from `b2` to `t2` shares; of a crown of no depth, whether the
/// other holds its height.
fn shared((b, t): (f64, f64), (b2, t2): (f64, f64)) -> f64 {
    if t > b {
        (t.min(t2) - b.max(b2)).max(0.0) / (t - b)
    } else if b2 <= t && t <= t2 {
        1.0
    } else {
        0.0
    }
}

/// The loose ground a plant `height` m tall roots in, m: `root_per_height` of its height, no less than `root_least`
/// (rooting depth grows with a plant's size; Schenk and Jackson 2002).
pub(super) fn need(ph: &Physics, height: f64) -> f64 {
    (ph.root_per_height * height).max(ph.root_least)
}

/// The share of a point that holds a kind whose roots need `need` m where `loose` m of loose ground lies: none up to
/// `rooted_from` of its need, all from its need, smoothly between (bare bed anchors nothing and holds no liquid).
fn rooted(ph: &Physics, loose: f64, need: f64) -> f64 {
    let t = ((loose - ph.rooted_from * need) / ((1.0 - ph.rooted_from) * need).max(1e-300)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// The share of a cell that holds a kind whose roots need `need` m, of loose ground `bins` (the share of its area in
/// each bin, `loose_bins`): the cell's rooted mean.
pub(super) fn rooted_share(ph: &Physics, bins: &[f32; BINS], need: f64) -> f64 {
    bins.iter().enumerate().map(|(b, &s)| s as f64 * rooted(ph, bin_m(b), need)).sum()
}

/// The share of cell `i` of `w` that holds a kind whose roots need `need` m (`rooted_share`; all of it where the world
/// holds no loose ground yet).
pub(super) fn rooted_in(w: &crate::World, i: usize, need: f64) -> f64 {
    w.loose_bins.get(i).map_or(1.0, |b| rooted_share(&w.cfg.phys, b, need))
}

/// Whether a kind whose roots needed `was` m when its rooted share was last found needs a new one at `now` m: when the
/// need has moved by more than a bin.
pub(super) fn moved(was: f32, now: f64) -> bool {
    !(was > 0.0 && (now / was as f64).ln().abs() <= bin_width())
}

/// The loose ground of each cell of a world as built: the share of its area in each bin of depth (`BINS`), from its
/// terrain's samples as last built (`World::terrain_samples`, `Samples::loose`; laws.md 1.1).
pub fn loose_bins(w: &crate::World) -> Vec<[f32; BINS]> {
    let s = w.terrain_samples();
    let bin = |m: f64| (((m.max(LEAST_M) / LEAST_M).ln() / bin_width()) as usize).min(BINS - 1);
    // Each cell's samples once: their area in all, and in each bin.
    crate::par::map_n(w.mesh.cells().n(), crate::par::UNCOUNTED, |i| {
        let (mut all, mut by) = (0.0, [0.0; BINS]);
        for k in w.map.leaves()[i].split(SAMPLE_DEPTH).map(|f| s.index(&f)) {
            let b = bin(s.loose[k]);
            (all, by[b]) = (all + s.area(k), by[b] + s.area(k));
        }
        by.map(|a| (a / all) as f32)
    })
}
/// The plants in a stand placed by mass on `area` m²: one for each `seed_kg` of built cover up to the self-thinning
/// law lets stand (`most_plants`).
pub(super) fn founded(ph: &Physics, kg: f64, area: f64) -> f64 {
    (kg / ph.seed_kg).min(area * most_plants(ph, kg / area))
}

/// Alike kinds of a patch of a cell (`APART` × `Physics::alike` steps in every gene, `distance`) share a slot: of its
/// `n` slots in use, the lighter joins the heavier (`join`).
pub(super) fn merge_alike(c: &mut Cover, mm: &[f64; NP], (ph, n): (&Physics, usize)) {
    for a in 0..n {
        for z in a + 1..n {
            if c.patch[a] != c.patch[z] || !kin::together(&c.genes, &c.root, (a, z), super::APART * ph.alike, super::distance) {
                continue;
            }
            let (big, small) = if c.built(mm, z) > c.built(mm, a) { (z, a) } else { (a, z) };
            join(c, mm, big, small);
        }
    }
}

/// Slot `small` joins slot `big` of the same cover: amounts added, the share of full leaves the mean by the mass of
/// leaves each would hold in full leaf (`joined_in_leaf`), and their groups of plants together
/// (`Cover::join_groups`; the stand thins at its month, `thin`), genes (`cover::mix`), balance and the store its plants under the
/// liquid burnt and its share in the strips the mean by built cover, its line the lower of the two (the ground of both; the one set where the other
/// is not, `UNSET`), its starting kind the
/// heavier's; `small` is empty after.
pub(super) fn join(c: &mut Cover, mm: &[f64; NP], big: usize, small: usize) {
    let (wb, ws) = (c.built(mm, big), c.built(mm, small));
    let leaves = ((c.in_leaf[big], c.full_leaf_mass(mm, big)), (c.in_leaf[small], c.full_leaf_mass(mm, small)));
    let f = (ws / (wb + ws).max(1e-300)) as f32;
    let (gs, ms) = (c.genes[small], c.mol[small]);
    super::mix(&mut c.genes[big], &gs, f, c.root[big] == c.root[small]);
    c.net[big] += f * (c.net[small] - c.net[big]);
    c.in_leaf[big] = super::cell::joined_in_leaf(leaves.0, leaves.1);
    c.airless[big] += f * (c.airless[small] - c.airless[big]);
    c.drained[big] += f * (c.drained[small] - c.drained[big]);
    c.strip[big] += f * (c.strip[small] - c.strip[big]);
    let lines = (c.line[big], c.line[small]);
    c.line[big] = if lines.0 < 0.0 || lines.1 < 0.0 { lines.0.max(lines.1) } else { lines.0.min(lines.1) };
    c.join_groups(mm, big, small);
    c.fell[big] += c.fell[small];
    (0..NP).for_each(|q| c.mol[big][q] += ms[q]);
    c.clear(small);
}
