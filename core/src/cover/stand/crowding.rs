//! Crowns share the standing ground where their heights overlap. Taller plants take space first.

use super::plant_ground;
use crate::cover::groups::SAME;
use crate::cover::{budget, leaf_area, leaf_part, Cover, Parts, GROUPS, NP, PATCHES, SLOTS};
use crate::Physics;

/// A size group's footprint and crown in its patch. The footprint is the ground its plants hold at
/// the limiting density (`plant_ground`). Its full capture area on that footprint sets the depth
/// of the crown structure. Its actual leaves set the interception of light.
#[derive(Clone, Copy, Debug, Default)]
struct Crown {
    slot: usize,
    group: usize,
    patch: u8,
    ground: f64,
    base: f64,
    top: f64,
    demand: f64,
    fits: f64,
}

impl Crown {
    fn with_depth(&mut self, ph: &Physics, top: f64, leaf: f64) {
        let depth = leaf / self.demand.max(1e-300) / ph.crown_density;
        (self.base, self.top) = ((top - depth).max(0.0), top);
    }

    /// How much of the other group's occupied ground lies within this crown's height and standing ground.
    fn overlap(&self, other: &Self) -> f64 {
        let depth = self.top - self.base;
        let vertical = if depth > 0.0 {
            (self.top.min(other.top) - self.base.max(other.base)).max(0.0) / depth
        } else {
            u8::from(other.base <= self.top && self.top <= other.top) as f64
        };
        vertical * self.ground.min(other.ground) / other.ground.max(1e-300)
    }
}

/// Books the losses from crowding and returns their mass, kg, and count. The rooted ground
/// controls the light and liquid the plants draw. Packing uses the ground plants can stand on.
pub(in crate::cover) fn thin(
    c: &mut Cover,
    (p, mm, e): (&Parts, &[f64; NP], &[f64; NP]),
    (ph, rho, n): (&Physics, f64, usize),
    area: f64,
    b: &mut super::Books,
) -> (f64, f64) {
    let mut scratch = [Crown::default(); SLOTS * GROUPS];
    let all = crowded_crowns(c, ph, (mm, rho), (area, n), &mut scratch);
    if all.is_empty() {
        return (0.0, 0.0);
    }
    fit_crowns(all);
    let mut by_group = [[1.0; GROUPS]; SLOTS];
    let mut crowded = [false; SLOTS];
    for g in &*all {
        if g.fits < g.demand {
            by_group[g.slot][g.group] = g.fits / g.demand;
            crowded[g.slot] = true;
        }
    }
    let (mut kg, mut plants) = (0.0, 0.0);
    for x in (0..n).filter(|&x| crowded[x]) {
        let (dead, count) = lose(c, ph, mm, x, &by_group[x]);
        for (q, d) in dead.into_iter().enumerate() {
            b.dead[p.sub[q]] += d;
        }
        b.budget[budget::DIED] -= budget::held(e, &dead);
        (kg, plants) = (kg + crate::cover::all_kg(mm, &dead), plants + count);
    }
    (kg, plants)
}

/// Only patches whose stem footprints could overflow their standing ground need crown geometry.
fn crowded_crowns<'a>(
    c: &Cover,
    ph: &Physics,
    (mm, rho): (&[f64; NP], f64),
    (area, n): (f64, usize),
    scratch: &'a mut [Crown; SLOTS * GROUPS],
) -> &'a mut [Crown] {
    let (mut least, mut demand, mut entries) = ([f64::INFINITY; PATCHES], [0.0; PATCHES], [0; PATCHES]);
    let mut held = 0;
    for x in c.held().take_while(|&x| x < n) {
        let (groups, count) = c.groups(mm, x);
        let patch = c.patch[x] as usize;
        let ground = area * c.patch_share(x) * c.stands[x] as f64;
        for (group, g) in groups[..count].iter().enumerate() {
            let footprint = g.n * plant_ground(ph, g.plant());
            if footprint > 0.0 {
                scratch[held] = Crown { slot: x, group, patch: c.patch[x], ground, demand: footprint, fits: footprint, ..Crown::default() };
                held += 1;
                (least[patch], demand[patch], entries[patch]) = (least[patch].min(ground), demand[patch] + footprint, entries[patch] + 1);
            }
        }
    }
    let (mut used, mut slot) = (0, SLOTS);
    let (mut sizes, mut leaf) = (crate::cover::Sizes::default(), 0.0);
    for i in 0..held {
        let mut g = scratch[i];
        let patch = g.patch as usize;
        if demand[patch] <= least[patch] {
            continue;
        }
        if entries[patch] > 1 {
            if slot != g.slot {
                slot = g.slot;
                sizes = c.sizes(ph, mm, slot);
                let genes = &c.genes[slot];
                leaf = c.full_leaf_mass(mm, slot) * (leaf_area(genes) / leaf_part(genes).max(1e-300));
            }
            g.with_depth(ph, sizes.height(ph, rho, g.group), leaf * sizes.leaf[g.group]);
        }
        (scratch[used], used) = (g, used + 1);
    }
    &mut scratch[..used]
}

/// Fit groups from the tallest crown down. The existing footprint of a taller group takes space only
/// where it overlaps. Crowns at the same top height share the available room in proportion to demand.
fn fit_crowns(all: &mut [Crown]) {
    all.sort_unstable_by(|a, b| a.patch.cmp(&b.patch).then(b.top.total_cmp(&a.top)));
    let (mut patch, mut start) = (0, 0);
    while start < all.len() {
        if all[start].patch != all[patch].patch {
            patch = start;
        }
        let floor = all[start].top * (1.0 - SAME);
        let len = all[start..].iter().take_while(|g| g.patch == all[patch].patch && g.top >= floor).count();
        let end = start + len;
        for i in start..end {
            let g = all[i];
            let above: f64 = all[patch..start].iter().map(|h| h.fits * g.overlap(h)).sum();
            let peers = all[start..i].iter().chain(&all[i + 1..end]);
            let peer = g.demand + peers.map(|h| h.demand * g.overlap(h)).sum::<f64>();
            let room = g.ground - above;
            // Leave no phantom fractional stems when the larger crowns take all the space to rounding.
            let rounding = (SLOTS * GROUPS) as f64 * f64::EPSILON * g.ground;
            all[i].fits = if room <= rounding {
                0.0
            } else if room + rounding >= peer {
                g.demand
            } else {
                g.demand * room / peer
            };
        }
        start = end;
    }
}

/// The material in the dead goes by each component's share of the removed plants (`Cover::shares_of`).
fn lose(c: &mut Cover, ph: &Physics, mm: &[f64; NP], x: usize, room: &[f64; GROUPS]) -> ([f64; NP], f64) {
    let (mut groups, held) = c.groups(mm, x);
    let (mut mass, mut plants) = ([1.0; GROUPS], 0.0);
    for k in (0..held).filter(|&k| room[k] < 1.0) {
        let before = groups[k];
        groups[k] = before.survivors(room[k]);
        mass[k] = groups[k].kg / before.kg;
        plants += before.n - groups[k].n;
    }
    let by = c.shares_of(ph, mm, x, &mass);
    c.set_groups(x, &mut groups[..held]);
    let dead = std::array::from_fn(|q| {
        let before = c.mol[x][q];
        c.mol[x][q] *= by[q];
        before - c.mol[x][q]
    });
    (dead, plants)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cover::Group;

    #[test]
    fn dividing_a_reduction_in_footprint_keeps_the_same_upper_tail() {
        let group = Group::founding(1024.0, 512.0, 0.1);
        let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-12 * a, "{a} vs {b}");
        for fraction in [0.8, 0.5, 0.01] {
            let whole = group.survivors(fraction);
            let footprint = |g: Group| g.n * g.plant().powf(2.0 / 3.0);
            near(footprint(whole), footprint(group) * fraction);
            assert!(whole.kg / group.kg > whole.n / group.n);
            near(whole.spread * whole.plant(), group.spread * group.plant());
            for pieces in [2, 12] {
                let part = fraction.powf(1.0 / f64::from(pieces));
                let split = (0..pieces).fold(group, |g, _| g.survivors(part));
                near(whole.kg, split.kg);
                near(whole.n, split.n);
                near(whole.spread, split.spread);
            }
        }
    }

    #[test]
    fn divided_thinning_transfers_the_same_tissue() {
        use crate::cover::{MATTER, WALL};

        let (ph, mm) = (Physics::default(), [1.0; NP]);
        let mut stand = Cover::default();
        stand.mol[0] = [2.0; NP];
        let built = stand.mol[0][MATTER] + stand.mol[0][WALL];
        stand.set_groups(0, &mut [Group::founding(8.0, built, 0.1)]);
        let mut split = stand.clone();
        let (dead, count) = lose(&mut stand, &ph, &mm, 0, &[0.25, 1.0, 1.0, 1.0]);
        let (a, n_a) = lose(&mut split, &ph, &mm, 0, &[0.5, 1.0, 1.0, 1.0]);
        let (b, n_b) = lose(&mut split, &ph, &mm, 0, &[0.5, 1.0, 1.0, 1.0]);
        for q in 0..NP {
            assert!((dead[q] - (a[q] + b[q])).abs() <= 1e-12);
            assert!((stand.mol[0][q] - split.mol[0][q]).abs() <= 1e-12);
        }
        assert!((count - (n_a + n_b)).abs() <= 1e-12);
    }

    #[test]
    fn a_lower_crown_loses_ground_only_where_the_crowns_overlap() {
        let tall = Crown { ground: 1.0, base: 2.0, top: 4.0, demand: 1.0, ..Crown::default() };
        let short = Crown { group: 1, ground: 1.0, base: 0.0, top: 1.0, demand: 1.0, ..Crown::default() };
        let mut crowns = [short, tall];
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [1.0, 1.0]);

        crowns[0].base = 0.5;
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [1.0, 0.5]);
    }

    #[test]
    fn equivalent_crowns_share_room_across_slots() {
        let a = Crown { ground: 1.0, base: 0.5, top: 1.0, demand: 1.0, ..Crown::default() };
        let b = Crown { slot: 1, ..a };
        let mut split = [a, b];
        let mut whole = [Crown { demand: 2.0, ..a }];
        fit_crowns(&mut split);
        fit_crowns(&mut whole);
        assert_eq!(split.map(|g| g.fits), [0.5, 0.5]);
        assert_eq!(whole[0].fits, 1.0);
    }
}
