//! A surge that comes ashore: the ground it scours and lays, and the plants it fells.

use crate::support::{ashore, over_the_land};
use pcore::edit::{Act, Brush, Edit, Source};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// A surge that comes ashore runs up the land only as high as its level, and carries the dead plants it drowned to the
/// limit of its run-up: the samples it laid them on are ones it flooded beside land it did not flood, and the books are
/// kept (they went from the cells they died on to the cells they lie on).
#[test]
fn a_surge_lays_the_dead_it_drowned_at_the_limit_of_its_run_up() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let n = w.mesh.cells().n();
    for i in (0..n).filter(|&i| w.is_land(i)).collect::<Vec<_>>() {
        worldgen::testkit::cover(&mut w, i, 30.0);
    }
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let books = Books::now(&w);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    assert_eq!(
        w.edit(&[Edit {
            place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
            act: Act::Surge { radius_m: 0.2 * w.map.side, depth_m: 0.1 * high, source: Source::Open }
        }]),
        [true]
    );
    books.assert_kept(&w, 1e-9);
    let s = w.terrain_samples();
    let flooded: std::collections::BTreeSet<usize> = w.aftermath.flood.iter().filter(|f| f.1[1] > 0.0).map(|f| f.0 as usize).collect();
    assert!(
        flooded.iter().any(|&k| s.h[k] > 0.0) && s.h.iter().enumerate().any(|(k, &h)| h > 0.0 && !flooded.contains(&k)),
        "it flooded some of the land, not all"
    );
    let laid: Vec<usize> = w.aftermath.flood.iter().filter(|f| f.1[2] > 0.0).map(|f| f.0 as usize).collect();
    assert!(!laid.is_empty(), "the dead were laid somewhere");
    let beside = |k: usize| {
        [k.wrapping_sub(1), k + 1, k.wrapping_sub(s.across), k + s.across]
            .into_iter()
            .any(|j| j < s.h.len() && s.h[j] > 0.0 && !flooded.contains(&j))
    };
    assert!(laid.iter().all(|&k| flooded.contains(&k) && beside(k)), "the dead lie at the limit of the run-up");
}

/// A flood kills plants like a clearing, but the walls of the tall ones stand dead (`World::drown`, `Config::edit_stand`
/// of them): they stay in the cover with their heat, so the books are kept, and fewer lie as remains than a clearing
/// leaves.
#[test]
fn a_flood_leaves_the_walls_of_tall_plants_standing_dead() {
    let remains = |w: &World| w.store.amounts(pcore::store::Class::Ground).iter().sum::<f64>();
    let mut stands = [0.0; 2];
    let mut lying = [0.0; 2];
    for (n, stand) in [false, true].into_iter().enumerate() {
        let mut w = small_world();
        worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
        let i = inland(&w);
        worldgen::testkit::cover(&mut w, i, 30.0);
        let books = Books::now(&w);
        let ground = remains(&w);
        assert!(if stand { w.drown(i, 1.0, None).is_some() } else { w.clear(i, 1.0, None) });
        books.assert_kept(&w, 1e-9);
        (stands[n], lying[n]) = (pcore::flame::snag(&w, i), remains(&w) - ground);
    }
    assert!(stands[0] == 0.0 && stands[1] > 0.0, "dead walls standing after a clearing {} and a flood {}", stands[0], stands[1]);
    assert!(lying[1] < lying[0], "the flood laid {} as remains, the clearing {}", lying[1], lying[0]);
}

/// A blast (`Act::Flatten`) kills like a clearing, but the trunks of the tall plants lie dead on their ground, pointing
/// away from it (`Patch::lie`, a unit vector along them where all lie), and the books are kept.
#[test]
fn a_blast_fells_the_tall_plants_away_from_it() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place, act: Act::Flatten { share: 1.0, from: [place[0], place[1] + 3.0] } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let lie = w.life.cover(i).patches[0].lie;
    assert!(pcore::flame::snag(&w, i) > 0.0, "the felled trunks lie in the cover");
    assert!(lie[0].abs() < 1e-6 && (lie[1] + 1.0).abs() < 1e-6, "the trunks point {lie:?}, away from a blast to their south");
}

/// The plants of cell `i` of `w` taller than `Physics::surface_m`, and the widest of their stems, m.
fn tall(w: &World, i: usize) -> (f64, f64) {
    let p = pcore::cover::Parts::of(&w.chem).expect("a cover");
    let (ph, mm, rho) = (&w.cfg.phys, p.mm(&w.chem), w.chem.subs[p.sub[pcore::cover::WALL]].density[0]);
    let c = w.life.cover(i);
    let mut out = (0.0, 0.0f64);
    for x in c.held() {
        let s = c.sizes(ph, &mm, x);
        for g in (0..s.held).filter(|&g| s.height(ph, rho, g) > ph.surface_m) {
            out = (out.0 + s.count[g], out.1.max(s.stem(ph, rho, g)));
        }
    }
    out
}

/// A flow `h` m deep over the highest ground of cell `i` of `w`, running `u` m/s east over all its land (`Flow`).
fn flow_over(w: &World, i: usize, (h, u): (f64, f64)) -> pcore::edit::Flow {
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let top = w.map.leaves()[i]
        .split(pcore::space::terrain::SAMPLE_DEPTH)
        .map(|f| w.terrain_samples().h[w.terrain_samples().index(&f)])
        .fold(f64::MIN, f64::max);
    pcore::edit::Flow {
        area: pcore::contract::land(w, i),
        place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
        push: h * h * u * u,
        rush: u * u,
        level: top + h,
        sheet: false,
        dug: 0.0,
        bank: [0.0; 2],
    }
}

/// The density of the key liquid, kg/m³.
fn liquid_density(w: &World) -> f64 {
    let k = pcore::cover::Parts::of(&w.chem).expect("the liquid").liquid;
    w.chem.subs[k].density[1]
}

/// A flood's force breaks stems (`World::press`, `cover::bears`): a flow 5 m deep running 5 m/s over a stand of trees
/// some 8 cm across fells most of them, their trunks on the ground, counted as broken (`life::BROKEN`), and the
/// books are kept; a flow 0.5 m deep running 0.5 m/s breaks none.
#[test]
fn a_fast_deep_flow_fells_a_tall_stand_and_a_slow_shallow_one_does_not() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 10.0);
    let (rho, before) = (liquid_density(&w), tall(&w, i).0);
    assert!(before > 0.0, "no tall plants");
    let books = Books::now(&w);
    assert!(w.press(i, &[flow_over(&w, i, (0.5, 0.5))], rho).is_none() && tall(&w, i).0 == before, "a slow shallow flow broke stems");
    assert!(w.press(i, &[flow_over(&w, i, (5.0, 5.0))], rho).is_some(), "a fast deep flow broke nothing");
    books.assert_kept(&w, 1e-9);
    assert!(tall(&w, i).0 < 0.5 * before, "{} of {before} tall plants stand", tall(&w, i).0);
    assert!(w.counts.cover_lost[pcore::life::BROKEN as usize] > 0.0, "none counted as broken");
    let c = w.life.cover(i);
    assert!(c.patches[..c.patch_count()].iter().all(|p| p.snag.iter().sum::<f64>() == 0.0), "a flood stands no dead walls");
}

/// Thick stems stand where thin ones break (`cover::bears`: a stem's breaking moment goes with its width cubed): of a
/// stand of thin trees and one of thick trees in the same flow, the thin break at a slower flow.
#[test]
fn thick_stems_stand_where_thin_ones_break() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    let rho = liquid_density(&w);
    // (The slowest flow 3 m deep, by steps of 0.25 m/s, that breaks a stem of a stand of `kg` a m².)
    let breaks_at = |kg: f64| {
        let mut v = w.clone();
        worldgen::testkit::cover(&mut v, i, kg);
        let width = tall(&v, i).1;
        let u = (1..200).map(|n| 0.25 * n as f64).find(|&u| v.clone().press(i, &[flow_over(&v, i, (3.0, u))], rho).is_some());
        (width, u.expect("a flow that breaks it"))
    };
    let (thin, thick) = (breaks_at(3.0), breaks_at(30.0));
    assert!(thin.0 < thick.0 && thin.1 < thick.1, "stems {} m wide break at {} m/s, {} m wide at {} m/s", thin.0, thin.1, thick.0, thick.1);
}

/// A clearing lies where its brush lay (`Footprint::Near`, `inside::patch_ground`): a brush centred on a cell's west edge
/// clears the share of the cell it covers, and the new patch's ground is the samples it covered, to within one.
#[test]
fn a_clearing_lies_where_its_brush_lay() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let b = Brush { centre: [x0, (y0 + y1) / 2.0], radius_m: 0.4 * w.map.side };
    let u = w.under(&[b]).into_iter().find(|u| u.cell == i).expect("the brush covers the cell");
    assert_eq!(w.edit(&[Edit { place: u.place, act: Act::Clear { share: u.share, about: b.centre } }]), [true]);
    let g = pcore::inside::patch_ground(&w, i);
    let k = w.life.cover(i).patch_count() - 1;
    let covered = |p: usize| {
        let at =
            [x0 + ((p % g.side) as f64 + 0.5) * (x1 - x0) / g.side as f64, y0 + ((p / g.side) as f64 + 0.5) * (y1 - y0) / g.side as f64];
        (at[0] - b.centre[0]).hypot(at[1] - b.centre[1]) * w.map.side <= b.radius_m
    };
    let wrong = (0..g.of.len()).filter(|&p| (g.of[p] as usize == k) != covered(p)).count();
    assert!(wrong <= 1, "{wrong} samples of the patch lie off the brush");
}

/// A surge (`Act::Surge`) lays the key liquid on the land it runs up over from the outside node, as deep as it stood
/// over each sample (`Aftermath::flood`), and it stands over the ground (a sheet): the ground holds more of it, no more
/// than was laid (what ran off past the open edges left), and the books are kept; its backwash runs back into the open
/// liquid (`Aftermath::silt`).
#[test]
fn a_surge_lays_its_liquid_on_the_land() {
    use pcore::store::Class;
    let mut w = small_world();
    let depth = over_the_land(&w);
    let k = pcore::cover::Parts::of(&w.chem).expect("the liquid").liquid;
    let n = w.mesh.cells().n();
    let held = |w: &World| {
        w.store.amounts(Class::Ground)[k * n..(k + 1) * n].iter().sum::<f64>() * w.chem.subs[k].molar_mass / w.chem.subs[k].density[1]
    };
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let r = 0.4 * w.map.side;
    let (books, before) = (Books::now(&w), held(&w));
    // (The liquid the surge stands over the land it floods: its head over each land sample its run-up reaches. The shore it
    // scours under the planet's level is the open liquid's after, so the counters of the flood no longer hold it.)
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let run =
        ashore(&w, Edit { place, act: Act::Surge { radius_m: r, depth_m: depth, source: Source::Open } }).expect("a coast within reach");
    let s = w.terrain_samples();
    let laid: f64 = run.levels.iter().filter(|l| s.h[l.0] > 0.0).map(|l| l.2.max(0.0) * s.area(l.0)).sum();
    drop(s);
    assert_eq!(w.edit(&[Edit { place, act: Act::Surge { radius_m: r, depth_m: depth, source: Source::Open } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let gained = held(&w) - before;
    assert!(gained > 0.0 && gained <= 1.05 * laid, "the ground gained {gained} m3 of a surge of about {laid} m3");
    // (Its backwash runs back into the open liquid, carrying silt there for the page.)
    assert!(w.aftermath.silt.iter().any(|s| s.1 > 0.0), "the backwash brought nothing to the open liquid");
}

/// A surge from the open low ground (`Source::Open`) comes ashore at the coast nearest its place, within the reach of its wave: a wave
/// too low to run as far inland as the open ground lies from the place floods nothing; one that reaches floods the land from the
/// coast, not about the place; and a surge from the body of liquid at its place (`Source::Ring`) floods
/// nothing where none lies within its radius.
#[test]
fn a_surge_comes_ashore_from_the_open_ground_where_its_wave_can_reach() {
    let w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let at = |act| Edit { place, act };
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let r = 0.05 * w.map.side;
    assert_eq!(
        w.clone().edit(&[at(Act::Surge { radius_m: r, depth_m: 0.001, source: Source::Open })]),
        [false],
        "a wave of a millimetre ran up from far open ground"
    );
    assert_eq!(
        w.clone().edit(&[at(Act::Surge { radius_m: r, depth_m: 0.1 * high, source: Source::Ring })]),
        [false],
        "a surge came ashore from a body of liquid that is not there"
    );
    let surge = at(Act::Surge { radius_m: r, depth_m: 0.1 * high, source: Source::Open });
    let launch = w.surge_landing(&surge).expect("the incoming wave has a shore");
    let from_coast = ashore(&w, surge.clone()).expect("a coast within reach");
    assert_eq!((launch.height, launch.at, launch.seaward), (from_coast.height, from_coast.at, from_coast.seaward));
    assert!(w.surge_landing(&at(Act::Surge { radius_m: r, depth_m: 0.001, source: Source::Open })).is_none());
    // (The ground of this world was never read anew, so the aim lands elsewhere than the launch may.)
    assert!(w.surge_aim(&surge).is_some());
    assert!(w.surge_aim(&at(Act::Surge { radius_m: r, depth_m: 0.001, source: Source::Open })).is_none());
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let sample = |p: [f64; 2]| (p[1] * per) as usize * s.across + (p[0] * per) as usize;
    assert!(s.open_samples().contains(&sample(from_coast.at)), "it does not come ashore over the open liquid");
    let flooded: std::collections::BTreeSet<usize> =
        from_coast.levels.iter().filter(|l| l.2 > 0.0 && s.h[l.0] > 0.0).map(|l| l.0).collect();
    let all: std::collections::BTreeSet<usize> = from_coast.levels.iter().map(|l| l.0).collect();
    assert!(!flooded.is_empty(), "it flooded no land");
    // (Its edge lies where its level meets the ground: every sample beside a flooded one was met, none cut off by a search radius.)
    let around =
        |k: usize| [k - 1, k + 1, k - s.across, k + s.across, k - s.across - 1, k - s.across + 1, k + s.across - 1, k + s.across + 1];
    assert!(
        flooded
            .iter()
            .filter(|&&k| k > s.across && k + s.across + 1 < s.h.len())
            .all(|&k| around(k).iter().all(|j| all.contains(j) || s.open_samples().contains(j))),
        "the run-up ends short of the ground that stands over its level"
    );
    let far = flooded
        .iter()
        .map(|&k| ((k % s.across) as f64 + 0.5 - from_coast.at[0] * per).hypot((k / s.across) as f64 + 0.5 - from_coast.at[1] * per))
        .fold(0.0f64, f64::max)
        * w.map.length(pcore::space::terrain::SAMPLE_DEPTH);
    assert!(far > 4.0 * r, "it ran {far} m inland, no farther than a search of 4 radii of {r} m");
    // (Running down the ground it does not deepen: no flow stands deeper over the ground than the wave stood over the open ground.)
    let deepest = from_coast.levels.iter().map(|l| l.2).fold(0.0f64, f64::max);
    assert!(
        deepest <= w.cfg.edit_runup * 0.1 * high + 1e-9,
        "a flow stands {deepest} m over the ground, the wave {} m over the open ground",
        w.cfg.edit_runup * 0.1 * high
    );
}

/// The liquid a surge lays comes at the ground's temperature, so the surface of no cell it reaches, its land or its
/// liquid, ends warmer or colder than a kelvin past the surfaces it found: what a cell of parts gains or loses comes with
/// its own heat to the part it goes to.
#[test]
fn a_surge_leaves_the_surface_temperatures_within_those_it_found() {
    let mut w = small_world();
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let range = |w: &World| (0..n).map(|i| w.t_surface_last(i)).fold([f64::INFINITY, f64::NEG_INFINITY], |[a, b], t| [a.min(t), b.max(t)]);
    let before = range(&w);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    assert_eq!(
        w.edit(&[Edit {
            place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
            act: Act::Surge { radius_m: 0.4 * w.map.side, depth_m: 0.1 * high, source: Source::Open }
        }]),
        [true]
    );
    w.settle();
    let after = range(&w);
    assert!(after[0] > before[0] - 1.0 && after[1] < before[1] + 1.0, "the surfaces span {after:?} K after the surge, {before:?} K before");
}

/// A flood that digs under a tree's roots fells it, however slow its flow (`World::press`, `Flow::dug`): the roots of a
/// stand reach `root_per_height` of its height, so a shallower cut leaves it standing and a deeper one takes it.
#[test]
fn a_flood_that_digs_under_the_roots_fells_a_tree_and_a_shallow_cut_does_not() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 10.0);
    let (rho, before) = (liquid_density(&w), tall(&w, i).0);
    let p = pcore::cover::Parts::of(&w.chem).expect("a cover");
    let (mm, walls) = (p.mm(&w.chem), w.chem.subs[p.sub[pcore::cover::WALL]].density[0]);
    let stems = w.life.cover(i).tall_stems(&w.cfg.phys, &mm, walls);
    let tallest = stems.iter().map(|t| t.height).fold(0.0, f64::max);
    let shortest = stems.iter().map(|t| t.height).fold(f64::INFINITY, f64::min);
    let reach = |h: f64| (w.cfg.phys.root_per_height * h).max(w.cfg.phys.root_least);
    let (above, below) = (0.5 * reach(shortest), 2.0 * reach(tallest));
    let cut = |w: &World, m: f64| {
        let mut flow = flow_over(w, i, (0.5, 0.5));
        flow.dug = m;
        flow
    };
    let books = Books::now(&w);
    let shallow = cut(&w, above);
    assert!(w.press(i, &[shallow], rho).is_none(), "a cut above the roots fells a tree");
    let deep = cut(&w, below);
    assert!(w.press(i, &[deep], rho).is_some(), "a cut under the roots fells none");
    books.assert_kept(&w, 1e-9);
    assert!(tall(&w, i).0 < 0.5 * before, "{} of {before} tall plants stand", tall(&w, i).0);
}

/// A swollen channel's strip of bank takes the trees on its share of the land where it is deeper than their roots reach,
/// and no channel takes none (`Flow::bank`).
#[test]
fn a_swollen_channel_takes_the_trees_on_its_banks_alone() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 10.0);
    let (rho, before, land) = (liquid_density(&w), tall(&w, i).0, pcore::contract::land(&w, i));
    let bank = |w: &World, strip: f64| {
        let mut flow = flow_over(w, i, (0.5, 0.5));
        (flow.area, flow.push, flow.rush, flow.bank) = (0.0, 0.0, 0.0, [strip, 50.0]);
        flow
    };
    let none = bank(&w, 0.0);
    assert!(w.clone().press(i, &[none], rho).is_none(), "trees taken with no strip");
    let tenth = bank(&w, 0.1 * land);
    assert!(w.press(i, &[tenth], rho).is_some(), "a swollen channel takes none");
    let left = tall(&w, i).0 / before;
    assert!((0.85..0.95).contains(&left), "{left} of the tall plants stand beside a strip of a tenth of the land");
}
