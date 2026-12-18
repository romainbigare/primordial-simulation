//! What the slots of a patch of a cell's cover share (laws.md 3): the ground they stand on, as rings of the shares their
//! roots hold (`rings`); the light, passing down through their crowns over those rings (`shade`); and the key liquid of
//! each ring (`drawn`). Each formula acts on the stand, so a kind cut into slots catches and draws as the whole.

use super::{Cover, NP, SLOTS};
use crate::math::mean_decay;

/// The rings of ground that slots standing on nested shares `shares` of it make (a slot of a smaller share stands within
/// the ground of each larger one): each ring the share s its slots stand on at least, and its own share of the ground,
/// from the largest down; and how many rings.
pub(super) fn rings(shares: &[f64]) -> ([(f64, f64); SLOTS], usize) {
    let mut s = [0.0; SLOTS];
    s[..shares.len()].copy_from_slice(shares);
    s[..shares.len()].sort_by(|a, b| b.total_cmp(a));
    let mut n = 0;
    for k in 0..shares.len() {
        if n == 0 || s[k] != s[n - 1] {
            (s[n], n) = (s[k], n + 1);
        }
    }
    let (mut out, mut r) = ([(0.0, 0.0); SLOTS], 0);
    for k in 0..n {
        let ring = s[k] - if k + 1 < n { s[k + 1] } else { 0.0 };
        if ring > 0.0 {
            (out[r], r) = ((s[k], ring), r + 1);
        }
    }
    (out, r)
}

/// Light transmitted to the ground of a patch, by the rooted rings of its adult crowns.
pub(super) struct GroundLight {
    rings: [[f64; 2]; SLOTS],
    count: usize,
}

impl GroundLight {
    pub(super) fn of(c: &Cover, ph: &crate::Physics, (mm, rho): (&[f64; NP], f64), area: f64, patch: usize) -> Self {
        let (mut layers, mut count) = ([Layer::default(); LAYERS], 0);
        for x in c.held_in(patch) {
            let leaf = c.leaf(mm, x);
            if leaf > 0.0 {
                let sizes = c.sizes(ph, mm, x);
                count += Layer::read(ph, &sizes, (x, rho, leaf), (area, c.on(x)), &mut layers[count..]);
            }
        }
        let layers = &mut layers[..count];
        fit_layers(layers, ph);
        Self::from_layers(layers)
    }

    fn from_layers(layers: &[Layer]) -> Self {
        let (rings, count) = layer_rings(layers);
        let mut out = [[0.0; 2]; SLOTS];
        for (o, &(at_least, ring)) in out.iter_mut().zip(&rings[..count]) {
            let depth: f64 = layers.iter().filter(|m| share(m.on) >= at_least).map(|m| m.depth).sum();
            *o = [ring, depth];
        }
        Self { rings: out, count }
    }

    /// Mean transmission across the specified interval of rooted ground.
    pub(super) fn mean(&self, (outer, inner): (f64, f64)) -> f64 {
        let mut sum = 0.0;
        let mut boundary: f64 = self.rings[..self.count].iter().map(|r| r[0]).sum();
        sum += (outer - boundary.max(inner)).max(0.0);
        for &[ring, depth] in &self.rings[..self.count] {
            let next = (boundary - ring).max(0.0);
            sum += (outer.min(boundary) - inner.max(next)).max(0.0) * (-depth).exp();
            boundary = next;
        }
        sum / (outer - inner)
    }
}

/// The share of the ground a slot of rooted share `s` stands on (no less than a tiny one).
fn share(s: f64) -> f64 {
    s.max(1e-300)
}

/// A cohort's leaves hang over its footprint, nested within its slot's rooted ground.
#[derive(Clone, Copy, Default)]
pub(super) struct Layer {
    pub(super) slot: usize,
    pub(super) group: usize,
    pub(super) base: f64,
    pub(super) top: f64,
    pub(super) on: f64,
    own: f64,
    depth: f64,
    self_shade: f64,
    pub(super) leaf: f64,
    footprint: f64,
    grounded: f64,
}

impl Layer {
    pub(super) fn new(
        ph: &crate::Physics,
        (slot, group): (usize, usize),
        (top, leaf, footprint): (f64, f64, f64),
        (area, on): (f64, f64),
    ) -> Self {
        let grounded = area * share(on);
        let (own, depth) = optics(ph, top, leaf, footprint, grounded);
        Self {
            slot,
            group,
            base: (top - own / ph.crown_density).max(0.0),
            top,
            on,
            own,
            depth,
            self_shade: (own - depth).max(0.0),
            leaf,
            footprint,
            grounded,
        }
    }

    pub(super) fn read(
        ph: &crate::Physics,
        sizes: &super::Sizes,
        (slot, rho, leaf): (usize, f64, f64),
        ground: (f64, f64),
        out: &mut [Self],
    ) -> usize {
        for (g, m) in out[..sizes.held].iter_mut().enumerate() {
            let top = sizes.height(ph, rho, g);
            let footprint = super::stand::plant_ground(ph, sizes.mass[g]) * sizes.count[g];
            *m = Self::new(ph, (slot, g), (top, leaf * sizes.leaf[g], footprint), ground);
        }
        sizes.held
    }

    fn foliage_density(&self) -> f64 {
        self.leaf / self.footprint.max(1e-300)
    }
}

/// Ground a cohort's crown projects over, m², from its footprint and the room its leaves need.
pub fn crown_projection(ph: &crate::Physics, top: f64, leaf: f64, footprint: f64, grounded: f64) -> f64 {
    footprint.max(leaf / (top * ph.crown_density).max(1e-300)).min(grounded)
}

fn optics(ph: &crate::Physics, top: f64, leaf: f64, footprint: f64, grounded: f64) -> (f64, f64) {
    let crown = crown_projection(ph, top, leaf, footprint, grounded);
    let own = leaf / crown.max(1e-300);
    let depth = if crown >= grounded {
        own
    } else {
        let incidence = (crown / grounded) * crate::math::one_minus_exp(own);
        if incidence < 1.0 {
            -(-incidence).ln_1p()
        } else {
            -((grounded - crown) / grounded + (-own).exp()).ln()
        }
    };
    (own, depth)
}

/// Plant groups with the same crown shape fill their part of a ring together. In
/// particular, cutting one group into identical pieces must leave its shade unchanged.
pub(super) fn fit_layers(l: &mut [Layer], ph: &crate::Physics) {
    if l.len() < 2 {
        return;
    }
    l.sort_unstable_by(|a, b| {
        a.on.total_cmp(&b.on).then(a.top.total_cmp(&b.top)).then(a.foliage_density().total_cmp(&b.foliage_density()))
    });
    let close = |a: f64, b: f64| (a - b).abs() <= a.max(b) * super::groups::SAME;
    let mut start = 0;
    while start < l.len() {
        let first = l[start];
        let count = 1 + l[start + 1..]
            .iter()
            .take_while(|m| m.on == first.on && close(m.top, first.top) && close(m.foliage_density(), first.foliage_density()))
            .count();
        let end = start + count;
        if count > 1 {
            let (leaf, footprint) = l[start..end].iter().fold((0.0, 0.0), |(leaf, footprint), m| (leaf + m.leaf, footprint + m.footprint));
            let (own, depth) = optics(ph, first.top, leaf, footprint, first.grounded);
            for m in &mut l[start..end] {
                m.top = first.top;
                m.base = (first.top - own / ph.crown_density).max(0.0);
                m.own = own;
                m.depth = depth * (m.leaf / leaf.max(1e-300));
                m.self_shade = (own - depth).max(0.0);
            }
        }
        start = end;
    }
}

/// Read one patch's crowns over its own ground and fit groups that share its footprints.
pub(super) fn fitted<'a>(
    c: &Cover,
    ph: &crate::Physics,
    (mm, rho): (&[f64; NP], f64),
    area: f64,
    patch: usize,
    out: &'a mut [Layer; LAYERS],
) -> &'a mut [Layer] {
    let mut count = 0;
    for x in c.held_in(patch) {
        let sizes = c.sizes(ph, mm, x);
        count += Layer::read(ph, &sizes, (x, rho, c.leaf(mm, x)), (area, c.on(x)), &mut out[count..]);
    }
    let layers = &mut out[..count];
    fit_layers(layers, ph);
    layers
}

pub(super) const LAYERS: usize = SLOTS * super::GROUPS;

fn layer_rings(l: &[Layer]) -> ([(f64, f64); SLOTS], usize) {
    let mut shares = [0.0; SLOTS];
    let mut n = 0;
    for m in l {
        let s = share(m.on);
        if !shares[..n].contains(&s) {
            (shares[n], n) = (s, n + 1);
        }
    }
    rings(&shares[..n])
}

/// Expected light intercepted and light at the crown's top and base, as fractions of
/// incident light. Different cohorts cover independent fractions of their rooting rings.
pub(super) fn shade(c: &Cover, ph: &crate::Physics, l: &[Layer], mut set: impl FnMut(&Layer, f64, f64, f64)) {
    for k in 0..c.patch_count() {
        let (mut mine, mut n) = ([Layer::default(); LAYERS], 0);
        for m in l.iter().filter(|m| c.patch[m.slot] as usize == k) {
            (mine[n], n) = (*m, n + 1);
        }
        fit_layers(&mut mine[..n], ph);
        for (m, [light, top, base]) in mine[..n].iter().zip(passing(&mine[..n])) {
            set(m, light, top, base);
        }
    }
}

/// Pass light through a patch. A cohort with within-crown depth d over fraction f
/// of its rooting ring transmits (1 - f) + f exp(-d). Use its equivalent optical
/// depth across the ring to share attenuation with other cohorts at each height.
pub(super) fn passing(l: &[Layer]) -> [[f64; 3]; LAYERS] {
    let mut got = [[0.0; 3]; LAYERS];
    if let [m] = l {
        got[0] = [share(m.on) * crate::math::one_minus_exp(m.depth), 1.0, (-m.own).exp()];
        return got;
    }
    let (rings, count) = layer_rings(l);
    let (mut on, mut heights) = ([0; LAYERS], [0.0; 2 * LAYERS]);
    for &(at_least, ring) in &rings[..count] {
        let mut n_on = 0;
        let mut n_h = 0;
        for q in (0..l.len()).filter(|&q| share(l[q].on) >= at_least) {
            let m = l[q];
            (on[n_on], n_on) = (q, n_on + 1);
            (heights[n_h], heights[n_h + 1], n_h) = (m.base, m.top, n_h + 2);
        }
        heights[..n_h].sort_unstable_by(|a, b| b.total_cmp(a));
        let mut n_dist = 0;
        for k in 0..n_h {
            if n_dist == 0 || heights[k] != heights[n_dist - 1] {
                (heights[n_dist], n_dist) = (heights[k], n_dist + 1);
            }
        }
        let mut tau = 0.0f64;
        let on = &on[..n_on];
        for (k, &h) in heights[..n_dist].iter().enumerate() {
            for &q in on.iter().filter(|&&q| l[q].top == h) {
                got[q][1] += ring / share(l[q].on) * (-tau).exp();
            }
            let sheet = |q: usize| l[q].top == h && l[q].base == h;
            let y: f64 = on.iter().filter(|&&q| sheet(q)).map(|&q| l[q].depth).sum();
            let mean = (-tau).exp() * mean_decay(y);
            for &q in on.iter().filter(|&&q| sheet(q)) {
                got[q][0] += ring * l[q].depth * mean;
            }
            tau += y;
            for &q in on.iter().filter(|&&q| l[q].base == h) {
                got[q][2] += ring / share(l[q].on) * (-tau - l[q].self_shade).exp();
            }
            let Some(&below) = heights[..n_dist].get(k + 1) else { break };
            let through = |q: usize| l[q].base <= below && l[q].top >= h && l[q].top > l[q].base;
            let part = |q: usize| l[q].depth * ((h - below) / (l[q].top - l[q].base));
            let y: f64 = on.iter().filter(|&&q| through(q)).map(|&q| part(q)).sum();
            let mean = (-tau).exp() * mean_decay(y);
            for &q in on.iter().filter(|&&q| through(q)) {
                got[q][0] += ring * part(q) * mean;
            }
            tau += y;
        }
    }
    got
}

/// The units of the light reaction `x` the slots in use of cover `c` would run, cut to the key liquid their roots reach:
/// each patch draws on its share of the ground's liquid, `units` of the reaction a unit of the cell's ground in all, and
/// the liquid of each ring of its ground (`rings`, by the shares the slots' plants hold of it, `Cover::on`) is the
/// slots' that stand on it; where they would draw more there, each draws it in proportion to what it would draw there.
/// So the slots of a patch draw on the ground they share, whatever slots hold them.
pub(super) fn drawn(c: &Cover, x: &mut [f64], units: f64) {
    let rooted = |q: usize| share(c.on(q));
    let mut got = [0.0; SLOTS];
    for k in 0..c.patch_count() {
        let (mut shares, mut at, mut n) = ([0.0; SLOTS], [0; SLOTS], 0);
        for q in (0..x.len()).filter(|&q| c.patch[q] as usize == k) {
            (shares[n], at[n], n) = (rooted(q), q, n + 1);
        }
        let (at, units) = (&at[..n], units * c.patches[k].share);
        let (rings, count) = rings(&shares[..n]);
        for &(at_least, ring) in &rings[..count] {
            let on = || at.iter().copied().filter(|&q| rooted(q) >= at_least);
            let f = (units * ring / on().map(|q| x[q] * ring / rooted(q)).sum::<f64>().max(1e-300)).min(1.0);
            on().for_each(|q| got[q] += x[q] * ring / rooted(q) * f);
        }
    }
    x.copy_from_slice(&got[..x.len()]);
}

#[cfg(test)]
mod tests;
