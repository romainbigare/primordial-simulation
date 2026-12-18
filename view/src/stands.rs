//! The cover of a cell as a viewer draws it (laws.md 3, docs/tape.md): each of its slots, and of each its plants. The
//! model holds each slot's mass, its plants by size group (`cover::Sizes`), the loose ground their roots need and the
//! share of the cell that holds them; a plant's height and its stem come from the cover's own law (`cover::height`,
//! `cover::stem`: the buckling limit, McMahon 1973), and the horizontal crown projection from the cover's canopy law.

use crate::layout::words;
use pcore::cover::{self, dec, Cover, Parts, FROST, FUEL, GROUPS, MOIST, NP, SEED, STORE, WALLS};
use pcore::{edit, Physics, World};
use tape::per_land;

words! {
    /// The numbers of a kind's row before its groups, by the names the page reads them under (`TABLE_KIND`, `row`).
    KindWord { root, kg, stem, perM2, height, width, cover, crown, wood, leaf, pigment, moist, frost, fuel, act, frozen, fell, inLeaf, seed, rooted, need, walls, slot, patch }
}
words! {
    /// The numbers of a group of plants in a kind's row (`TABLE_GROUP`).
    GroupWord { perM2, height, closed, width, bound }
}
words! {
    /// The numbers of a kind's row after its groups: where it stands under the liquid, and how dense on its land's
    /// saturated strips and on its drier rest (`dense`) (`TABLE_TAIL`).
    TailWord { deep, wet, strips, rest }
}

/// Numbers a kind holds in a square's row (`row`): `KIND_HEAD`, then `GROUP_ROW` for each of its groups of plants, then
/// `KIND_TAIL`.
pub const KIND_ROW: usize = KIND_HEAD + GROUPS * GROUP_ROW + KIND_TAIL;
/// The numbers of a kind's row before its groups.
const KIND_HEAD: usize = KindWord::NAMES.len();
/// The numbers of a group of plants in a kind's row.
const GROUP_ROW: usize = GroupWord::NAMES.len();
/// The numbers of a kind's row after its groups.
const KIND_TAIL: usize = TailWord::NAMES.len();
/// Where a kind's row after its groups starts.
pub const KIND_TAIL_AT: usize = KIND_ROW - KIND_TAIL;

/// The plants of a stand: how many a m², each one's mass, kg, height, stem's width and crown's width, m, the share of
/// the ground the crowns cover, and how closed one crown is (the light it stops, as the cover's light law: 1 - e^-leaf
/// area, `math::shade`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Plants {
    pub per_m2: f64,
    pub mass: f64,
    pub height: f64,
    pub stem: f64,
    pub width: f64,
    pub cover: f64,
    pub crown: f64,
}

/// The plants of a stand of `kg` built cover, `leaf` capture area and `per_m2` plants per m² of its cell, standing on
/// the share `rooted` of it, of which `walls` is the share its walls make, of walls of density `rho` kg/m³. A kind
/// stands on the share of its cell that holds its roots alone, its capture area a layer of leaf / rooted there (laws.md
/// 3): its crowns cover of that ground the share whose light the layer stops, 1 - e^-(leaf / rooted), the cover's
/// own light law (`math::shade`), so a stand the law holds closed to the light is drawn closed; they stand in patches
/// where they close, each plant's crown the ground it holds there; its stem and height are the cover's law for a plant
/// of its mass (`cover::stem`, `cover::height`). Plants with no capture area still stand, bare: their crowns cover no
/// ground, of no width and not closed (the limit of a crown as its leaves fall to none), so a viewer draws them by their
/// stems as it draws a crown that has shed its leaves.
pub fn plants(ph: &Physics, (kg, leaf, per_m2): (f64, f64, f64), rooted: f64, walls: f64, rho: f64) -> Plants {
    if kg <= 0.0 || per_m2 <= 0.0 || rooted <= 0.0 {
        return Plants::default();
    }
    let mass = kg / per_m2;
    let (stem, height) = (cover::stem(ph, mass, walls, rho), cover::height(ph, mass, walls, rho));
    if leaf <= 0.0 {
        return Plants { per_m2, mass, height, stem, ..Plants::default() };
    }
    let cover = -rooted * (-leaf / rooted).exp_m1();
    let inside = per_m2 / cover;
    let width = (1.0 / (std::f64::consts::FRAC_PI_4 * inside)).sqrt();
    Plants { per_m2, mass, height, stem, width, cover, crown: -(-leaf / cover).exp_m1() }
}

/// How dense a slot's plants stand on its land's saturated strips and on its drier rest, over their mean on its land,
/// [strips, rest]: of its plants on its land the share `strip` stand on the strips (`Cover::strip`, moved to that share), which are the share
/// `saturated` of the land (`WetGround::share`, as the month's start found it). The law knows no other place in a land:
/// these are its split, and their mean over the land is 1.
fn dense(strip: f64, saturated: f64) -> [f64; 2] {
    if saturated <= 0.0 {
        [0.0, 1.0]
    } else if saturated >= 1.0 {
        [1.0, 0.0]
    } else {
        [strip / saturated, (1.0 - strip) / (1.0 - saturated)]
    }
}

/// What a slot's row reads of its cell `i`: the height of its liquid's level over its lowest ground, m
/// (`flow::levels`), what its cover's slots ran at in its last month (`Counters::ran_month`; none before its first),
/// the share of its land saturated (`WetGround::share`; none where the month's start found no wet ground), the density
/// of its walls, kg/m³, its area, m², the stress its walls' solid breaks at, Pa, and the density of the world's liquid,
/// kg/m³, that a flood runs in.
struct Ground<'a> {
    level: f64,
    ran: Option<&'a [cover::Ran; cover::SLOTS]>,
    saturated: f64,
    rho: f64,
    area: f64,
    rupture: f64,
    liquid: f64,
}

/// The numbers a viewer draws slot `x` of cover `c` of world `w` from, `KIND_ROW` of them, on the ground of its cell `g`
/// it stands on (each per m² of that ground: its patch's share of the cell, `Cover::patch_share`, and of that its share
/// `Cover::stands`: its land, and its ground under the liquid where its roots work, `cover::footing`): its starting kind; its built cover,
/// kg/m²; its large plants (`plants` of its large group, `cover::Sizes::large`, with that group's built cover and capture
/// area): the stem's width, m, how many a m², height and crown's width, m, the share of the ground they cover, how
/// closed a crown is; its walls' share; its capture
/// area per kg of living cover in full leaf, log10 m²/kg (`cover::leaf_area`); its light capacity per m² of capture area, log10 mol/m²/s (more
/// pigment per area); its moisture gene (`MOIST`) and frost gene, K (`FROST`); its fuel over its reserve (`STORE`); its
/// activity there, the share of it frozen and the share of its leaves (capture area) it lost to the cold and the season in its cell's last month, as the law used them (`cover::Ran`; a slot that
/// has not run since it took hold, its `Cover::need` not found yet, is active and not frozen); the share of what it builds
/// that goes to seeds (`SEED`); the share of the ground it stands on whose loose ground holds its plants (`Cover::rooted`, a share of the
/// ground its cover lives on) and the loose ground their roots need, m (`Cover::need`; all of the land and 0 for a slot
/// whose need is not found yet: seeds that landed since its cell's last month); and its walls gene, log10 kg of walls
/// per kg of matter (`WALLS`), by which a viewer knows a woody kind while its plants are young; its slot, which it
/// keeps while it lives (a slot that joins another is gone, the other keeps its own), so a viewer tells two slots of
/// one starting kind apart from month to month; and the patch of its cell's cover it stands in (`Cover::patch`), whose
/// ground a viewer draws it on (`inside::patch_ground`). Then of each of its
/// groups, the large plants first (empty groups last, all 0): how many a m², and a plant's height and
/// full-leaf crown's width, m, and how closed it is (`cover::crown_projection`); and the most of min(h, H)² u²
/// its stems bear in the world's liquid, m⁴/s²
/// (`edit::bound`: a flood whose `edit::reach` passes it breaks them, `World::press`; infinite for plants no taller than
/// `Physics::surface_m`, which bend under the flow). Then where it stands: how deep under its cell's level its line lies, m
/// (`Cover::line`: it stands on the ground above it, on land and under the liquid as deep as that; plants do not move,
/// so as the level rises by a metre this deepens by a metre, and a viewer draws them on the same ground; 0 before its
/// line is found), and the share of its ground that lies under the liquid in its last month (`cover::Ran`). Then how
/// dense its plants stand on its land's saturated strips and on its drier rest, over their mean on its land (`dense`).
fn row(w: &World, c: &Cover, mm: &[f64; NP], x: usize, g: &Ground) -> [f64; KIND_ROW] {
    let ph = &w.cfg.phys;
    let (built, genes) = (c.built(mm, x), c.genes[x]);
    let (rooted, need) = if c.need[x] > 0.0 { (c.rooted[x] as f64, c.need[x]) } else { (1.0, 0.0) };
    let per_ground = |v: f64| per_land(v / g.area, c.patch_share(x) * c.stands[x] as f64);
    let ran = g.ran.filter(|_| c.need[x] > 0.0).map_or(cover::Ran { act: 1.0, ..Default::default() }, |r| r[x]);
    let s = c.sizes(ph, mm, x);
    let leaf = c.leaf(mm, x);
    let group = |k: usize| {
        plants(ph, (per_ground(s.mass[k] * s.count[k]), per_ground(leaf * s.leaf[k]), per_ground(s.count[k])), rooted, s.walls[k], g.rho)
    };
    let p = group(s.large());
    let reserve = dec(genes[STORE]) * built;
    let gene = |k: usize| genes[k] as f64;
    let area = cover::leaf_area(&genes).log10();
    let mut out = [0.0; KIND_ROW];
    let head: [(KindWord, f64); KIND_HEAD] = [
        (KindWord::root, c.root[x] as f64),
        (KindWord::kg, per_ground(built)),
        (KindWord::stem, p.stem),
        (KindWord::perM2, p.per_m2),
        (KindWord::height, p.height),
        (KindWord::width, p.width),
        (KindWord::cover, p.cover),
        (KindWord::crown, p.crown),
        (KindWord::wood, c.walls(ph, mm, x) / built.max(1e-300)),
        (KindWord::leaf, area),
        (KindWord::pigment, cover::capacity(ph, &genes).log10() + gene(MOIST) - area),
        (KindWord::moist, gene(MOIST)),
        (KindWord::frost, gene(FROST)),
        (KindWord::fuel, c.mol[x][FUEL] * mm[FUEL] / reserve.max(1e-300)),
        (KindWord::act, ran.act as f64),
        (KindWord::frozen, ran.frozen as f64),
        (KindWord::fell, ran.fell as f64),
        (KindWord::inLeaf, c.in_leaf[x] as f64),
        (KindWord::seed, gene(SEED)),
        (KindWord::rooted, rooted),
        (KindWord::need, need as f64),
        (KindWord::walls, gene(WALLS)),
        (KindWord::slot, x as f64),
        (KindWord::patch, c.patch[x] as f64),
    ];
    head.into_iter().for_each(|(word, v)| out[usize::from(word)] = v);
    // (A flood breaks a stem of a group taller than `surface_m` where its reach passes the group's bound; a lower one
    // bends under the flow and stands again, `cover::broken`: no flow breaks it.)
    let bound = |k: usize| match s.height(ph, g.rho, k) > ph.surface_m {
        true => edit::bound(ph, g.rupture, g.liquid, s.stem(ph, g.rho, k), s.mass[k] * s.walls[k]),
        false => f64::INFINITY,
    };
    let mut order: [usize; cover::GROUPS] = std::array::from_fn(|k| k);
    order[..s.held].sort_by(|&a, &b| s.stem_mass(b).total_cmp(&s.stem_mass(a)).then(b.cmp(&a)));
    let full = c.full_leaf(mm, x);
    for (&k, at) in order[..s.held].iter().zip((KIND_HEAD..KIND_ROW).step_by(GROUP_ROW)) {
        let count = per_ground(s.count[k]);
        let height = s.height(ph, g.rho, k);
        let capture = per_ground(full * s.leaf[k]);
        let crown = cover::crown_projection(ph, height, capture, per_ground(s.footprint(ph, k)), rooted);
        let width = (crown / (std::f64::consts::FRAC_PI_4 * count).max(1e-300)).sqrt();
        let closed = -(-capture / crown.max(1e-300)).exp_m1();
        let group: [(GroupWord, f64); GROUP_ROW] = [
            (GroupWord::perM2, count),
            (GroupWord::height, height),
            (GroupWord::closed, closed),
            (GroupWord::width, width),
            (GroupWord::bound, bound(k)),
        ];
        group.into_iter().for_each(|(word, v)| out[at + usize::from(word)] = v);
    }
    let deep = if c.line[x] >= 0.0 { g.level - c.line[x] as f64 } else { 0.0 };
    // (Its plants keep their ground as the share saturated moves under them since its last month, `Cover::wet`: an edit
    // that wets the land finds it anew, `cover::strips_moved`. The share is held as the cover holds it, so a month that
    // found the same moves none.)
    let strip = cover::strips_moved(c.strip[x] as f64, c.wet as f64, g.saturated as f32 as f64);
    let [strips, rest] = dense(strip, g.saturated);
    let tail: [(TailWord, f64); KIND_TAIL] =
        [(TailWord::deep, deep), (TailWord::wet, ran.wet as f64), (TailWord::strips, strips), (TailWord::rest, rest)];
    tail.into_iter().for_each(|(word, v)| out[KIND_TAIL_AT + usize::from(word)] = v);
    out
}

words! {
    /// The numbers of the place of a patch (`places`): its point, x and y, its reach, its level, and the way a flood's
    /// surface rose over the ground, east and south (`TABLE_PLACE`).
    PlaceWord { x, y, reach, level, tiltEast, tiltSouth }
}
/// The numbers of the place of a patch.
const PLACE: usize = PlaceWord::NAMES.len();
/// Numbers of the places of a cell's patches (`places`): `PLACE` for each patch past the first.
pub const PLACE_ROW: usize = PLACE * (cover::PATCHES - 1);
/// The level of a patch no flood made (`places`), m: under all ground, so it holds none by its level.
pub const NOT_LOW_M: f64 = -1e4;

/// Where the patches of the cover of cell `i` of `w` past the first lie (`inside::patch_ground`), in squares from the
/// map's north-west corner, the ground the edit that made each touched (`Patch::foot`): of each its point, x and y (the
/// point of the ground its edit touched, which may lie outside the cell; else its sample's), its reach (all 0 for a
/// patch not in use), and of a flood's the height its ground lies under over the flood's surface, m (`PatchGround::level`;
/// `NOT_LOW_M` for the others) and the way that surface rose over the ground, m a m east and south (`PatchGround::tilt`;
/// 0 for the others). A viewer draws a point of the cell in the first of them whose reach holds it and, of a flood's,
/// whose ground lies under that height over the surface, else in the first patch: the ground the samples give, its edge
/// drawn smooth between them.
pub fn places(w: &World, i: usize) -> [f64; PLACE_ROW] {
    let g = pcore::inside::patch_ground(w, i);
    let mut out = [0.0; PLACE_ROW];
    for (k, &([x, y], reach)) in g.reach.iter().enumerate().skip(1).filter(|(_, p)| p.1 > 0.0) {
        let level = g.level[k].unwrap_or(NOT_LOW_M);
        let place: [(PlaceWord, f64); PLACE] = [
            (PlaceWord::x, g.bounds[0] + x / w.map.side),
            (PlaceWord::y, g.bounds[1] + y / w.map.side),
            (PlaceWord::reach, reach / w.map.side),
            (PlaceWord::level, level),
            (PlaceWord::tiltEast, g.tilt[k][0]),
            (PlaceWord::tiltSouth, g.tilt[k][1]),
        ];
        place.into_iter().for_each(|(word, v)| out[PLACE * (k - 1) + usize::from(word)] = v);
    }
    out
}

words! {
    /// The blocks of the numbers of the dead walls on a cell's patches (`dead`), a number for each patch in each, by the names
    /// the page reads them under (`TABLE_DEAD`).
    DeadWord { walls, height, years, lieEast, lieSouth }
}

/// Numbers of the dead walls on a cell's patches (`dead`): `DeadWord` for each patch.
pub const DEAD_ROW: usize = DeadWord::NAMES.len() * cover::PATCHES;

/// Of each patch of the cover of cell `i` of `w`, the dead walls flames, floods and blasts left on it, kg a m² of its
/// own land; then of each the height they stood to, m (`flame::snag_of_patches`); then of each the years since they
/// died (`Patch::snag_age`); then of each how they lie (`Patch::lie`), east, then south: the mean of a unit vector
/// along each trunk a blast felled, foot to top, none for one standing (its length the share lying, its way the way
/// they point, away from the blast). 0 for a patch not in use. A viewer draws the dead trees of a patch on its ground,
/// as tall as they stood, broken down by the years, that share of them lying along that way.
pub fn dead(w: &World, i: usize) -> [f64; DEAD_ROW] {
    let (d, c, n) = (pcore::flame::snag_of_patches(w, i), w.life.cover(i), cover::PATCHES);
    std::array::from_fn(|k| match DeadWord::ALL[k / n] {
        DeadWord::walls => d[k % n].0,
        DeadWord::height => d[k % n].1,
        DeadWord::years => c.patches[k % n].snag_age as f64,
        DeadWord::lieEast => c.patches[k % n].lie[0] as f64,
        DeadWord::lieSouth => c.patches[k % n].lie[1] as f64,
    })
}

/// The kinds a square holds in the rows of world `w` (`rows`): the slots its world uses in a cell of one patch
/// (`Config::variety`), or as many as the cell that holds the most (a cell of patches uses up to `cover::SLOTS`).
pub fn kinds(w: &World) -> usize {
    (0..w.mesh.cells().n()).map(|i| standing(w.life.cover(i)).count()).fold(w.cfg.variety, usize::max)
}

/// The slots of cover `c` that stand on any of its cell's ground.
fn standing(c: &Cover) -> impl Iterator<Item = usize> + '_ {
    c.held().filter(|&x| c.stands[x] > 0.0)
}

/// The kinds of cell `i` of `w`, a row of `KIND_ROW` numbers (`row`) for each of `kinds` slots (`kinds`): its slots
/// that stand on any of its ground, the heaviest first; an empty kind is all 0 with its starting kind -1. Its
/// liquid's level stands `level` m over its lowest ground (`flow::levels`, which a frame finds for all cells at once;
/// 0 before Flow first built its state).
pub fn rows(w: &World, i: usize, level: f64, kinds: usize) -> Vec<f64> {
    let mut out = vec![0.0; kinds * KIND_ROW];
    out.iter_mut().step_by(KIND_ROW).for_each(|r| *r = -1.0);
    let Some(p) = Parts::of(&w.chem) else { return out };
    let (mm, c) = (p.mm(&w.chem), w.life.cover(i));
    let saturated = w.life.wet.get(i).copied().flatten().map_or(0.0, |g| g.share);
    let g = Ground {
        level,
        ran: w.counts.ran_month.get(i).map(|r| &r.slots),
        saturated,
        rho: w.chem.subs[p.sub[cover::WALL]].density[0],
        area: w.mesh.cells().area()[i],
        rupture: w.chem.subs[p.sub[cover::WALL]].rupture,
        liquid: w.chem.subs[p.liquid].density[1],
    };
    let mut slots: Vec<usize> = standing(c).collect();
    slots.sort_by(|&a, &b| c.built(&mm, b).total_cmp(&c.built(&mm, a)));
    for (k, &x) in slots.iter().enumerate() {
        out[k * KIND_ROW..(k + 1) * KIND_ROW].copy_from_slice(&row(w, c, &mm, x, &g));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The rows hold the cell's cover slot by slot: two slots of one starting kind, far apart in their genes, make two
    /// rows, the heaviest first, whose built cover is each slot's and whose plants are each slot's own count, per m² of
    /// the ground it stands on (`Cover::stands`). Plants with no capture area stand
    /// as plants of very little capture area do, bare: their crowns of no width, covering nothing.
    #[test]
    fn rows_hold_the_cells_slots() {
        let mut w = worldgen::testkit::small_world();
        let i = worldgen::testkit::mild_land(&w);
        worldgen::testkit::cover(&mut w, i, 0.4);
        let mut far = worldgen::life::KINDS[worldgen::life::LIGHT_ROW].genes;
        far[FROST] -= 30.0;
        assert!(pcore::cover::place(&mut w, i, 0, far, worldgen::life::LIGHT_ROW as u32, 0.2), "no room for the second slot");
        let p = Parts::of(&w.chem).expect("chemistry 0 has cover");
        let (mm, area, c) = (p.mm(&w.chem), w.mesh.cells().area()[i], w.life.cover(i));
        let own = |x: usize| area * c.patch_share(x) * c.stands[x] as f64;
        let all: f64 = c.held().map(|x| c.built(&mm, x) / own(x)).sum::<f64>();
        let r = rows(&w, i, 0.0, w.cfg.variety);
        let kind = |k: usize| &r[k * KIND_ROW..(k + 1) * KIND_ROW];
        assert!(kind(0)[1] > kind(1)[1] && kind(1)[1] > 0.0 && kind(2)[0] == -1.0, "two rows, the heaviest first");
        assert!(((kind(0)[1] + kind(1)[1]) / all - 1.0).abs() < 1e-12, "{} and {} against {all}", kind(0)[1], kind(1)[1]);
        let counts: Vec<f64> = c.held().map(|x| c.count(x) / own(x)).collect();
        assert!((0..2).all(|k| counts.iter().any(|&n| (kind(k)[3] / n - 1.0).abs() < 1e-9)), "each row's plants are a slot's");
        assert!(kind(0)[KIND_HEAD - 2] != kind(1)[KIND_HEAD - 2], "each row names its own slot");
        let stand = |leaf: f64| plants(&w.cfg.phys, (2.0, leaf, 0.05), 0.8, 0.9, 500.0);
        let (bare, leafy) = (stand(0.0), stand(1e-12));
        assert!(
            bare.per_m2 == leafy.per_m2 && bare.mass == leafy.mass && bare.height == leafy.height && bare.stem == leafy.stem,
            "{bare:?} against {leafy:?}"
        );
        assert!(bare.height > 0.0 && bare.width == 0.0 && bare.cover == 0.0 && bare.crown == 0.0 && leafy.width < 1e-5, "bare: {bare:?}");
    }

    #[test]
    fn group_rows_keep_counts_heights_and_crown_optics() {
        let mut w = worldgen::testkit::small_world();
        let i = worldgen::testkit::mild_land(&w);
        worldgen::testkit::cover(&mut w, i, 3.0);
        let p = Parts::of(&w.chem).expect("chemistry 0 has cover");
        let mm = p.mm(&w.chem);
        let c = w.life.cover(i);
        let x = c.held().next().unwrap();
        let (root, kg) = (c.root[x], c.built(&mm, x));
        assert!(cover::set_plants(&mut w, i, root, &[(kg * 0.2, kg * 0.4), (kg * 0.01, kg * 0.6)]));
        let mut c = w.life.cover(i).clone();
        let g = Ground {
            level: 0.0,
            ran: None,
            saturated: 0.0,
            rho: w.chem.subs[p.sub[cover::WALL]].density[0],
            area: w.mesh.cells().area()[i],
            rupture: 1.0,
            liquid: 1.0,
        };
        for left in [1.0, 0.5, 0.0] {
            c.in_leaf[x] = left;
            let numbers = row(&w, &c, &mm, x, &g);
            let groups = &numbers[KIND_HEAD..KIND_TAIL_AT];
            let counted: f64 = groups.chunks_exact(GROUP_ROW).map(|r| r[usize::from(GroupWord::perM2)]).sum();
            let area = g.area * c.patch_share(x) * c.stands[x] as f64;
            assert!((counted * area / c.count(x) - 1.0).abs() < 1e-12);
            assert_eq!(numbers[usize::from(KindWord::inLeaf)], f64::from(left));
            for group in groups.chunks_exact(GROUP_ROW).take(2) {
                assert!(group[usize::from(GroupWord::height)] > 0.0);
                assert!(group[usize::from(GroupWord::width)] > 0.0);
                assert!(group[usize::from(GroupWord::closed)] > 0.0);
            }
            assert_ne!(groups[usize::from(GroupWord::height)], groups[GROUP_ROW + usize::from(GroupWord::height)]);
            assert_ne!(groups[usize::from(GroupWord::closed)], groups[GROUP_ROW + usize::from(GroupWord::closed)]);
            if left == 0.0 {
                assert_eq!(numbers[usize::from(KindWord::cover)], 0.0);
            }
        }
    }

    /// A slot of a patch is drawn per m² of its patch's ground: cover placed in a clearing of a quarter of a cell at
    /// `PLACED` kg per m² of the ground it stands on there (`cover::place`, its built cover that less its store) reads as
    /// that in its row, not a quarter of it.
    #[test]
    fn a_patchs_slot_is_per_m2_of_its_patch() {
        const PLACED: f64 = 0.1;
        let mut w = worldgen::testkit::small_world();
        let i = worldgen::testkit::mild_land(&w);
        worldgen::testkit::cover(&mut w, i, 0.4);
        assert!(w.clear(i, 0.25, None), "the clearing");
        let (row, genes) = (worldgen::life::LIGHT_ROW, worldgen::life::KINDS[worldgen::life::LIGHT_ROW].genes);
        assert!(pcore::cover::place(&mut w, i, 1, genes, row as u32, PLACED), "the cover in the clearing");
        let built = PLACED / (1.0 + dec(genes[STORE]));
        let r = rows(&w, i, 0.0, cover::SLOTS);
        let kg = (0..cover::SLOTS)
            .map(|k| &r[k * KIND_ROW..(k + 1) * KIND_ROW])
            .find(|k| k[KIND_HEAD - 1] == 1.0)
            .expect("a row in the clearing")[1];
        assert!((kg / built - 1.0).abs() < 1e-6, "{kg} kg/m2 drawn of {built} built");
    }

    /// The bound a group's row carries is the one the flood's force breaks its stems by (`World::press`): a flow over
    /// all of a cell's land whose reach (`edit::reach`) stands just under the least bound of its rows breaks nothing,
    /// and one just over it breaks stems.
    #[test]
    fn the_rows_bound_breaks_as_the_flood_does() {
        const NEAR: f64 = 1e-9;
        let mut w = worldgen::testkit::small_world();
        let i = worldgen::testkit::mild_land(&w);
        worldgen::testkit::cover(&mut w, i, 30.0);
        let r = rows(&w, i, 0.0, w.cfg.variety);
        let bounds =
            r.chunks(KIND_ROW).flat_map(|k| k[KIND_HEAD..KIND_ROW - KIND_TAIL].chunks(GROUP_ROW).filter(|g| g[0] > 0.0).map(|g| g[4]));
        let least = bounds.fold(f64::INFINITY, f64::min);
        assert!(least.is_finite() && least > 0.0, "no stems a flow breaks: {least}");
        let [w0, n0, e0, s0] = w.map.bounds(i);
        let land = pcore::contract::land(&w, i);
        let rho = w.chem.subs[Parts::of(&w.chem).expect("chemistry 0 has cover").liquid].density[1];
        let press = |reach: f64| {
            let flow = edit::Flow {
                area: land,
                place: [(w0 + e0) / 2.0, (n0 + s0) / 2.0],
                push: reach,
                lean: [1.0, 0.0],
                rush: f64::MAX,
                level: 0.0,
                sheet: false,
            };
            w.clone().press(i, &[flow], rho).is_some_and(|dead| dead.iter().any(|&(_, mol)| mol > 0.0))
        };
        assert!(!press(least * (1.0 - NEAR)), "a flow just under the least bound broke stems");
        assert!(press(least * (1.0 + NEAR)), "a flow just over the least bound broke none");
    }
}
