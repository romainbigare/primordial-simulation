//! Place seedlings and supplied stands among the slots a cell keeps.

use super::{Cover, Group, Seed, NG, NO_ROOT, NP};
use crate::cover::{built_kg, distance, APART, MATTER, SLOTS};
use crate::life::kin;

/// Where an arrival went: into the cell's cover, into a slot whose plants a deliberate placement displaced (mol of
/// each part), or back to the caller because no slot took it.
pub enum Landed {
    In,
    Out([f64; NP]),
    Refused,
}

/// Place supplied cover in a patch as seedlings or as the groups of a grown stand. Kin share the arrival; otherwise
/// a free slot holds it. To make room for a deliberate placement, the patch's greatest running deficit gives way,
/// or, where no slot is in deficit, two resident niches join (`room`).
pub fn lodge(
    c: &mut Cover,
    mm: &[f64; NP],
    (s, stand): (&Seed, Option<&[Group]>),
    cfg: &crate::Config,
    (_area, share, strip, rooted): (f64, f64, f64, f64),
    recruits: &mut [f64; SLOTS],
    k: usize,
) -> Landed {
    lodge_at(c, mm, (s, Arrival::Placed(stand)), cfg, (share, strip, rooted), recruits, k).0
}

/// Admit a viable packet from the seed bank. Return the slots whose footing must be read again after founding or
/// merging stands. A packet with no room stays available to establish in a later month.
pub(in crate::cover) fn admit(
    c: &mut Cover,
    mm: &[f64; NP],
    s: &Seed,
    cfg: &crate::Config,
    footing: (f64, f64, f64),
    recruits: &mut [f64; SLOTS],
    k: usize,
) -> (Landed, u16) {
    lodge_at(c, mm, (s, Arrival::Established), cfg, footing, recruits, k)
}

#[derive(Clone, Copy)]
enum Arrival<'a> {
    Established,
    Placed(Option<&'a [Group]>),
}

/// Share an arrival among kin, put it in an empty slot or make room for it in a full patch.
fn lodge_at(
    c: &mut Cover,
    mm: &[f64; NP],
    (s, arrival): (&Seed, Arrival<'_>),
    cfg: &crate::Config,
    (share, strip, rooted): (f64, f64, f64),
    recruits: &mut [f64; SLOTS],
    k: usize,
) -> (Landed, u16) {
    let stand = match arrival {
        Arrival::Established => None,
        Arrival::Placed(stand) => stand,
    };
    let (ph, n) = (&cfg.phys, c.slots(cfg.variety));
    let kg = built_kg(mm, &s.mol);
    let plants = stand.map_or_else(|| kg / ph.seed_kg, |g| g.iter().map(|g| g.n).sum());
    let (mut kin, mut n_kin) = ([0; SLOTS], 0);
    for x in kin::kins(&c.genes[..n], &c.root[..n], (&s.genes, s.root), APART * ph.alike, distance).filter(|&x| c.patch[x] as usize == k) {
        (kin[n_kin], n_kin) = (x, n_kin + 1);
    }
    let kin = &kin[..n_kin];
    if !kin.is_empty() {
        // The seeds join the stand of their kind, shared over the slots that hold it by their built cover (a kind cut
        // into slots takes its seeds as the whole would), each as a slot of its own would, the genes the mean by built
        // cover; the last takes what the others leave, so the amounts are kept exactly.
        let all: f64 = kin.iter().map(|&x| c.built(mm, x)).sum();
        let mut left = s.mol;
        for (k, &x) in kin.iter().enumerate() {
            let f = if all > 0.0 { c.built(mm, x) / all } else { 1.0 / kin.len() as f64 };
            let part: [f64; NP] = std::array::from_fn(|q| if k + 1 == kin.len() { left[q] } else { (s.mol[q] * f).min(left[q]) });
            (0..NP).for_each(|q| left[q] -= part[q]);
            let own = c.full_leaf_mass(mm, x);
            match stand {
                Some(g) => c.take_in(ph, mm, x, g, f),
                None => c.recruit(
                    ph,
                    mm,
                    x,
                    Group { stem: crate::cover::cell::stem_kg(ph, mm, &part), ..Group::new(plants * f, built_kg(mm, &part)) },
                ),
            }
            recruits[x] += plants * f;
            let new = (kg * f / (kg * f + c.built(mm, x)).max(1e-300)) as f32;
            (0..NG).for_each(|g| c.genes[x][g] += new * (s.genes[g] - c.genes[x][g]));
            c.strip[x] += new * (strip as f32 - c.strip[x]);
            // Seeds are in full leaf: the slot's share of full leaves is the mean with theirs by the mass of leaves each holds in full leaf.
            let theirs = if stand.is_none() { &s.genes } else { &c.genes[x] };
            let own = if stand.is_none() { own } else { c.full_leaf_mass(mm, x) };
            let theirs = crate::cover::leaf_part(theirs) * crate::life::living_kg(part[MATTER], mm[MATTER]);
            c.in_leaf[x] = crate::cover::cell::joined_in_leaf((c.in_leaf[x], own), (1.0, theirs));
            (0..NP).for_each(|q| c.mol[x][q] += part[q]);
        }
        c.e += s.heat;
        return (Landed::In, 0);
    }
    let mine = |x: usize| c.root[x] != NO_ROOT && c.patch[x] as usize == k;
    let full = (0..n).filter(|&x| mine(x)).count() >= cfg.variety;
    let empty = kin::empty(&c.root[..n]).filter(|_| !full);
    let (x, out, joined) = match (empty, arrival) {
        (Some(x), _) => (x, None, 0),
        (None, Arrival::Established) => match admit_room(c, ph, mm, n, (k, full), (&s.genes, kg)) {
            Some((big, small)) => (small, None, 1 << big),
            None => return (Landed::Refused, 0),
        },
        (None, Arrival::Placed(_)) => {
            let poorest = (0..n)
                .filter(|&x| mine(x) && c.net[x] < 0.0)
                .min_by(|&a, &b| c.net[a].total_cmp(&c.net[b]).then(c.built(mm, a).total_cmp(&c.built(mm, b))));
            if let Some(x) = poorest {
                (x, Some(c.mol[x]), 0)
            } else if let Some(x) = room(c, ph, mm, n, k) {
                (x, None, 0)
            } else {
                return (Landed::Refused, 0);
            }
        }
    };
    (c.patch[x], c.fell[x]) = (k as u8, 0.0);
    (c.mol[x], c.genes[x], c.root[x], c.full[x], c.net[x]) = (s.mol, s.genes, s.root, false, 0.0);
    c.in_leaf[x] = 1.0;
    (c.rooted[x], c.need[x]) = (rooted as f32, ph.root_least as f32);
    (c.line[x], c.stands[x], c.airless[x], c.drained[x], c.strip[x]) = (crate::cover::UNSET, share as f32, 0.0, 0.0, strip as f32);
    match stand {
        Some(g) => c.set_groups(x, &mut g.to_vec()),
        None => c.set_groups(x, &mut [Group { stem: crate::cover::cell::stem_kg(ph, mm, &s.mol), ..Group::new(plants, kg) }]),
    }
    c.e += s.heat;
    (out.map_or(Landed::In, Landed::Out), joined | (1 << x))
}

/// When the patch or cell is full, compare the arrival with its patch's residents and compare resident pairs that
/// can free a slot. Only two residents of the same patch can join, so at most `SLOTS * (SLOTS - 1) / 2` pairs are
/// compared. Keep the residents on an exact tie with the arrival. Equal resident costs keep slot order.
fn admit_room(
    c: &mut Cover,
    ph: &crate::Physics,
    mm: &[f64; NP],
    n: usize,
    (patch, full): (usize, bool),
    arrival: (&[f32; NG], f64),
) -> Option<(usize, usize)> {
    let built: [f64; SLOTS] = std::array::from_fn(|x| c.built(mm, x));
    let resident = |x: usize| (&c.genes[x], built[x]);
    let possible = |x: usize| c.root[x] != NO_ROOT && (!full || c.patch[x] as usize == patch);
    let cost = crate::cover::genes::niche_merge_cost;
    let mut least = (0..n)
        .filter(|&x| c.root[x] != NO_ROOT && c.patch[x] as usize == patch)
        .map(|x| cost(arrival, resident(x)))
        .fold(f64::INFINITY, f64::min);
    let mut pair = None;
    for a in (0..n).filter(|&x| possible(x)) {
        for z in (a + 1..n).filter(|&x| possible(x) && c.patch[x] == c.patch[a]) {
            let loss = cost(resident(a), resident(z));
            if loss < least {
                least = loss;
                pair = Some((a, z));
            }
        }
    }
    pair.map(|pair| join_residents(c, ph, mm, pair))
}

/// Room in patch `k` of cover `c` whose `n` slots in use hold cover that pays its way: the two of the patch nearest each
/// other by their niche genes (`niche_distance`), of any starting kind, join, the lighter into the heavier (`stand::join`): the
/// slots are a limit of the bookkeeping, and the two hold the same niche to within what it resolves; where the patch
/// holds fewer than two, the two nearest of another patch. Returns the slot it leaves empty (none where no patch holds
/// two).
pub(in crate::cover) fn room(c: &mut Cover, ph: &crate::Physics, mm: &[f64; NP], n: usize, k: usize) -> Option<usize> {
    let held = |x: usize| c.root[x] != NO_ROOT;
    let pair = kin::nearest(&c.genes[..n], crate::cover::niche_distance, |a, z| {
        held(a) && held(z) && c.patch[a] == c.patch[z] && c.patch[a] as usize == k
    });
    let (a, z) =
        pair.or_else(|| kin::nearest(&c.genes[..n], crate::cover::niche_distance, |a, z| held(a) && held(z) && c.patch[a] == c.patch[z]))?;
    Some(join_residents(c, ph, mm, (a, z)).1)
}

fn join_residents(c: &mut Cover, ph: &crate::Physics, mm: &[f64; NP], (a, z): (usize, usize)) -> (usize, usize) {
    let (big, small) = if c.built(mm, z) > c.built(mm, a) { (z, a) } else { (a, z) };
    crate::cover::stand::join(c, ph, mm, big, small);
    (big, small)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cover::FROST;
    use crate::Config;

    fn packet(root: u32, frost: f32, kg: f64) -> Seed {
        let mut genes = [0.0; NG];
        genes[FROST] = frost;
        let mut mol = [0.0; NP];
        mol[MATTER] = kg;
        Seed { to: 0, mol, genes, root, heat: 0.0 }
    }

    fn residents(variety: usize) -> (Config, Cover) {
        let cfg = Config { variety, ..Config::default() };
        let mut cover = Cover::default();
        for x in 0..variety {
            let seed = packet(x as u32, 250.0 + 5.0 * x as f32, 100.0);
            cover.root[x] = seed.root;
            cover.genes[x] = seed.genes;
            cover.mol[x] = seed.mol;
            cover.net[x] = -3.0;
            cover.set_groups(x, &mut [Group::new(10.0, seed.mol[MATTER])]);
        }
        (cfg, cover)
    }

    #[test]
    fn a_viable_arrival_can_wait_without_killing_a_resident() {
        for variety in [1, 2] {
            let (cfg, mut cover) = residents(variety);
            let before = cover.clone();
            let (landed, changed) = admit(&mut cover, &[1.0; NP], &packet(3, 285.0, 0.001), &cfg, (1.0, 0.0, 1.0), &mut [0.0; SLOTS], 0);
            assert!(matches!(landed, Landed::Refused));
            assert_eq!(changed, 0);
            assert_eq!(cover.root, before.root);
            assert_eq!(cover.mol, before.mol);
            assert_eq!(cover.plants, before.plants);
        }
    }

    #[test]
    fn a_distinct_arrival_compresses_nearby_residents_without_losing_material() {
        let (cfg, mut cover) = residents(2);
        let mm = [1.0; NP];
        let seed = packet(3, 285.0, 50.0);
        let (landed, changed) = admit(&mut cover, &mm, &seed, &cfg, (1.0, 0.0, 1.0), &mut [0.0; SLOTS], 0);
        assert!(matches!(landed, Landed::In));
        assert_eq!(changed, 0b11);
        assert_eq!(cover.root[..2], [0, 3]);
        assert_eq!(cover.genes[0][FROST], 252.5);
        assert_eq!(cover.built(&mm, 0), 200.0);
        assert_eq!(cover.built(&mm, 1), 50.0);
        assert_eq!(cover.count(0), 20.0);
        assert_eq!(cover.count(1), 50.0 / cfg.phys.seed_kg);
    }

    #[test]
    fn a_full_patch_makes_room_within_its_own_slots() {
        let (mut cfg, mut cover) = residents(4);
        cfg.variety = 2;
        (cover.patches[0].share, cover.patches[1].share) = (0.5, 0.5);
        cover.patch[2..4].fill(1);
        cover.genes[3][FROST] = cover.genes[2][FROST];
        let before = cover.clone();

        let (landed, changed) = admit(&mut cover, &[1.0; NP], &packet(4, 285.0, 50.0), &cfg, (1.0, 0.0, 1.0), &mut [0.0; SLOTS], 0);

        assert!(matches!(landed, Landed::In));
        assert_eq!(changed, 0b11);
        assert_eq!(cover.root[..4], [0, 4, 2, 3]);
        assert_eq!(cover.mol[2..4], before.mol[2..4]);
        assert_eq!(cover.plants[2..4], before.plants[2..4]);
        assert_eq!(cover.patch[..4], [0, 0, 1, 1]);
    }
}
