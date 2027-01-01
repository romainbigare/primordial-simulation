//! Heat that lights remains and burns takers.

use crate::support::{bed_of, liquid_to, start, HEAT_OVER, REMAINS_KG};
use pcore::cover::{Parts, MATTER, WALL};
use pcore::flame::{self};
use pcore::store::Node;
use worldgen::life::{KINDS, LIGHT_ROW};
use worldgen::testkit::{self, dry_lands, small_world, Books};

/// Remains on a cell with no cover to give their leaf area cover none of its ground (`flame::beds`): a strike does not
/// light them, and no heat does (`flame::needed`), so an edit adds none there.
#[test]
fn remains_with_no_cover_take_no_heat() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = dry_lands(&w)[0];
    let p = Parts::of(&w.chem).unwrap();
    for (q, kg) in [MATTER, WALL].into_iter().zip(REMAINS_KG) {
        testkit::put_kg_m2(&mut w, p.sub[q], i, kg);
    }
    assert_eq!(flame::lights(&w, i), Err(flame::Unlit::Sparse));
    assert_eq!(flame::needed(&w, i, 1.0), Err(flame::Unlit::Sparse));
}

/// Heat added under a brush lights its bed at once, with no front to outrun (`burn::Burning::heated`): every taker on
/// the share of the cell it lights dies (`fauna::slay`, cause `FLAME`), those on the rest live, and the books are kept.
#[test]
fn heat_burns_every_taker_on_the_share_it_lights() {
    use pcore::edit::{Act, Brush, Edit};
    const MEMBERS: f64 = 1000.0;
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    w.cfg.phys.strikes = 0.0;
    testkit::takers(&mut w, i, 1, (MEMBERS, 0.1));
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let brush = Brush { centre: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], radius_m: 0.5 * w.map.side };
    let over = w.under(&[brush]).iter().find(|u| u.cell == i).expect("the cell under the brush").share;
    let joules_m2 = HEAT_OVER * flame::needed(&w, i, over).expect("heat lights them") / (over * pcore::contract::land(&w, i));
    let lit = over * bed_of(&w, i).cover;
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2 } }]), [true]);
    let slain = w.settle().slain;
    let left = w.life.cell_at(i).fauna.members(0);
    assert!((left - MEMBERS * (1.0 - lit)).abs() < 1e-6, "{left} members left of {MEMBERS}, the heat lit {lit} of the cell");
    assert!(slain.len() == 1 && slain[0].cause == pcore::life::FLAME && (slain[0].members - MEMBERS * lit).abs() < 1e-6, "told {slain:?}");
    assert!((w.counts.takers_died[pcore::life::FLAME as usize] - MEMBERS * lit).abs() < 1e-6);
    books.assert_kept(&w, 1e-9);
}

/// More heat than any bed takes to light, J a m²: an edit adds what is needed (`flame::needed`).
const MORE_THAN_NEEDED: f64 = 1e12;

/// Ground a flood has soaked burns over less land, and land under the sheet it left carries no flame: the same remains
/// under the same heat burn on a dry cell's land, on less of it once a flood stood there (its saturated share), on no
/// more than half with a sheet standing on half its samples, and on none with the sheet over them all; the books are kept
/// through the flood and the flame.
#[test]
fn heat_after_a_flood_burns_less_land() {
    use pcore::edit::{Act, Brush, Edit};
    let mut dry = small_world();
    worldgen::life::soil(&mut dry, &worldgen::chemistry0().1.soil);
    dry.cfg.phys.strikes = 0.0;
    let i = testkit::mild_land(&dry);
    let [x0, y0, x1, y1] = dry.map.bounds(i);
    let brush = Brush { centre: [(x0 + x1) / 2.0, (y0 + y1) / 2.0], radius_m: 0.5 * dry.map.side };
    let mut flooded = dry.clone();
    let books = Books::now(&flooded);
    assert_eq!(flooded.edit(&[Edit { place: brush.centre, act: Act::Rain { radius_m: 1000.0, depth_m: 1.0 } }]), [true]);
    books.assert_kept(&flooded, 1e-9);
    // A sheet standing on the first samples of the cell, the share `share` of them: its record and the cell's sheet.
    let under_sheet = |share: f64| {
        let mut w = dry.clone();
        let s = w.terrain_samples();
        let mut ks: Vec<u32> = w.map.leaves()[i].split(w.map.sample_depth()).map(|f| s.index(&f) as u32).collect();
        ks.truncate((share * ks.len() as f64) as usize);
        ks.sort_unstable();
        w.aftermath.flood = ks.into_iter().map(|k| (k, [0.5, 0.5, 0.0, 0.0])).collect();
        let m3 = 0.5 * share * pcore::contract::land(&w, i);
        pcore::flow::lay_sheet(&mut w, &[(i, m3)]);
        w
    };
    let burnt = |w: &mut pcore::World| {
        // (Cover and remains laid after the flood: the worlds differ by their ground and what stands on it alone.)
        testkit::cover(w, i, KINDS[LIGHT_ROW].kg);
        let p = Parts::of(&w.chem).unwrap();
        for (q, kg) in [MATTER, WALL].into_iter().zip(REMAINS_KG) {
            testkit::put_kg_m2(w, p.sub[q], i, kg);
        }
        let books = Books::now(w);
        w.edit(&[Edit { place: brush.centre, act: Act::Heat { radius_m: brush.radius_m, joules_m2: MORE_THAN_NEEDED } }]);
        w.settle();
        books.assert_kept(w, 1e-9);
        w.counts.flamed.iter().find(|f| f.0 == i as u32).map_or(0.0, |f| f.1.share as f64)
    };
    let (before, after) = (burnt(&mut dry.clone()), burnt(&mut flooded));
    let (half, whole) = (burnt(&mut under_sheet(0.5)), burnt(&mut under_sheet(1.0)));
    assert!(before > 0.5 && after < before, "{after} of the flooded cell burnt, {before} of the dry one");
    assert!(half > 0.0 && half <= 0.5, "{half} of a cell half under a sheet burnt");
    assert_eq!(whole, 0.0, "a cell under a sheet burnt");
}

/// Holdings laid across the test's cell.
const HOLDINGS: usize = 200;

/// A flame burns each holding of its cell with the chance of the share of the land it burns: all of them where it burns
/// the whole cell, with their elements and energy kept. With no gas in the air to burn them, what they held goes to the
/// ground.
#[test]
fn a_flame_burns_the_holdings_on_the_land_it_burns() {
    use pcore::life::{holding, NP};
    let (mut w, i) = start();
    liquid_to(&mut w, i, 0.0);
    let p = Parts::of(&w.chem).unwrap();
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let mut mol = [0.0; NP];
    (mol[MATTER], mol[WALL]) = (1e3, 2e3);
    for k in 0..HOLDINGS {
        let at = [x0 + (k as f64 + 0.5) / HOLDINGS as f64 * (x1 - x0), (y0 + y1) / 2.0];
        holding::lay(&mut w, at, mol, [0.0; NP]).expect("a holding");
    }
    let found = bed_of(&w, i);
    for cover in [1.0, 0.7] {
        let mut w = testkit::copy(&w);
        let mut bed = found;
        bed.cover = cover;
        let on = flame::burnings(&w, i, &[Some(bed)], &[], false);
        let share = bed.share * cover;
        assert!(on.len() == 1 && (share - cover).abs() < 1e-12, "a flame over {share} of the land");
        let books = Books::now(&w);
        w.in_cell(i, |w, d| flame::burn(w, d, &p, i, &on));
        books.assert_kept(&w, 1e-9);
        let left = w.life.cell_at(i).holdings.len() as f64 / HOLDINGS as f64;
        // (Five times the spread of a binomial share of this many draws.)
        let spread = 5.0 * (share * (1.0 - share) / HOLDINGS as f64).sqrt();
        assert!((left - (1.0 - share)).abs() <= spread, "{left} of them left where {share} of the land burnt");
        assert_eq!(pcore::check::broken(&w), None);
    }

    let mut w = testkit::copy(&w);
    let burning = &w.chem.reactions[w.chem.burner(p.sub[WALL]).expect("walls burn")];
    let oxidiser = burning.inputs.iter().map(|x| x.0 as usize).find(|&k| k != p.sub[WALL]).expect("a gas");
    let air = Node::air(w.mesh.up(i, 0, pcore::AIR));
    testkit::set_amount(&mut w, air, oxidiser, 0.0);
    let on = flame::burnings(&w, i, &[Some(found)], &[], false);
    let (books, ground) = (Books::now(&w), w.g(p.sub[WALL], i));
    let held: f64 = w.life.cell_at(i).holdings.iter().map(|h| h.mol()[WALL]).sum();
    w.in_cell(i, |w, d| flame::burn(w, d, &p, i, &on));
    books.assert_kept(&w, 1e-9);
    let left: f64 = w.life.cell_at(i).holdings.iter().map(|h| h.mol()[WALL]).sum();
    let gained = w.g(p.sub[WALL], i) - ground;
    assert!(
        held > left && gained > 0.99 * (held - left),
        "{} mol of walls left the holdings, {gained} mol came to the ground",
        held - left
    );
}
