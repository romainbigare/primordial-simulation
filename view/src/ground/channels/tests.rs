//! The channels as a shell draws them (`channels`, `bends`, `belt`): a texel names the channel whose line it measures,
//! a channel's line runs on unbroken from sample to sample, and its bends stay in their belt.

use super::super::bends::{Bends, Reaches, BEND_MOST};
use super::super::lines::{held, kept_points, LineBook};
use super::super::stems::points;
use super::{code, most_drained, to_segment, Channels, Law, Window, NO_CHANNEL_M, STEP_MOST};
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use std::sync::Arc;

/// The samples of the island of seed 1, 16 x 16 squares, the metres a sample takes, and the default channel law.
fn island() -> (Arc<Samples>, f64, Law) {
    let cfg = pcore::Config::default();
    let (map, terrain) = worldgen::terrain::island_ground(1, (16, 16), pcore::space::terrain::Shape::One, &cfg.phys);
    let s = terrain.samples(1, &map, (cfg.lat_south, cfg.lat_north));
    (s, map.sample_m(), Law::of(&cfg.phys))
}

/// The depth of the island's samples below a block.
fn sample_depth() -> u8 {
    worldgen::terrain::island(16, 16).sample_depth()
}

/// The reaches of the island's channels through the points `at`.
fn reaches<'a>(s: &'a Samples, at: &'a [[f64; 2]], metres: f64, law: Law) -> Reaches<'a> {
    Reaches { seed: 1, s, at, law, metres }
}

/// The depth of the tiles whose texels are `LINE_TEXEL_M` m, the finest, for samples of `metres`; and the depth `steps` doublings of the
/// texel coarser.
fn finest(metres: f64) -> u8 {
    sample_depth() + metres.log2().round() as u8
}

/// The numbers of a texel in a tile's second plane.
const SECOND: usize = 4;

/// Texels this many samples a side: fine enough to draw the bends of the larger channels.
const TEXEL_SAMPLES: f64 = 1.0 / 128.0;

/// Each texel a tile holds a channel's line in names the sample whose line it holds the distance to: the distance
/// from the texel's centre to that sample's own line is the texel's (so the discharge a shell reads there is the
/// channel's own), and the sample comes back from the texel's step as a shell finds it. A channel has one line: the
/// tiles of every texel, a fine one and coarser ones, measure their texels against the same polyline.
#[test]
fn a_texel_names_the_channel_it_measures() {
    let (s, metres, law) = island();
    let at = points(&s, &super::super::shore::Shore::new(&s)).0;
    let r = reaches(&s, &at, metres, law);
    let bends = Bends::new(&r);
    let none = vec![false; s.up.len()];
    let lines = LineBook::default();
    // A window about the sample the most drains through, its outlet's river.
    let most = (0..s.up.len()).filter(|&q| s.to[q] != NONE).max_by(|&a, &b| s.up[a].total_cmp(&s.up[b])).expect("a river");
    let mut named = 0;
    for k in [TEXEL_SAMPLES, 8.0 * TEXEL_SAMPLES, 64.0 * TEXEL_SAMPLES] {
        let ch = Channels::new(r, &bends, &none, &lines, most_drained(&s), sample_depth() + (1.0 / k).log2().round() as u8, finest(metres));
        let [x0, y0] = [((most % s.across) as f64 / k) as i64 - 64, ((most / s.across) as f64 / k) as i64 - 64];
        let f = ch.field(Window { x0, y0, wide: 128, high: 128, k });
        for (i, &q) in f.sample.iter().enumerate().filter(|p| *p.1 != NONE && f.dist[p.0].abs() < NO_CHANNEL_M) {
            let texel = [x0 + (i % 128) as i64, y0 + (i / 128) as i64];
            let at = [(texel[0] as f64 + 0.5) * k, (texel[1] as f64 + 0.5) * k];
            let pts = &ch.line(q as usize).expect("a channel").line;
            let own = pts.windows(2).map(|w| to_segment(at, w[0].p, w[1].p).1.sqrt()).fold(f64::INFINITY, f64::min) * metres;
            assert!((f.dist[i].abs() - own).abs() < 1e-9, "texel {texel:?}: {} m against {own} m to its own sample's line", f.dist[i]);
            let c = code(&s, texel, k, q) as i64 - 1;
            let side = 2 * STEP_MOST + 1;
            let back = |t: i64, step: i64| ((t as f64 + 0.5) * k).floor() as i64 + step - STEP_MOST;
            assert_eq!((back(texel[1], c / side) * s.across as i64 + back(texel[0], c % side)) as u32, q, "texel {texel:?}");
            named += 1;
        }
    }
    assert!(named > 300, "{named} texels hold a channel");
}

/// Where a sample is the main one upstream of the next, its line ends where the next one's begins, its bends and all,
/// and the length along the channel runs on: a river's line has no break. Some of the island's channels sway, and none
/// farther from its curve than `BEND_MOST`.
#[test]
fn a_channels_line_runs_on_from_sample_to_sample() {
    let (s, metres, law) = island();
    let at = points(&s, &super::super::shore::Shore::new(&s)).0;
    let r = reaches(&s, &at, metres, law);
    let bends = Bends::new(&r);
    let none = vec![false; s.up.len()];
    let lines = LineBook::default();
    let ch = Channels::new(r, &bends, &none, &lines, most_drained(&s), finest(metres), finest(metres));
    let (mut joints, mut bent) = (0, 0);
    for k in (0..s.up.len()).filter(|&k| s.to[k] != NONE && s.main[s.to[k] as usize] == k as u32) {
        let (own, next) = (ch.piece(k).expect("a channel").line, ch.piece(s.to[k] as usize).expect("a channel").line);
        let (a, b) = (own[own.len() - 1], next[0]);
        let gap = (a.p[0] - b.p[0]).hypot(a.p[1] - b.p[1]) * metres;
        assert!(gap < 1e-6, "sample {k}: a gap of {gap} m to the next");
        assert!((a.swing - b.swing).abs() < 1e-6, "sample {k}: bend jumps from {} to {} m", a.swing, b.swing);
        assert!((a.s - b.s).abs() < 1e-3, "sample {k}: its line ends {} m along, the next starts {} m along", a.s, b.s);
        let frame = r.frame(k).expect("a channel");
        let off = own
            .iter()
            .map(|v| {
                (0..=64)
                    .map(|i| {
                        let q = frame.at(frame.len() * i as f64 / 64.0, 0.0);
                        (v.p[0] - q[0]).hypot(v.p[1] - q[1])
                    })
                    .fold(f64::INFINITY, f64::min)
            })
            .fold(0.0, f64::max);
        assert!(off <= BEND_MOST + 0.05, "sample {k}: its line lies {off} samples from its curve");
        bent += (off > 0.01) as usize;
        joints += 1;
    }
    assert!(joints > 1000, "{joints} joints");
    assert!(bent > 20, "{bent} pieces bend");
}

/// The points of a line are kept so that each one left out lies within the tolerance of the line kept, the ends stay, and a curve is drawn in fewer points than it is found in.
#[test]
fn a_line_keeps_the_points_that_shape_it() {
    let curve: Vec<[f64; 2]> =
        (0..400).map(|i| [i as f64 * 0.01, 0.3 * (i as f64 * 0.05).sin() + 0.002 * (i as f64 * 1.7).sin()]).collect();
    let tolerance = 0.01;
    let keep = kept_points(&curve, tolerance);
    assert!(keep[0] && keep[curve.len() - 1]);
    let drawn: Vec<[f64; 2]> = curve.iter().zip(&keep).filter(|c| *c.1).map(|c| *c.0).collect();
    assert!(drawn.len() < curve.len() / 4, "{} of {} points kept", drawn.len(), curve.len());
    for p in &curve {
        let off = drawn.windows(2).map(|w| to_segment(*p, w[0], w[1]).1.sqrt()).fold(f64::INFINITY, f64::min);
        assert!(off <= tolerance + 1e-12, "a point lies {off} from the line kept");
    }
}

/// A channel's line as a tile of texels of `t` m draws it lies within its tolerance (`Channels::tolerance`, an eighth of `t`) of the line laid at the
/// finest texels, both ways (every point of either lies that near the other), over the island's channels, from the finest tile to
/// one of 64 times the texels, and has fewer points: the bends a piece leaves out swing within their share of it (`Channels::piece`), the points
/// left out lie within the rest (`Drawn::simplified`).
#[test]
fn a_line_as_drawn_lies_within_the_tolerance_of_the_line_at_the_finest_texels() {
    let (s, metres, law) = island();
    let at = points(&s, &super::super::shore::Shore::new(&s)).0;
    let r = reaches(&s, &at, metres, law);
    let bends = Bends::new(&r);
    let none = vec![false; s.up.len()];
    let fine = finest(metres);
    let book = LineBook::default();
    let reference = Channels::new(r, &bends, &none, &book, most_drained(&s), fine, fine);
    let off = |p: &[f64; 2], line: &[[f64; 2]]| line.windows(2).map(|w| to_segment(*p, w[0], w[1]).1.sqrt()).fold(f64::INFINITY, f64::min);
    let points = |d: &super::super::lines::Drawn| d.line.iter().map(|v| v.p).collect::<Vec<_>>();
    let (mut found, mut drawn, mut worst) = (0, 0, 0f64);
    for depth in (fine - 6..=fine).step_by(2) {
        let lines = LineBook::default();
        let ch = Channels::new(r, &bends, &none, &lines, most_drained(&s), depth, fine);
        // (The tolerance of the line at the finest texels is the reference's own.)
        let tolerance = (ch.tolerance() + reference.tolerance()) / metres;
        let mut worst_here = 0f64;
        // (A channel that runs on into the next one's is drawn as its own piece alone.)
        for k in (0..s.up.len()).filter(|&k| s.to[k] != NONE && s.main[s.to[k] as usize] == k as u32).step_by(7) {
            let (was, now) = (reference.line(k).expect("a channel"), ch.line(k).expect("a channel"));
            let (was, now) = (points(&was), points(&now));
            for p in &was {
                worst_here = worst_here.max(off(p, &now));
            }
            for p in &now {
                worst_here = worst_here.max(off(p, &was));
            }
            if depth == fine - 6 {
                (found, drawn) = (found + was.len(), drawn + now.len());
            }
        }
        assert!(worst_here <= tolerance, "tiles of depth {depth}: a point lies {worst_here} samples from the other line, over {tolerance}");
        worst = worst.max(worst_here * metres);
    }
    assert!(worst > 0.0, "the lines differ");
    assert!(drawn * 4 < found, "{drawn} points drawn of {found} at the finest texels");
}

/// The shore drawn smooth (`shore`) moves the line where the samples' ground crosses its level, not the area under it:
/// over the island the area under the level moves by under 0.3 of a sample times the shore's length (a blur shrinks what
/// bulges: an island and its capes).
#[test]
fn the_smooth_shore_keeps_the_area_under_the_level() {
    let (s, _, _) = island();
    let shore = super::super::shore::Shore::new(&s);
    // Points a quarter of a sample apart; the samples' ground blended between their centres.
    const PER: usize = 4;
    let at = |c: i64, r: i64| s.h[r.clamp(0, s.down as i64 - 1) as usize * s.across + c.clamp(0, s.across as i64 - 1) as usize];
    let h = |p: [f64; 2]| {
        let (u, v) = (p[0] - 0.5, p[1] - 0.5);
        let (c, r, fu, fv) = (u.floor() as i64, v.floor() as i64, u - u.floor(), v - v.floor());
        (at(c, r) * (1.0 - fu) + at(c + 1, r) * fu) * (1.0 - fv) + (at(c, r + 1) * (1.0 - fu) + at(c + 1, r + 1) * fu) * fv
    };
    let (mut moved, mut crossings) = (0i64, 0i64);
    for y in 0..s.down * PER {
        let mut last = None;
        for x in 0..s.across * PER {
            let p = [(x as f64 + 0.5) / PER as f64, (y as f64 + 0.5) / PER as f64];
            let by = shore.beside(p);
            if by.level.is_nan() {
                last = None;
                continue;
            }
            let under = h(p) < by.level;
            moved += (shore.ground(p, |_| h(p), &by, [0.0; 2]).0 < by.level) as i64 - under as i64;
            crossings += (last.is_some_and(|l| l != under)) as i64;
            last = Some(under);
        }
    }
    // The shore's length, samples: at least its crossings of the rows over the rows a sample.
    let (length, area) = (crossings as f64 / PER as f64, moved as f64 / (PER * PER) as f64);
    assert!(length > 100.0, "a shore of {length} samples");
    assert!(area.abs() < 0.3 * length, "the area under the level moves by {area} samples² along a shore of {length} samples");
}

/// A ground made again after edits shaped the world's ground (`Ground::rebuild`) is the ground made anew on the same
/// samples: its points, shore, texture and tiles are the same to the last bit, though it finds the shore, the points
/// and the texture of each sample and the pieces of the channels again only where they may read what changed; and so
/// is the cells' table found again (`Table::update`). Two strokes, the second made again from the first's ground.
#[test]
fn a_ground_made_again_is_the_ground_made_anew() {
    use pcore::edit::{Act, Edit};
    let mut w = worldgen::testkit::small_world();
    let s = w.terrain_samples();
    // A place on a channel: the sample the most drains through that lies in no pond and has land round it.
    let k = (0..s.h.len())
        .filter(|&k| s.pond[k] == NONE && s.to[k] != NONE && s.h[k] > 0.0)
        .max_by(|&a, &b| s.up[a].total_cmp(&s.up[b]))
        .unwrap();
    let per = (s.across / w.map.w) as f64;
    let place = [((k % s.across) as f64 + 0.5) / per, ((k / s.across) as f64 + 0.5) / per];
    drop(s);
    // A stroke settled; the relief the world's samples will be built from, told before it settles (its ground worn, as
    // settling wears it), is the one they are built from (none before the world's first build of its offsets).
    let stroke = |w: &mut pcore::World, height_m: f64| {
        w.edit(&[Edit { place, act: Act::Ground { radius_m: 0.3 * w.map.side, height_m, stroke_m: 0.0, make: 0 } }]);
        w.wear_edits();
        let told = super::super::Ground::settled_relief_bytes(w);
        w.settle();
        assert!(told.as_ref().is_none_or(|r| *r == super::super::Ground::relief_bytes(w)), "the relief told before the world settled");
        told.is_some()
    };
    stroke(&mut w, 20.0);
    let (mut again, mut table) = (super::super::Ground::of(&w), crate::Table::new(&w));
    assert!(stroke(&mut w, -10.0), "the second stroke's relief is told before it settles");
    table.update(&w);
    // (By their bits: the level of an empty place of the ponds' list is NaN.)
    let numbers = |t: &crate::Table| {
        let rows = t.frame(&w).1;
        let all = [&rows.cells, &rows.ponds, &rows.fetch, &t.discharge(&w)];
        all.map(|v| v.iter().map(|x| x.to_bits()).collect::<Vec<u32>>())
    };
    assert!(numbers(&table) == numbers(&crate::Table::new(&w)), "the cells' table found again");
    let colours = vec![[0.5; 3]; w.terrain.makes.len()];
    let mut resident = again.rock(&colours);
    again.rebuild_from(&super::super::Ground::relief_bytes(&w)).expect("the relief");
    // (A shell hands the levels of the world's ponds after each build, as the table holds them.)
    again.stand(&crate::table::drawn_levels(&w).expect("the world's liquid"));
    let anew = super::super::Ground::of(&w);
    let ((from, to), band) = again.rock_rows(&colours);
    let plane = resident.len() / 4;
    let band_plane = band.len() / 4;
    let stride = 4 * again.samples.across;
    for p in 0..4 {
        resident[p * plane + from * stride..p * plane + to * stride].copy_from_slice(&band[p * band_plane..(p + 1) * band_plane]);
    }
    assert_eq!(resident, again.rock(&colours), "regional rock updates reproduce all four planes");
    assert_eq!(again.rock_rows(&colours).0, (0, 0), "rock rows are consumed");
    let dry = |g: &super::super::Ground| (0..g.samples.h.len()).map(|k| g.shore.dry_at(k)).collect::<Vec<bool>>();
    assert!(again.at == anew.at && again.raw == anew.raw && dry(&again) == dry(&anew), "the points and the shore");
    assert!(again.rock(&colours) == anew.rock(&colours), "the rock and the texture");
    let depths = super::super::depths(&w.map);
    for depth in [*depths.start(), depths.start() + 2] {
        let tiles = 1i64 << (depth - depths.start());
        for (tx, ty) in (0..tiles).flat_map(|y| (0..tiles).map(move |x| (x, y))) {
            assert!(again.tile(depth, tx, ty) == anew.tile(depth, tx, ty), "tile {tx}, {ty} of depth {depth}");
        }
    }
}

/// A pond's shore is drawn at the level its liquid stands at: a pond that holds none names no texel and its ground is
/// drawn as land's; told it is full again, the ground is the ground made with every pond full.
#[test]
fn a_dry_pond_draws_no_shore() {
    let w = worldgen::testkit::small_world();
    let s = w.terrain_samples();
    let make = || {
        super::super::Ground::on(
            w.terrain.seed,
            (w.map.clone(), w.terrain.clone(), (w.cfg.lat_south, w.cfg.lat_north)),
            (&w.cfg.phys, w.cfg.gravity),
            s.clone(),
        )
    };
    let (full, mut g) = (make(), make());
    let q = (0..s.ponds.len())
        .filter(|&q| s.ponds[q].pass != NONE)
        .max_by_key(|&q| s.pond.iter().filter(|&&p| p as usize == q).count())
        .expect("a closed pond");
    let passes: Vec<f64> = s.ponds.iter().map(|p| p.level).collect();
    let mut dry = passes.clone();
    dry[q] = f64::NAN;
    assert!(g.stand(&dry).contains(&true), "a pond that dried changes its tiles");
    let colours = vec![[0.5; 3]; w.terrain.makes.len()];
    let _ = g.rock_rows(&colours);
    assert!(!g.stand(&dry).contains(&true), "unchanged levels leave the shore alone");
    assert_eq!(g.rock_rows(&colours).0, (0, 0), "unchanged levels leave no pending rock rows");
    let depth = super::super::depths(&w.map).start() + 2;
    let side = super::super::TILE + 2 * super::super::GUTTER;
    let tiles: Vec<(i64, i64)> = (0..4).flat_map(|y| (0..4).map(move |x| (x, y))).collect();
    for &(tx, ty) in &tiles {
        let t = g.tile(depth, tx, ty);
        assert!(
            (0..side * side).all(|i| super::super::unhalf(t[4 * side * side + SECOND * i + 1]) as usize != q + 1),
            "tile {tx}, {ty} names the dry pond"
        );
    }
    assert!(g.stand(&passes).contains(&true), "a pond full again changes its tiles");
    for &(tx, ty) in &tiles {
        assert!(g.tile(depth, tx, ty) == full.tile(depth, tx, ty), "tile {tx}, {ty} of the ponds full again");
    }
}

#[test]
fn a_tile_draws_a_sway_by_the_texels_it_takes() {
    // The same share at every level of tiles for a sway of the same texels: none under 6 texels, whole from 12.
    for texel in [0.5, 1.0, 2.0, 4.0, 8.0] {
        assert_eq!(held(5.0 * texel, texel), 0.0);
        assert_eq!(held(12.0 * texel, texel), 1.0);
        let (a, b) = (held(8.0 * texel, texel), held(10.0 * texel, texel));
        assert!(0.0 < a && a < b && b < 1.0);
        assert_eq!(a, held(16.0 * texel, 2.0 * texel));
    }
}

/// Both channels must remain available at the join. The smaller may be dry this month, or much narrower than
/// a texel, so its proximity to the centre of a texel cannot decide what runs through the rest of that texel.
#[test]
fn both_lines_reach_the_join() {
    let (s, metres, law) = island();
    let at = points(&s, &super::super::shore::Shore::new(&s)).0;
    let r = reaches(&s, &at, metres, law);
    let bends = Bends::new(&r);
    let none = vec![false; s.up.len()];
    let lines = LineBook::default();
    let depth = finest(metres);
    let ch = Channels::new(r, &bends, &none, &lines, most_drained(&s), depth, depth);
    let k = 2.0_f64.powi(i32::from(sample_depth()) - i32::from(depth));
    let mut checked = 0;
    let mut paired = 0;
    for (q, &to) in s.to.iter().enumerate() {
        if to == NONE || s.main[to as usize] == q as u32 || s.up[to as usize] < 10.0 * s.up[q] {
            continue;
        }
        let Some(line) = ch.line(q) else { continue };
        let Some(main) = ch.line(to as usize) else { continue };
        let p = line.line.last().unwrap().p;
        if !main.line.iter().any(|v| (p[0] - v.p[0]).hypot(p[1] - v.p[1]) < 1e-8) {
            continue;
        }
        let [x0, y0] = p.map(|v| (v / k).floor() as i64);
        let f = ch.field(Window { x0, y0, wide: 1, high: 1, k });
        // Even when several tributaries empty at the same point, retain the trunk and a distinct incoming line.
        assert_ne!(f.sample[0], NONE);
        assert_eq!(bends.head(f.sample[0] as usize), bends.head(to as usize), "lost trunk at {q} into {to}");
        assert_ne!(f.other[0], NONE);
        assert_ne!(bends.head(f.other[0] as usize), bends.head(to as usize));
        if bends.head(f.other[0] as usize) == bends.head(q) {
            paired += 1;
            let [a, b] = f.pieces[f.other_seg[0]];
            let gap = to_segment(p, a.p, b.p).1.sqrt();
            assert!(gap <= std::f64::consts::SQRT_2 * k, "tributary {q} ends {gap} samples from its stored segment");
        } else {
            // A third line may win the second slot only if it also reaches this texel.
            assert!(f.other_dist[0].abs() <= r.bed_of(f.other[0] as usize).0 * 0.5 + k * metres * super::HALF_DIAGONAL);
        }
        checked += 1;
    }
    assert!(checked > 1000 && paired > checked / 2, "{paired} direct pairs at {checked} joins");
}
