//! At each height crowns fit on their standing ground. Taller plants take space first.

use super::plant_ground;
use crate::cover::groups::SAME;
use crate::cover::{budget, Cover, Parts, GROUPS, NP, PATCHES, SLOTS};
use crate::Physics;

const CROWNS: usize = SLOTS * GROUPS;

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
    support: usize,
}

impl Crown {
    fn with_depth(&mut self, ph: &Physics, top: f64, leaf: f64) {
        let depth = leaf / self.demand.max(1e-300) / ph.crown_density;
        (self.base, self.top) = ((top - depth).max(0.0), top);
    }

    /// A crown with no resolved depth still occupies its cross-section immediately below its top.
    fn bottom(&self) -> f64 {
        if self.top > 0.0 {
            self.base.min(self.top.next_down())
        } else {
            0.0
        }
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
    let mut scratch = [Crown::default(); CROWNS];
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
    scratch: &'a mut [Crown; CROWNS],
) -> &'a mut [Crown] {
    let (mut least, mut demand, mut entries) = ([f64::INFINITY; PATCHES], [0.0; PATCHES], [0; PATCHES]);
    let mut held = 0;
    for x in c.held().take_while(|&x| x < n) {
        let (groups, count) = c.groups(ph, mm, x);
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
                leaf = c.full_leaf(mm, slot);
            }
            g.with_depth(ph, sizes.height(ph, rho, g.group), leaf * sizes.leaf[g.group]);
        }
        (scratch[used], used) = (g, used + 1);
    }
    &mut scratch[..used]
}

/// Patches occupy different ground. Within each patch only taller crowns have priority.
fn fit_crowns(mut all: &mut [Crown]) {
    all.sort_unstable_by(|a, b| a.patch.cmp(&b.patch).then(b.top.total_cmp(&a.top)));
    while let Some(first) = all.first() {
        let count = all.partition_point(|g| g.patch == first.patch);
        let (patch, rest) = all.split_at_mut(count);
        fit_patch(patch);
        all = rest;
    }
}

fn fit_patch(crowns: &mut [Crown]) {
    if let [g] = crowns {
        g.fits = fit_share(g.ground, g.demand, g.ground) * g.demand;
        return;
    }
    let mut grounds = [0.0; SLOTS];
    let (mut seen, mut count) = ([false; SLOTS], 0);
    for g in &*crowns {
        if !seen[g.slot] {
            (grounds[count], seen[g.slot], count) = (g.ground, true, count + 1);
        }
    }
    let grounds = distinct(&mut grounds[..count]);
    for g in &mut *crowns {
        g.support = grounds.partition_point(|&x| x < g.ground);
    }
    let mut start = 0;
    while start < crowns.len() {
        let top = crowns[start].top;
        let tied = top * (1.0 - SAME);
        let end = start + crowns[start..].partition_point(|g| g.top >= tied);
        let (higher, rest) = crowns.split_at_mut(start);
        fit_at_top(higher, &mut rest[..end - start], grounds, top.max(0.0f64.next_up()));
        start = end;
    }
}

fn distinct(values: &mut [f64]) -> &[f64] {
    values.sort_unstable_by(f64::total_cmp);
    let mut count = 0;
    for i in 0..values.len() {
        if count == 0 || values[i] != values[count - 1] {
            (values[count], count) = (values[i], count + 1);
        }
    }
    &values[..count]
}

/// A taller crown that intersects any part of this tier also intersects its upper cross-section.
/// Farther down the accepted footprint only decreases, until the next tier enters. Tips equal to
/// rounding share a plane at the highest tip so the test also covers the bands between them.
fn fit_at_top(higher: &[Crown], peers: &mut [Crown], grounds: &[f64], top: f64) {
    let mut filled = [0.0; SLOTS];
    for g in higher.iter().filter(|g| g.bottom() < top) {
        filled[g.support] += g.fits;
    }
    let mut room = [0.0; SLOTS];
    let mut held = 0.0;
    for (i, &ground) in grounds.iter().enumerate() {
        held += filled[i];
        room[i] = (ground - held).max(0.0);
    }
    let mut demand = [0.0; SLOTS];
    for g in &*peers {
        demand[g.support] += g.demand;
    }
    let shares = share_ground(grounds, &room, &demand);
    for g in peers {
        g.fits = g.demand * shares[g.support];
    }
}

/// At each nested boundary, all crowns restricted to that area must fit there together. Peers
/// receive a common fraction until a boundary fills. Those eligible for ground outside it can
/// then keep taking space. Ground is interchangeable within each of the nested areas.
fn share_ground(grounds: &[f64], room: &[f64; SLOTS], demand: &[f64; SLOTS]) -> [f64; SLOTS] {
    let (mut shares, mut occupied, mut start) = ([0.0; SLOTS], 0.0, 0);
    while let Some(first) = (start..grounds.len()).find(|&i| demand[i] > 0.0) {
        let (mut fraction, mut stop, mut requested) = (1.0, grounds.len(), 0.0);
        for i in first..grounds.len() {
            requested += demand[i];
            let share = fit_share(room[i] - occupied, requested, grounds[i]);
            if share <= fraction {
                (fraction, stop) = (share, i + 1);
            }
        }
        for i in first..stop {
            shares[i] = fraction;
            occupied += fraction * demand[i];
        }
        start = stop;
    }
    shares
}

fn fit_share(room: f64, demand: f64, ground: f64) -> f64 {
    // A trace of rounding at a full boundary cannot support another fraction of a plant.
    let rounding = CROWNS as f64 * f64::EPSILON * ground;
    if room <= rounding {
        0.0
    } else if room + rounding >= demand {
        1.0
    } else {
        room / demand
    }
}

/// The material in the dead goes by each component's share of the removed plants (`Cover::shares_of`).
fn lose(c: &mut Cover, ph: &Physics, mm: &[f64; NP], x: usize, room: &[f64; GROUPS]) -> ([f64; NP], f64) {
    let (mut groups, held) = c.groups(ph, mm, x);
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
    fn a_lower_crown_fits_at_its_most_crowded_cross_section() {
        let tall = Crown { ground: 1.0, base: 2.0, top: 4.0, demand: 0.75, ..Crown::default() };
        let short = Crown { group: 1, ground: 1.0, base: 0.0, top: 1.0, demand: 1.0, ..Crown::default() };
        let mut crowns = [short, tall];
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [0.75, 1.0]);

        crowns[0].base = 1.0;
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [0.75, 1.0]);

        crowns[0].base = 0.5;
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [0.75, 0.25]);
    }

    #[test]
    fn crowns_of_the_same_height_and_different_depth_fit_together_at_the_top() {
        let deep = Crown { ground: 1.0, base: 0.0, top: 2.0, demand: 1.0, ..Crown::default() };
        let shallow = Crown { slot: 1, base: 1.9, ..deep };
        let mut crowns = [deep, shallow];
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [0.5, 0.5]);
    }

    #[test]
    fn a_peer_can_use_ground_outside_a_full_subset() {
        let narrow = Crown { ground: 0.25, base: 1.0, top: 2.0, demand: 0.25, ..Crown::default() };
        let upper = Crown { slot: 1, top: 3.0, ..narrow };
        let wide = Crown { slot: 2, ground: 1.0, demand: 1.0, ..narrow };
        let mut crowns = [narrow, upper, wide];
        fit_crowns(&mut crowns);
        for g in crowns {
            assert_eq!(g.fits, [0.0, 0.25, 0.75][g.slot]);
        }
    }

    #[test]
    fn crowns_at_ground_level_share_a_cross_section() {
        let a = Crown { ground: 1.0, demand: 1.0, ..Crown::default() };
        let b = Crown { slot: 1, ..a };
        let mut crowns = [a, b];
        fit_crowns(&mut crowns);
        assert_eq!(crowns.map(|g| g.fits), [0.5, 0.5]);
    }

    #[test]
    fn equivalent_crowns_share_room_across_slots() {
        let a = Crown { ground: 1.0, base: 0.5, top: 1.0, demand: 1.0, ..Crown::default() };
        let b = Crown { slot: 1, top: a.top.next_up(), ..a };
        let mut split = [a, b];
        let mut whole = [Crown { demand: 2.0, ..a }];
        fit_crowns(&mut split);
        fit_crowns(&mut whole);
        assert_eq!(split.map(|g| g.fits), [0.5, 0.5]);
        assert_eq!(whole[0].fits, 1.0);
    }
}
