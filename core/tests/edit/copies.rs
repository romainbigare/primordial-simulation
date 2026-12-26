//! A copy of a world: it steps as the original does, and an edit is undone exactly.

use crate::support::{ground_volumes, shape};
use pcore::edit::{Act, Edit};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// The liquid poured into a pond (`flow::pour`, as a basin pours it) comes from the outside node with its potential
/// energy where it comes to lie, as the ground an edit raises does (`World::cross`): the cell keeps its temperature, to
/// within the rounding, and the books are kept.
#[test]
fn a_poured_pond_leaves_its_cells_temperature() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let act = Act::Basin { radius_m: 0.4 * w.map.side, depth_m: 5.0 };
    assert_eq!(w.edit(&[Edit { place, act }]), [true]);
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let pond = s.pond[(place[1] * per) as usize * s.across + (place[0] * per) as usize];
    drop(s);
    let k = pcore::cover::Parts::of(&w.chem).expect("the liquid").liquid;
    let m3 = POURED_M * w.mesh.cells().area()[i];
    let mol = m3 * w.chem.subs[k].density[1] / w.chem.subs[k].molar_mass;
    let (books, t0) = (Books::now(&w), w.t_ground(i));
    assert_eq!(
        pcore::flow::pour(&mut w, pond, k, &[(i, m3)], |w, i, _| worldgen::testkit::put(w, k, i, mol)),
        [true],
        "the cell holds no part of its pond"
    );
    books.assert_kept(&w, 1e-9);
    let t = w.t_ground(i);
    assert!((t - t0).abs() < POURED_KELVIN, "the cell went from {t0} K to {t} K");
}

/// The depth over its cell the test pours into a pond, m.
const POURED_M: f64 = 2.0;

/// How far the temperature of a cell a pond is poured into may move, K: the rounding of its heat.
const POURED_KELVIN: f64 = 1e-9;

/// A copied world (a shell's undo keeps one) steps as the world it was copied from, to the last bit: a copy of Flow's
/// working memory leaves out only room its passes write before they read (`flow::spare::Spare`).
#[test]
fn a_copied_world_steps_as_its_original() {
    use pcore::store::Class;
    let mut w = small_world();
    let i = inland(&w);
    assert!(shape(&mut w, i, 20.0));
    w.settle();
    let mut copy = w.clone();
    pcore::step(&mut w);
    pcore::step(&mut copy);
    let bits = |w: &World| {
        [Class::Ground, Class::Air]
            .iter()
            .flat_map(|&c| w.store.amounts(c).iter().chain(w.store.heat(c)))
            .map(|x| x.to_bits())
            .collect::<Vec<u64>>()
    };
    assert!(bits(&w) == bits(&copy), "the copy stepped apart");
}

/// How far apart the test's two basins lie, in radii of their brushes: apart, each a pond of its own.
const TWO_APART: f64 = 2.4;

/// The share of the liquid standing in two ponds the ground newly covered may take into its pores, or give, as they
/// join.
const PORES_SHARE: f64 = 1e-3;

/// The pore room of the loose ground world `w` lost by its edits since `was`, m³: of each cell, the volume of its loose
/// solids that hold the ground up that went (`ground_volumes`), times φ / (1 − φ) of its porosity φ. The liquid those
/// pores held stays in the cell's ground (a cut takes solids alone), so ground cut under a pond frees it into the pond.
fn pore_room_taken(was: &World, w: &World) -> f64 {
    (0..w.mesh.cells().n())
        .map(|i| {
            let phi = was.pores(i).porosity;
            (ground_volumes(was, i)[0] - ground_volumes(w, i)[0]).max(0.0) * phi / (1.0 - phi).max(f64::MIN_POSITIVE)
        })
        .sum()
}

/// Two ponds at different levels joined by an edit between them keep all their liquid and stand as one: lowering the
/// ground between them, or a basin whose brush reaches both. A basin stands at the lower level (`World::basin`), the
/// one level the joined liquid can hold: the higher pond's floor about the brush is cut under it, so its liquid stays
/// standing in the joined pond, which the basin fills to its pass; lowered ground lets the higher pond's liquid run
/// down into the lower, with what the pores of the loose ground it took held (`pore_room_taken`: at most that much more
/// stands). The books are kept.
#[test]
fn an_edit_between_two_ponds_joins_them_and_keeps_their_liquid() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let r = 0.3 * w.map.side;
    let act = Act::Basin { radius_m: r, depth_m: 5.0 };
    let a = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let b = [a[0] + TWO_APART * r / w.map.side, a[1]];
    let mid = [(a[0] + b[0]) / 2.0, a[1]];
    assert_eq!(w.edit(&[Edit { place: a, act: act.clone() }, Edit { place: b, act: act.clone() }]), [true, true]);
    let pond_at = |w: &World, p: [f64; 2]| {
        let s = w.terrain_samples();
        let per = (s.across / w.map.w) as f64;
        s.pond[(p[1] * per) as usize * s.across + (p[0] * per) as usize]
    };
    // The liquid standing in the closed ponds, m³.
    let standing = |w: &World| w.pools().iter().filter(|p| !p.low).map(|p| p.volume).sum::<f64>();
    let (pa, pb) = (pond_at(&w, a), pond_at(&w, b));
    let levels = w.pond_levels();
    let (la, lb) = (levels[pa as usize], levels[pb as usize]);
    assert!(pa != pb && (la - lb).abs() > 1.0, "two ponds at different levels: {la} and {lb}");
    let lower = if la < lb { a } else { b };
    let before = standing(&w);
    let books = Books::now(&w);

    let mut lowered = w.clone();
    let down = Act::Ground { radius_m: r, height_m: -10.0, stroke_m: 0.0, make: 0 };
    assert_eq!(lowered.edit(&vec![Edit { place: mid, act: down }; 4]), [true; 4]);
    lowered.settle();
    books.assert_kept(&lowered, 1e-9);
    let joined = pond_at(&lowered, lower);
    assert!(joined != pcore::space::network::NONE && pond_at(&lowered, mid) == joined, "lowered: the ground between in the lower pond");
    let (after, freed) = (standing(&lowered), pore_room_taken(&w, &lowered));
    assert!(
        after > (1.0 - PORES_SHARE) * before && after < (1.0 + PORES_SHARE) * before + freed,
        "lowered: {after} m³ stand of {before}, {freed} m³ of pores taken"
    );

    let mut dug = w.clone();
    assert_eq!(dug.edit(&[Edit { place: mid, act }]), [true]);
    books.assert_kept(&dug, 1e-9);
    let joined = pond_at(&dug, mid);
    assert!(pond_at(&dug, a) == joined && pond_at(&dug, b) == joined, "a basin between: the two ponds and the basin one pond");
    let level = dug.pond_levels()[joined as usize];
    assert!(level >= la.min(lb) - 1e-6 && level < la.max(lb), "a basin between stands at {level}, the ponds at {la} and {lb}");
    assert!(standing(&dug) >= (1.0 - PORES_SHARE) * before, "a basin between: {} m³ stand of {before}", standing(&dug));
}
