//! The sheet a surge leaves on the land, and the flood that fills it to its level.

use crate::support::{built, centre_of, floor_of, over_the_land, planted, plants, rained};
use pcore::edit::{Act, Edit, Source};
use pcore::World;
use worldgen::testkit::{inland, small_world, Books};

/// The liquid of a surge stands over the land it floods (`flow::lay_sheet`) through the edits' settling, with a level over
/// the ground of the cells it covers; the month's passes run it off a share at a time.
#[test]
fn a_surge_leaves_a_sheet_that_the_next_month_runs_off() {
    let mut w = small_world();
    let i = inland(&w);
    let [x0, y0, x1, y1] = w.map.bounds(i);
    let all: Vec<usize> = (0..w.mesh.cells().n()).collect();
    let depth = over_the_land(&w);
    assert_eq!(
        w.edit(&[Edit {
            place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
            act: Act::Surge { radius_m: 0.4 * w.map.side, depth_m: depth, source: Source::Open }
        }]),
        [true]
    );
    w.settle();
    let stands = |w: &World| pcore::flow::sheet_levels(w, &all).iter().filter(|&&l| l > 0.0).count();
    let depth = |w: &World| pcore::flow::sheet_depths(w).iter().map(|d| d.1).sum::<f64>();
    assert!(stands(&w) > 0, "no sheet stands over the flooded land");
    let first = depth(&w);
    pcore::step(&mut w);
    let later = depth(&w);
    assert!(later < 0.6 * first, "the sheet is {later} m deep over the cells after the month's pass, {first} m before");
    for _ in 0..6 {
        pcore::step(&mut w);
    }
    assert!(depth(&w) < 0.1 * first, "the sheet is still {} m deep after seven months", depth(&w));
}

/// The flood a surge leaves at a coast is the land's (`Aftermath::flood`): each sample it names is land, out of the open
/// liquid and the ponds, and no deeper over its channel's bed than the surge's level over the planet's
/// (`Config::edit_runup` × its height) stands over the bed. It lays no more than `Config::edit_deposit_m` of ground on
/// the land. A second surge as high at once runs over what the first left: its liquid stands no higher (the waves do
/// not stack), the sheet left holds no less, and the books are kept.
#[test]
fn a_surge_floods_the_land_to_its_level_and_a_second_one_stands_no_higher() {
    let mut w = small_world();
    let n = w.mesh.cells().n();
    let coast = (0..n).find(|&i| w.is_land(i) && w.mesh.cells().around(i).1.iter().any(|&m| !w.is_land(m as usize))).expect("a coast");
    let [x0, y0, x1, y1] = w.map.bounds(coast);
    let high = w.terrain_samples().h.iter().fold(0.0f64, |a, &h| a.max(h));
    let surge = Edit {
        place: [(x0 + x1) / 2.0, (y0 + y1) / 2.0],
        act: Act::Surge { radius_m: 0.3 * w.map.side, depth_m: 0.1 * high, source: Source::Open },
    };
    let (books, was) = (Books::now(&w), built(&w));
    let level = w.cfg.edit_runup * 0.1 * high;
    let below = |w: &World| {
        let (s, levels) = (w.terrain_samples(), w.pond_levels());
        let wet = |k: usize| {
            s.pond[k] != pcore::space::network::NONE && levels.get(s.pond[k] as usize).is_some_and(|&l| l.is_finite() && l >= s.h[k])
        };
        assert!(!w.aftermath.flood.is_empty(), "it flooded no land");
        for &(k, [_, deep, _, _]) in &w.aftermath.flood {
            let k = k as usize;
            assert!(s.h[k] > 0.0 && !wet(k), "sample {k} at {} m is flooded under standing liquid", s.h[k]);
            let bed = w.channel(w.cell_under(centre_of(w, k)), w.discharge.get(k).map_or(0.0, |&q| q as f64)).depth;
            assert!(
                (deep as f64) <= level - s.h[k] + bed + 1e-3,
                "sample {k} at {} m flooded {deep} m deep over its bed by a level of {level} m",
                s.h[k]
            );
        }
    };
    assert_eq!(w.edit(std::slice::from_ref(&surge)), [true]);
    below(&w);
    let sheet = |w: &World| pcore::flow::sheet_depths(w).iter().map(|d| d.1 * w.mesh.cells().area()[d.0 as usize]).sum::<f64>();
    let (first, s) = (sheet(&w), w.terrain_samples());
    let on: Vec<f64> = built(&w).iter().zip(&was).map(|(a, b)| a - b).collect();
    let laid = on.iter().enumerate().filter(|&(k, _)| s.h[k] > 0.0).fold(0.0f64, |a, (_, &m)| a.max(m));
    assert!(laid > 0.0 && laid <= w.cfg.edit_deposit_m + 1e-9, "it laid {laid} m on the land, at most {} m", w.cfg.edit_deposit_m);
    drop(s);
    assert_eq!(w.edit(&[surge]), [true]);
    books.assert_kept(&w, 1e-9);
    below(&w);
    let second = sheet(&w);
    assert!(second >= first, "the sheet holds {second} m3 after a second surge, {first} m3 after the first");
}

/// Two floods of a cell, the first drowning nearly all its land: the first's patch of the drowned takes all the land
/// samples and the second's is left none (`inside::patch_ground`), which holds no sample.
#[test]
fn a_flood_patch_left_no_land_holds_none() {
    let mut w = small_world();
    worldgen::life::soil(&mut w, &worldgen::chemistry0().1.soil);
    let i = inland(&w);
    worldgen::testkit::cover(&mut w, i, 30.0);
    let foot = Some(pcore::cover::Footprint::Flood {
        at: centre_of(&w, floor_of(&w, i)).map(|v| v as f32),
        level: 1e4,
        tilt: [0.0; 2],
        reach: 1e6,
    });
    assert!(w.drown(i, 0.9999, foot).is_some() && w.drown(i, 0.0001, foot).is_some());
    let (g, c) = (pcore::inside::patch_ground(&w, i), w.life.cover(i));
    let last = c.patch_count() - 1;
    assert!(c.patches[last].foot == foot && g.of.iter().all(|&p| p as usize != last), "the last flood's patch holds ground");
}

/// The piece of its time a course is run by between two frames, s: an hour of a deluge of a day.
const PIECE_S: f64 = 3600.0;

/// A deluge on dry inland ground floods it with no open liquid near (`Act::Rain`), run as a course in pieces: while it
/// runs, a stream past its brush carries a channel's swell (`Frame::channel` from `flow::FLOOD_LEAST_M3S` on); once laid
/// the books are kept, a flood stands on its land (`Aftermath::flood`, a sheet over the cells), and the channels it
/// swells (`flow::flood_channels`) are those of its course's last frame (`flow::swollen`), so they do not change at the
/// laying; it drowns more of the plants the deeper it is, and the months' passes run its sheet off and its channels
/// fall back.
#[test]
fn a_deluge_inland_floods_swells_the_channels_drowns_by_depth_and_drains() {
    let mut w = planted();
    let (centre, before, books) = (floor_of(&w, inland(&w)), plants(&w), Books::now(&w));
    let mut c =
        w.begin_course(&Edit { place: centre_of(&w, centre), act: Act::Rain { radius_m: 1500.0, depth_m: 0.5 } }).expect("a course");
    let s = w.terrain_samples();
    let far = |k: usize| {
        s.h[k] < s.h[centre]
            && w.map.length(pcore::space::terrain::SAMPLE_DEPTH)
                * ((k % s.across) as f64 - (centre % s.across) as f64).hypot((k / s.across) as f64 - (centre / s.across) as f64)
                > 1500.0
    };
    let swells = |f: &pcore::edit::Frame| -> Vec<(usize, f64)> {
        (0..f.channel.len())
            .filter(|&at| f.channel[at] as f64 >= pcore::flow::FLOOD_LEAST_M3S)
            .map(|at| ((f.first[1] + at / f.across) * s.across + f.first[0] + at % f.across, f.channel[at] as f64))
            .collect()
    };
    let mut swelled_far = false;
    while !c.over() {
        c.advance(&w, c.time() + PIECE_S);
        swelled_far |= swells(&c.frame(&w)).iter().any(|p| far(p.0));
    }
    assert!(swelled_far, "no stream past the brush swells its channel while the deluge runs");
    let last = swells(&c.frame(&w));
    drop(s);
    assert!(w.end_course(c));
    books.assert_kept(&w, 1e-9);
    assert!(w.aftermath.flood.iter().any(|f| f.1[0] > 0.1), "no flood stands over 10 cm deep");
    let laid = pcore::flow::flood_channels(&w);
    assert_eq!(
        laid.iter().map(|p| p.0 as usize).collect::<Vec<_>>(),
        last.iter().map(|p| p.0).collect::<Vec<_>>(),
        "the laid world swells other channels than the course's last frame"
    );
    for (&(k, now, _), &(_, q)) in laid.iter().zip(&last) {
        let ran = pcore::flow::swollen(&w, k as usize, q);
        assert!(
            (now.width - ran.width).abs() <= 1e-6 * ran.width && (now.depth - ran.depth).abs() <= 1e-6 * ran.depth,
            "at the sample {k} the course's last flow swells a channel {} m wide, {} m deep, the laid world {} m, {} m",
            ran.width,
            ran.depth,
            now.width,
            now.depth
        );
    }
    w.settle();
    books.assert_kept(&w, 1e-9);
    let (light, _, light_before, _) = rained(0.1);
    let (killed, light_killed) = (1.0 - plants(&w) / before, 1.0 - plants(&light) / light_before);
    assert!(killed > light_killed && killed > 0.0, "a deluge of 0.5 m killed {killed} of the plants, of 0.1 m {light_killed}");
    let depth = |w: &World| pcore::flow::sheet_depths(w).iter().map(|d| d.1).sum::<f64>();
    let first = depth(&w);
    assert!(first > 0.0, "no sheet stands");
    for _ in 0..3 {
        pcore::step(&mut w);
    }
    assert!(depth(&w) < 0.1 * first, "the sheet is {} m deep after three months, {first} m at first", depth(&w));
    assert!(pcore::flow::flood_channels(&w).len() < laid.len(), "the swollen channels do not fall back");
}

/// The mud a flood's liquid carries down the channels (`flow::flood_runs`): never above the sheet's load, falling where no
/// more sheet drains in, and mixed by flow with a channel's own load: a mean, never above its largest source.
#[test]
fn a_channel_mixes_a_floods_mud_by_flow_and_it_settles_downstream() {
    let w = small_world();
    let s = w.terrain_samples();
    let head = (0..s.h.len())
        .filter(|&k| s.h[k] > 0.0 && s.to[k] != pcore::space::network::NONE)
        .max_by(|&a, &b| s.h[a].total_cmp(&s.h[b]))
        .expect("land");
    let runs = pcore::flow::flood_runs(&s, std::iter::once((head, 1e7)), 1e6, 2000.0);
    let sheet = f64::from(pcore::flow::SHEET_LOAD_G);
    let mut at = head;
    let mut was = runs[at].load();
    assert!((was - sheet).abs() < 1e-9, "the sheet drains at {was} g/m3");
    while s.to[at] != pcore::space::network::NONE && s.h[at] > 0.0 {
        at = s.to[at] as usize;
        let liquid = runs[at];
        assert!(liquid.m3s > 0.0 && liquid.load() < was, "the mud does not settle downstream: {} after {was}", liquid.load());
        was = liquid.load();
        for (own, base) in [(3.0, 0.0), (3.0, 1.0), (3.0, 500.0), (400.0, 2.0)] {
            let mixed = liquid.mixed(own, base);
            let (low, high) = (own.min(liquid.load()), own.max(liquid.load()));
            assert!(mixed >= low - 1e-9 && mixed <= high + 1e-9, "{mixed} is no mean of {own} and {}", liquid.load());
        }
        assert_eq!(pcore::flow::FloodFlow::default().mixed(3.0, 5.0), 3.0, "a channel no flood reaches keeps its load");
    }
    assert_ne!(at, head, "the liquid ran nowhere");
}

/// The mud a flood leaves on the land keeps its own fading time (`Config::edit_silt_days`): the first month's pass does
/// not wipe it, it fades month by month and is gone at last; the books are kept as it drains.
#[test]
fn a_floods_mud_fades_over_months() {
    let mut w = planted();
    let at = floor_of(&w, inland(&w));
    let books = Books::now(&w);
    assert_eq!(w.edit(&[Edit { place: centre_of(&w, at), act: Act::Rain { radius_m: 1500.0, depth_m: 0.5 } }]), [true]);
    books.assert_kept(&w, 1e-9);
    let mud = |w: &World| w.aftermath.flood.iter().map(|f| f64::from(f.1[3])).fold(0.0, f64::max);
    assert_eq!(mud(&w), 1.0, "a flood leaves its mud");
    let kept = (-30.0 * pcore::units::DAY / (w.cfg.edit_silt_days * pcore::units::DAY)).exp();
    let mut was = 1.0;
    for month in 1..=2 {
        pcore::step(&mut w);
        let now = mud(&w);
        assert!(now > 0.0 && now < was, "after month {month} the mud is {now}, it was {was}");
        was = now;
    }
    assert!((was - kept * kept).abs() < 0.05, "two months leave {was} of the mud, not about {}", kept * kept);
    for _ in 0..3 {
        pcore::step(&mut w);
    }
    assert_eq!(mud(&w), 0.0, "the mud never ends");
}
