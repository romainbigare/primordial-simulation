//! Seeds (laws.md 3): what a slot sends out in its month lands, when every cell has had its month, in the cell it
//! goes to, cell by cell in the order made, and lies on its ground (`lying`); what establishes there takes hold in the
//! cover (`lodge`), joining slots of its kind or founding a slot of its own.

use super::budget::{held, DIED, PLACED, SEEDS};
use super::groups::Group;
use super::lying::LANDED;
use super::{built_kg, dec, distance, Cover, Parts, APART, FUEL, MATTER, NG, NO_ROOT, NP, STORE, WALLS};
use crate::chem::Chemistry;
use crate::life::kin;
use crate::store::{Class, Node};
use crate::World;

/// Seeds of one slot for cell `to`: mol of each part, their genes, their starting kind and their heat, J.
#[derive(Clone, Debug)]
pub struct Seed {
    pub to: u32,
    pub mol: [f64; NP],
    pub genes: [f32; NG],
    pub root: u32,
    pub heat: f64,
}

/// The whole lots the seeds of a slot's month go in: each lands at a point the dispersal kernel draws (`life::lot`). It
/// sets the noise of where the seeds land, not the mean: in expectation they land as the kernel says, at any size of cell.
pub(super) const LOTS: usize = 8;

/// A share of a slot's seeds that stays in its cell below this is the rounding of the shares of where they land: it
/// goes with the others.
const STAYS_LEAST: f64 = 1e-9;

/// Seeds of slot `x` (`mol` of each part, `heat` J, `genes`) shared out over the cells they land in, `lands` (cell,
/// share; the lots of `life::lot`), what stays in cell `i` last: each part as a packet of its own (`Seed`), the last taking
/// what the others leave of each part and of the heat, so they hold all of it exactly.
pub(super) fn send(c: &mut Cover, x: usize, (mol, heat): ([f64; NP], f64), genes: [f32; NG], (i, mut lands): (usize, Vec<(usize, f64)>)) {
    let stays = 1.0 - lands.iter().map(|l| l.1).sum::<f64>();
    if stays > STAYS_LEAST || lands.is_empty() {
        lands.push((i, stays));
    }
    let (mut left, mut warm, last) = (mol, heat, lands.len() - 1);
    for (k, &(j, share)) in lands.iter().enumerate() {
        let part: [f64; NP] = std::array::from_fn(|q| if k == last { left[q] } else { (mol[q] * share).min(left[q]) });
        let h = if k == last { warm } else { (heat * share).min(warm) };
        (0..NP).for_each(|q| left[q] -= part[q]);
        warm -= h;
        c.seeds.push(Seed { to: j as u32, mol: part, genes, root: c.root[x], heat: h });
    }
}

/// Land the seeds of every cell's last month (`Cover::seeds`), cell by cell in the order made: they lie on the ground of
/// the cell they reach (`Lying::lodge`) with their heat. The potential energy of the life that left a cell's head and
/// came to it is booked once for each cell and way (`store::life_sent`).
pub fn land(w: &mut World) {
    let Some(p) = Parts::of(&w.chem) else { return };
    let mm = p.mm(&w.chem);
    let mut sent = vec![[0.0; 2]; w.life.cells.len()];
    let e = p.content(&w.chem);
    for from in 0..w.life.cells.len() {
        for s in std::mem::take(&mut w.life.cells[from].cover.seeds) {
            let i = s.to as usize;
            let kg: f64 = (0..NP).map(|q| s.mol[q] * mm[q]).sum();
            (sent[from][0], sent[i][1]) = (sent[from][0] + kg, sent[i][1] + kg);
            w.counts.cover_budget[SEEDS] += held(&e, &s.mol);
            w.counts.seeds[LANDED] += kg;
            let c = &mut w.life.cells[i].cover;
            c.lying.lodge(&mm, &s, w.cfg.phys.alike);
            c.e += s.heat;
        }
    }
    crate::store::life_sent(w, sent.into_iter().enumerate().filter(|x| x.1 != [0.0; 2]));
}

/// Where seeds went (`lodge`): into the cell's cover; into a slot in deficit, whose amounts (mol of each part) die; or
/// nowhere, the cell's one slot held by a stand of another kind that pays its way (they stay as seeds).
pub enum Landed {
    In,
    Out([f64; NP]),
    Refused,
}

/// Seeds `s` lodge in patch `k` of cover `c` on the share `share` of the patch's ground (of its cell's ground of `area`
/// m², `cover::ground`) their kind stands on (`cover::footing` of the ground it may hold), the share `strip` of them in
/// its land's saturated strips (`Footing::strip`), of a world of settings `cfg`, with their heat and their store, as
/// seedlings (one per `seed_kg`) or, given `stand`, as the plants placed by an edit (`place`, `place_grown`): into
/// the most alike slot of their starting kind in the patch within `APART` × `alike` steps (`distance`), the genes and
/// the share in the strips the mean by built cover, the plants each slot took in added to `recruits` (where they take
/// ground below its line, `soak::lowered`); else they found a slot of their own (its line `UNSET`) among the slots the
/// cell uses (`Cover::slots`), its rooted share `rooted` of the cell, found at the least root need (`Cover::rooted`,
/// `stand::rooted_in`; its first roots are shallow), the patch holding at most `Config::variety`: an empty one; else the patch's one in
/// deficit (`Cover::net` below zero, the worst first), whose cover dies; else the two slots nearest each other by their
/// genes join (`room`) and they found the slot it frees; a world whose cells hold one kind (`Config::variety` 1) has no
/// two to join, and the seeds do not take hold (`Landed::Refused`). A holder that pays its way never gives up its slot.
pub fn lodge(
    c: &mut Cover,
    mm: &[f64; NP],
    (s, stand): (&Seed, Option<&[Group]>),
    cfg: &crate::Config,
    (_area, share, strip, rooted): (f64, f64, f64, f64),
    recruits: &mut [f64; super::SLOTS],
    k: usize,
) -> Landed {
    lodge_at(c, mm, (s, stand), cfg, (share, strip, rooted), recruits, k).0
}

/// Lodge an established packet or placed stand, returning the new slot if it founds one.
pub(super) fn lodge_at(
    c: &mut Cover,
    mm: &[f64; NP],
    (s, stand): (&Seed, Option<&[Group]>),
    cfg: &crate::Config,
    (share, strip, rooted): (f64, f64, f64),
    recruits: &mut [f64; super::SLOTS],
    k: usize,
) -> (Landed, Option<usize>) {
    let (ph, n) = (&cfg.phys, c.slots(cfg.variety));
    let kg = built_kg(mm, &s.mol);
    let plants = stand.map_or_else(|| kg / ph.seed_kg, |g| g.iter().map(|g| g.n).sum());
    let (mut kin, mut n_kin) = ([0; super::SLOTS], 0);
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
                Some(g) => c.take_in(mm, x, g, f),
                None => c.recruit(mm, x, (plants * f, built_kg(mm, &part))),
            }
            recruits[x] += plants * f;
            let new = (kg * f / (kg * f + c.built(mm, x)).max(1e-300)) as f32;
            (0..NG).for_each(|g| c.genes[x][g] += new * (s.genes[g] - c.genes[x][g]));
            c.strip[x] += new * (strip as f32 - c.strip[x]);
            // Seeds are in full leaf: the slot's share of full leaves is the mean with theirs by the mass of leaves each holds in full leaf.
            let theirs = if stand.is_none() { &s.genes } else { &c.genes[x] };
            let own = if stand.is_none() { own } else { c.full_leaf_mass(mm, x) };
            let theirs = super::leaf_part(theirs) * crate::life::living_kg(part[MATTER], mm[MATTER]);
            c.in_leaf[x] = super::cell::joined_in_leaf((c.in_leaf[x], own), (1.0, theirs));
            (0..NP).for_each(|q| c.mol[x][q] += part[q]);
        }
        c.e += s.heat;
        return (Landed::In, None);
    }
    let mine = |x: usize| c.root[x] != NO_ROOT && c.patch[x] as usize == k;
    let poorest = (0..n)
        .filter(|&x| mine(x) && c.net[x] < 0.0)
        .min_by(|&a, &b| c.net[a].total_cmp(&c.net[b]).then(c.built(mm, a).total_cmp(&c.built(mm, b))));
    let empty = kin::empty(&c.root[..n]).filter(|_| (0..n).filter(|&x| mine(x)).count() < cfg.variety);
    let (x, out) = match (empty, poorest) {
        (Some(x), _) => (x, None),
        (None, Some(x)) => (x, Some(c.mol[x])),
        (None, None) => match room(c, mm, n, k) {
            Some(x) => (x, None),
            None => return (Landed::Refused, None),
        },
    };
    (c.patch[x], c.fell[x]) = (k as u8, 0.0);
    (c.mol[x], c.genes[x], c.root[x], c.full[x], c.net[x]) = (s.mol, s.genes, s.root, false, 0.0);
    c.in_leaf[x] = 1.0;
    (c.rooted[x], c.need[x]) = (rooted as f32, ph.root_least as f32);
    (c.line[x], c.stands[x], c.airless[x], c.drained[x], c.strip[x]) = (super::UNSET, share as f32, 0.0, 0.0, strip as f32);
    match stand {
        Some(g) => c.set_groups(x, &mut g.to_vec()),
        None => c.found(x, plants),
    }
    c.e += s.heat;
    (out.map_or(Landed::In, Landed::Out), Some(x))
}

/// The lines of the slots of cover `c` of cell `i`, its land meeting their roots as `soak`, after seeds of `kg` of
/// built cover took hold in them as `recruits` plants (`lodge`), on `aired` m² of its ground their kind stands on: each
/// falls as its seedlings take its ground below it where their roots get the oxidising gas (`Footing::free`,
/// `soak::lowered`), as dense on its patch's ground as their count over the patch's share is on the cell's.
pub(super) fn lines(
    w: &World,
    c: &Cover,
    i: usize,
    soak: &super::Soak,
    (recruits, kg): (&[f64; super::SLOTS], f64),
    aired: f64,
) -> [f32; super::SLOTS] {
    let n: f64 = recruits.iter().sum();
    let lower = |x: usize| {
        let free = super::footing(w, i, &c.genes[x], w.cfg.phys.root_least, soak, Some((c.line[x] as f64, c.strip[x] as f64))).free;
        super::soak::lowered(w, i, c.line[x] as f64, (recruits[x] / c.patch_share(x), kg / n), (aired, free)) as f32
    };
    std::array::from_fn(|x| if recruits[x] > 0.0 { lower(x) } else { c.line[x] })
}

/// Room in patch `k` of cover `c` whose `n` slots in use hold cover that pays its way: the two of the patch nearest each
/// other by their niche genes (`niche_distance`), of any starting kind, join, the lighter into the heavier (`stand::join`): the
/// slots are a limit of the bookkeeping, and the two hold the same niche to within what it resolves; where the patch
/// holds fewer than two, the two nearest of another patch. Returns the slot it leaves empty (none where no patch holds
/// two).
pub(super) fn room(c: &mut Cover, mm: &[f64; NP], n: usize, k: usize) -> Option<usize> {
    let held = |x: usize| c.root[x] != NO_ROOT;
    let pair = kin::nearest(&c.genes[..n], super::niche_distance, |a, z| {
        held(a) && held(z) && c.patch[a] == c.patch[z] && c.patch[a] as usize == k
    });
    let (a, z) =
        pair.or_else(|| kin::nearest(&c.genes[..n], super::niche_distance, |a, z| held(a) && held(z) && c.patch[a] == c.patch[z]))?;
    let (big, small) = if c.built(mm, z) > c.built(mm, a) { (z, a) } else { (a, z) };
    super::stand::join(c, mm, big, small);
    Some(small)
}

/// An edit: `kg` per m² of the ground its kind stands on in patch `k` of cell `i` (`cover::footing` at the
/// least root need, of the patch's share of the cell's ground, `cover::ground`) of cover of genes `genes` and
/// starting kind `root` placed as seedlings (`sown`), as seeds lodge (`put`). False if `kg` is not a mass above 0,
/// the chemistry has no cover, the cell no such patch, or its kind no ground or no room there (nothing is placed then).
pub fn place(w: &mut World, i: usize, k: usize, genes: [f32; NG], root: u32, kg: f64) -> bool {
    place_at_density(w, (i, k), genes, root, kg, None)
}

/// Built kg per m² of a placement of `kg` per m² with these genes, or zero for invalid mass or non-finite genes.
pub fn founding_density(genes: &[f32; NG], kg: f64) -> f64 {
    if kg > 0.0 && kg.is_finite() && genes.iter().all(|g| g.is_finite()) {
        without_fuel(kg, dec(genes[STORE]))
    } else {
        0.0
    }
}

/// Built cover in `kg` of cover and fuel at `store` kg of fuel per kg of built cover.
fn without_fuel(kg: f64, store: f64) -> f64 {
    kg / (1.0 + store)
}

/// Place one kind at its own dose `kg` per m² and footing, with plant size set by the total built `density` of the
/// kinds placed together, including its own (`founding_density`). False as `place` or for invalid density.
pub fn place_mixed(w: &mut World, i: usize, k: usize, genes: [f32; NG], root: u32, kg: f64, density: f64) -> bool {
    let own = founding_density(&genes, kg);
    own > 0.0
        && density.is_finite()
        && density >= own
        && root != NO_ROOT
        && place_at_density(w, (i, k), genes, root, kg, (density > own).then_some(density))
}

fn place_at_density(w: &mut World, (i, k): (usize, usize), genes: [f32; NG], root: u32, kg: f64, density: Option<f64>) -> bool {
    if !(kg > 0.0 && kg.is_finite()) {
        return false;
    }
    put(w, (i, k), genes, |w, parts, area| {
        let ph = &w.cfg.phys;
        let (s, mass) = sown_at_density(&w.chem, ph, parts, (i, area, w.t_ground_last(i)), genes, root, (kg, density));
        let built = built_kg(parts.1, &s.mol);
        let n = density.map_or_else(|| super::stand::founded(ph, built, area), |_| built / mass);
        let valid = n > 0.0 && n.is_finite() && s.heat.is_finite() && s.mol.iter().all(|m| *m >= 0.0 && m.is_finite());
        valid.then(|| (s, vec![Group::founding(n, built, ph.seed_kg)]))
    })
}

/// An edit: the grown stand `g` placed in patch `k` of cell `i` on the ground its kind stands on there (as `place`):
/// its amounts and its plants per m² (`Grown`), at the cell's ground temperature, as seeds lodge (`put`). False as
/// `place`.
pub fn place_grown(w: &mut World, i: usize, k: usize, g: &super::Grown) -> bool {
    put(w, (i, k), g.genes, |w, (p, _), area| {
        let mol: [f64; NP] = std::array::from_fn(|q| g.mol[q] * area);
        let heat = w.chem.heat_cap(&p.sub, &mol) * w.t_ground_last(i);
        let stand = g.groups.iter().map(|x| x.scaled(area)).collect();
        Some((Seed { to: i as u32, mol, genes: g.genes, root: g.root, heat }, stand))
    })
}

/// Cover placed in patch `k` of cell `i`, its kind of genes `genes`: `made` gives it for the ground its kind stands on
/// there, m² (its parts and groups of plants); it lodges as seeds do (`lodge`),
/// booked from the outside node (`World::cross`), a slot in deficit it takes dying to the ground. False as `place`.
fn put(
    w: &mut World,
    (i, k): (usize, usize),
    genes: [f32; NG],
    made: impl FnOnce(&World, (&Parts, &[f64; NP]), f64) -> Option<(Seed, Vec<Group>)>,
) -> bool {
    let Some(p) = Parts::of(&w.chem) else { return false };
    let Some(c) = w.life.cells.get(i).map(|cell| &cell.cover).filter(|c| k < c.patch_count()) else { return false };
    let (mm, cell) = (p.mm(&w.chem), super::ground(w, i));
    let soak = super::soak(w, &p, i, w.g(p.liquid, i)).1;
    let foot = super::footing(w, i, &genes, w.cfg.phys.root_least, &soak, None);
    let area = cell * c.patches[k].share * foot.share;
    if !(area > 0.0 && area.is_finite()) {
        return false;
    }
    let Some((s, stand)) = made(w, (&p, &mm), area) else { return false };
    w.life.cells[i].cover.follow_wet(soak.saturated);
    let (mol, heat) = (s.mol, s.heat);
    let mut recruits = [0.0; super::SLOTS];
    let rooted = super::stand::rooted_in(w, i, w.cfg.phys.root_least);
    let c = &mut w.life.cells[i].cover;
    let was = c.temp(&w.chem, &p);
    let landed = lodge(c, &mm, (&s, Some(&stand)), &w.cfg, (cell, foot.share, foot.strip, rooted), &mut recruits, k);
    let to = lines(w, &w.life.cells[i].cover, i, &soak, (&recruits, built_kg(&mm, &mol)), cell * foot.share);
    let c = &mut w.life.cells[i].cover;
    c.line = to;
    match landed {
        Landed::Refused => return false,
        Landed::In => {}
        // The slot in deficit it took goes to the ground as remains, with its heat.
        Landed::Out(m) => {
            w.counts.cover_budget[DIED] -= held(&p.content(&w.chem), &m);
            let q = (w.chem.heat_cap(&p.sub, &m) * was).min(c.e);
            c.e -= q;
            crate::contract::died_at(w, i, (0..NP).map(|x| (p.sub[x], m[x])), q);
        }
    }
    w.counts.cover_budget[PLACED] += held(&p.content(&w.chem), &mol);
    // (The cover's side is its own: the store books the outside node's.)
    w.cross((crate::store::Boundary::Outside, Node::new(Class::Life, i)), (0..NP).map(|q| (p.sub[q], mol[q])), heat);
    w.life.cells[i].cover.mark = w.light[i];
    true
}

/// The plants of the slot of starting kind `root` in cell `i` become `groups`, each its plants (a real count) and its
/// built cover, kg, as the laws order and fuse them (`Cover::set_groups`): a stand of several sizes set by hand, as the
/// test card sets one. Its amounts stay. False where the cell holds no slot of that kind.
pub fn set_plants(w: &mut World, i: usize, root: u32, groups: &[(f64, f64)]) -> bool {
    let c = &mut w.life.cells[i].cover;
    let Some(x) = c.held().find(|&x| c.root[x] == root) else { return false };
    let mut g: Vec<Group> = groups.iter().map(|&(n, kg)| Group::new(n, kg)).collect();
    c.set_groups(x, &mut g);
    true
}

/// `kg` per m² of cover of genes `genes` and starting kind `root` as seeds for cell `i` of `area` m² at `t` K: its
/// built cover at the share of stems a plant of its mass builds (the plants it founds, `super::stand::founded` and
/// `super::stand::walled`) and the walls of its leaves (`super::leaf_per_matter`), its fuel at its `STORE` gene, with
/// its heat.
pub fn sown(
    chem: &Chemistry,
    ph: &crate::Physics,
    p: &Parts,
    (i, area, t): (usize, f64, f64),
    genes: [f32; NG],
    root: u32,
    kg: f64,
) -> Seed {
    sown_at_density(chem, ph, (p, &p.mm(chem)), (i, area, t), genes, root, (kg, None)).0
}

fn sown_at_density(
    chem: &Chemistry,
    ph: &crate::Physics,
    (p, mm): (&Parts, &[f64; NP]),
    (i, area, t): (usize, f64, f64),
    genes: [f32; NG],
    root: u32,
    (kg, density): (f64, Option<f64>),
) -> (Seed, f64) {
    let store = dec(genes[STORE]);
    let built = without_fuel(kg * area, store);
    let mass = density.map_or_else(|| built / super::stand::founded(ph, built, area), |d| super::stand::founding_mass(ph, d));
    let walls = dec(genes[WALLS]) * super::stand::walled(ph, mass) + super::leaf_per_matter(ph);
    let shares = super::built_shares(&genes, walls);
    // (Its walls as `walls` kg a kg of its body matter.)
    let mol: [f64; NP] = std::array::from_fn(|q| match q {
        FUEL => built * store / mm[FUEL],
        super::WALL => built * shares[super::MATTER] * walls / mm[q],
        _ => built * shares[q] / mm[q],
    });
    let heat = chem.heat_cap(&p.sub, &mol) * t;
    (Seed { to: i as u32, mol, genes, root, heat }, mass)
}
