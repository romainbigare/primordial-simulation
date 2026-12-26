//! A deluge and the course of a flood: the channels it swells, the ground it drowns and its dead.

use crate::support::{ashore, centre_of, disc_samples, floor_of, members, planted, rained};
use pcore::edit::{Act, Edit, Source};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// The dead of a flood lie where it ran (`Footprint::Flood`, `inside::patch_ground`): of each cell a deluge drowned
/// plants on, the patch of the drowned holds a larger share of the samples it flooded than of the cell's own land.
#[test]
fn a_floods_dead_lie_on_the_ground_it_flooded() {
    let (w, _, _, _) = rained(0.5);
    let s = w.terrain_samples();
    let flooded: std::collections::BTreeSet<usize> = w.aftermath.flood.iter().filter(|f| f.1[1] > 0.1).map(|f| f.0 as usize).collect();
    let mut cells = 0;
    for i in 0..w.mesh.cells().n() {
        let c = w.life.cover(i);
        let Some(k) = (1..c.patch_count()).find(|&k| matches!(c.patches[k].foot, Some(pcore::cover::Footprint::Flood { .. }))) else {
            continue;
        };
        let g = pcore::inside::patch_ground(&w, i);
        let leaves: Vec<usize> = w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| s.index(&f)).collect();
        let share = |of: &dyn Fn(usize) -> bool| {
            (0..leaves.len()).filter(|&p| of(p) && flooded.contains(&leaves[p])).count() as f64
                / (0..leaves.len()).filter(|&p| of(p)).count().max(1) as f64
        };
        let (mine, all) = (share(&|p| g.of[p] as usize == k), share(&|_| true));
        assert!(mine > all, "cell {i}: its patch of the drowned is {mine} flooded, the cell {all}");
        cells += 1;
    }
    assert!(cells > 0, "the deluge drowned no plants");
}

/// The dead of a flood lie on its lowest ground, where it stood deepest (`Footprint::Flood`, `inside::patch_ground`):
/// of each cell a surge killed plants on, each patch of its dead holds ground under the height it names
/// (`PatchGround::level`, no higher than the level the flood stood to), and no sample well within its reach that the
/// patches after it or the living rest hold lies lower; so the dead run on along the low ground from cell to cell,
/// across their edges, and the cell's ground over the flood's level, a hill it left dry, stays in the patches that
/// live. The books are kept.
#[test]
fn a_floods_dead_lie_on_its_lowest_ground_and_a_dry_hill_keeps_its_plants() {
    use pcore::cover::Footprint;
    let mut w = planted();
    let e = coast_surge(&w);
    let books = Books::now(&w);
    assert_eq!(w.edit(&[e]), [true]);
    books.assert_kept(&w, 1e-9);
    let (s, ponds) = (w.terrain_samples(), w.pond_levels());
    let (mut cells, mut hills) = (0, 0);
    for i in 0..w.mesh.cells().n() {
        let c = w.life.cover(i);
        let g = pcore::inside::patch_ground(&w, i);
        let ks: Vec<usize> = w.map.leaves()[i].split(pcore::space::terrain::SAMPLE_DEPTH).map(|f| s.index(&f)).collect();
        // (Of a sample, how far its centre lies from a point, m east and south of the cell's north-west corner: within
        // a sample's diagonal, as the core finds the centres by each row's width.)
        let (wide, high) =
            ((g.bounds[2] - g.bounds[0]) * w.map.side / g.side as f64, (g.bounds[3] - g.bounds[1]) * w.map.side / g.side as f64);
        let from = |p: usize, [x, y]: [f64; 2]| (((p % g.side) as f64 + 0.5) * wide - x).hypot(((p / g.side) as f64 + 0.5) * high - y);
        for k in 1..c.patch_count() {
            let Some(Footprint::Flood { at, level: stood, reach, .. }) = c.patches[k].foot else { continue };
            let under = g.level[k].expect("a flood's patch holds ground under its level");
            assert!(under <= f64::from(stood), "cell {i}: its dead lie under {under} m, the flood stood to {stood} m");
            let (point, reach) = ([0, 1].map(|a| (f64::from(at[a]) - g.bounds[a]) * w.map.side), f64::from(reach));
            for (p, &sample) in ks.iter().enumerate() {
                let h = s.h[sample];
                if g.of[p] as usize == k {
                    assert!(h <= under, "cell {i}: the flood's dead lie on ground at {h} m, over {under} m");
                } else if (g.of[p] == 0 || g.of[p] as usize > k)
                    && pcore::flow::dry_at(&s, &ponds, sample)
                    && from(p, point) < reach - wide.hypot(high)
                {
                    assert!(h >= under, "cell {i}: ground at {h} m, under the flood's dead at {under} m, lives");
                }
            }
            cells += 1;
            hills += (0..ks.len()).any(|p| s.h[ks[p]] >= f64::from(stood) && g.of[p] == 0) as usize;
        }
    }
    assert!(cells > 0 && hills > 0, "of {cells} cells a flood killed plants on, {hills} hold ground over its level that lives");
}

/// A closed hollow keeps the liquid a flood leaves in it (`World::flood`): a deluge that falls on a crater (an impact
/// cut in the inland ground, a pond with a pass) stands in the crater's body, not as a sheet that runs off the cell: of
/// what fell inside its rim the body holds most right after, and as much a month after (it only gains from what runs
/// into it), and the books are kept.
#[test]
fn a_deluge_leaves_its_liquid_in_the_crater_it_falls_in() {
    let mut w = small_world();
    let i = inland(&w);
    let place = centre_of(&w, floor_of(&w, i));
    let r = 0.15 * w.map.side;
    assert_eq!(w.edit(&[Edit { place, act: Act::Impact { radius_m: r, depth_m: 0.4 * r } }]), [true]);
    w.settle();
    let s = w.terrain_samples();
    let pond = s.pond[floor_of(&w, i)];
    assert!(
        pond != pcore::space::network::NONE && s.ponds[pond as usize].pass != pcore::space::network::NONE,
        "the crater is no closed hollow"
    );
    let rim = disc_samples(&w, place, r);
    let (depth, brush) = (1.0, 2.0 * r);
    let fell: f64 = disc_samples(&w, place, brush)
        .iter()
        .filter(|k| rim.contains(k))
        .map(|&k| {
            depth
                * pcore::edit::falloff(
                    w.map.length(pcore::space::terrain::SAMPLE_DEPTH)
                        * ((k % s.across) as f64 + 0.5 - place[0] * (s.across / w.map.w) as f64)
                            .hypot((k / s.across) as f64 + 0.5 - place[1] * (s.across / w.map.w) as f64)
                        / brush,
                )
                * s.area(k)
        })
        .sum();
    drop(s);
    let held = |w: &World| w.pools().iter().find(|p| p.pond == pond as usize).map_or(0.0, |p| p.volume);
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place, act: Act::Rain { radius_m: brush, depth_m: depth } }]), [true]);
    books.assert_kept(&w, 1e-9);
    w.settle();
    let now = held(&w);
    assert!(now > 0.2 * fell, "the crater holds {now} m3 of the {fell} m3 that fell in it");
    pcore::step(&mut w);
    assert!(held(&w) > 0.8 * now, "the crater holds {} m3 a month after, {now} m3 at first", held(&w));
}

/// A coast of `w` and a surge 10 per cent of its highest ground high that comes ashore there from the open low ground.
fn coast_surge(w: &World) -> Edit {
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    Edit {
        place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
        act: Act::Surge { radius_m: 0.3 * w.map.side, depth_m: 0.1 * high, source: Source::Open },
    }
}

/// A flood's course advanced in pieces is the course of one go, bit for bit (`World::begin_course`, `Course::advance`,
/// `World::end_course`): a surge run in seven pieces, a frame drawn after each, leaves the world `World::edit` leaves.
#[test]
fn a_course_in_pieces_is_the_course_of_one_go() {
    let w = small_world();
    let e = coast_surge(&w);
    let mut one = w.clone();
    assert_eq!(one.edit(std::slice::from_ref(&e)), [true]);
    let mut v = w.clone();
    let mut c = v.begin_course(&e).expect("a course");
    let mut whole = c.clone();
    whole.advance(&v, f64::INFINITY);
    for p in 1..=7 {
        c.advance(&v, whole.time() * p as f64 / 7.0);
        assert!(c.frame(&v).time <= whole.time());
    }
    assert!(c.over() && c.time().to_bits() == whole.time().to_bits(), "the pieces end at {} s, one go at {} s", c.time(), whole.time());
    assert!(v.end_course(c));
    assert!(bincode::serialize(&v).expect("a world") == bincode::serialize(&one).expect("a world"), "the pieces leave another world");
}

/// A wave joined to a course under way (`World::join_course`) runs over the liquid the first still moves: two waves of
/// one course, the second come 20 s after the first, flood more of the land than the first alone, and stand no lower
/// at its deepest; a course in pieces with that join at that time is the course of one go, bit for bit; and the books
/// are kept.
#[test]
fn two_waves_of_one_course_flood_farther_and_in_pieces_as_in_one_go() {
    let w = small_world();
    let e = coast_surge(&w);
    let flooded = |w: &World| {
        (w.aftermath.flood.iter().filter(|f| f.1[1] > 0.1).count(), w.aftermath.flood.iter().map(|f| f.1[1]).fold(0.0f32, f32::max))
    };
    let mut one = w.clone();
    assert_eq!(one.edit(std::slice::from_ref(&e)), [true]);
    let (mut two, books) = (w.clone(), Books::now(&w));
    let mut c = two.begin_course(&e).expect("a course");
    c.advance(&two, 20.0);
    let at = c.time();
    assert!(two.join_course(&mut c, &e), "the second wave did not join");
    assert!(two.end_course(c));
    books.assert_kept(&two, 1e-9);
    let ((n1, deep1), (n2, deep2)) = (flooded(&one), flooded(&two));
    assert!(n2 > n1 && deep2 >= deep1, "two waves flood {n2} samples {deep2} m deep at most, one {n1} samples {deep1} m deep");
    let mut v = w.clone();
    let mut c = v.begin_course(&e).expect("a course");
    for p in 1..=4 {
        c.advance(&v, 5.0 * p as f64);
    }
    assert!(c.time().to_bits() == at.to_bits() && v.join_course(&mut c, &e), "the pieces join at {} s, one go at {at} s", c.time());
    while !c.over() {
        c.advance(&v, c.time() + 97.0);
    }
    assert!(v.end_course(c));
    assert!(bincode::serialize(&v).expect("a world") == bincode::serialize(&two).expect("a world"), "the pieces leave another world");
}

/// A dug pond (`Act::Basin`) on high inland ground and a wave of a strike in it (`Source::Ring`) far higher than the
/// pond is deep: the wave stands no higher than the pond holds (`Config::edit_breaking` of its depth), and the liquid
/// it throws over the pond's shore runs down the land below and does not fill it to the pond's level.
#[test]
fn a_wave_in_a_high_pond_is_limited_by_its_depth_and_does_not_fill_the_low_land() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let (place, r, deep) = ([(x0 + x1) / 2.0, (y0 + y1) / 2.0], 0.3 * w.map.side, 5.0);
    assert_eq!(w.edit(&[Edit { place, act: Act::Basin { radius_m: r, depth_m: deep } }]), [true]);
    w.settle();
    let wave = Edit { place, act: Act::Surge { radius_m: r, depth_m: 50.0, source: Source::Ring } };
    let run = ashore(&w, wave.clone()).expect("a pond to rise from");
    assert!(run.height <= w.cfg.edit_breaking * deep + 1e-9, "a wave {} m high in a pond {deep} m deep", run.height);
    let (s, levels) = (w.terrain_samples(), w.pond_levels());
    let floor = disc_samples(&w, place, r).into_iter().min_by(|&a, &b| s.h[a].total_cmp(&s.h[b])).expect("the pond's floor");
    let pond = levels[s.pond[floor] as usize];
    let below: Vec<&(usize, f64, f64)> =
        run.levels.iter().filter(|l| l.2 > 0.0 && s.h[l.0] < pond - w.cfg.edit_runup * run.height).collect();
    assert!(!below.is_empty() && below.iter().all(|l| l.1 < pond), "the low land below the pond stood at its level, or it ran over none");
    drop(s);
    let books = Books::now(&w);
    assert_eq!(w.edit(&[wave]), [true]);
    books.assert_kept(&w, 1e-9);
}

/// Members of a kind of takers placed in a cell.
const MEMBERS: f64 = 1000.0;

/// The fuel a placed member holds, kg.
const STORE_KG: f64 = 0.1;

/// An impact (`Act::Impact`) breaks every taker standing on the land under its blanket, and no others: its cell's slot is
/// emptied, a cell far from it keeps its members, the dead are counted by cause (`BROKEN`) and told for the page
/// (`Settled::slain`), and the books are kept. A blast (`Act::Flatten`) breaks the share of the takers it fells the plants
/// of, and a plain clearing breaks none.
#[test]
fn an_impact_breaks_the_takers_under_its_blanket_and_a_blast_those_it_fells() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let place = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
    let far = worldgen::testkit::dry_lands(&w)
        .into_iter()
        .max_by(|&a, &b| {
            let d = |c: usize| {
                let [x0, y0, x1, y1] = w.map.bounds(c);
                ((x0 + x1) / 2.0 - place[0]).hypot((y0 + y1) / 2.0 - place[1])
            };
            d(a).total_cmp(&d(b))
        })
        .expect("dry land");
    for c in [i, far] {
        worldgen::testkit::takers(&mut w, c, 1, (MEMBERS, STORE_KG));
    }
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place, act: Act::Impact { radius_m: 0.5 * w.map.side, depth_m: 40.0 } }]), [true]);
    books.assert_kept(&w, 1e-9);
    assert!(members(&w, i) == 0.0 && !w.life.cell_at(i).fauna.any(), "{} members under the blanket", members(&w, i));
    assert_eq!(members(&w, far), MEMBERS);
    assert_eq!(w.counts.takers_died[pcore::life::BROKEN as usize], MEMBERS);
    let slain = w.settle().slain;
    books.assert_kept(&w, 1e-9);
    assert!(slain.len() == 1 && slain[0].cell == i as u32 && slain[0].members == MEMBERS && slain[0].lies.is_none(), "told {slain:?}");
    worldgen::testkit::takers(&mut w, i, 1, (MEMBERS, STORE_KG));
    assert_eq!(w.edit(&[Edit { place, act: Act::Clear { share: 0.5, about: place } }]), [true]);
    assert_eq!(members(&w, i), MEMBERS, "a clearing breaks no taker");
    assert_eq!(w.edit(&[Edit { place, act: Act::Flatten { share: 0.5, from: [place[0], place[1] + 3.0] } }]), [true]);
    books.assert_within(&w, 1e-9, 1e-9);
    assert!((members(&w, i) - 0.5 * MEMBERS).abs() < 1e-9 && w.life.cell_at(i).fauna.any(), "{} members left of {MEMBERS}", members(&w, i));
}
