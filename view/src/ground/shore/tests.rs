use super::{Beside, Shore, NONE};
use pcore::space::samples::Samples;

/// The height drawn at `p` whose own height is `h`, m, beside all the ponds about it.
fn drawn(shore: &Shore, p: [f64; 2], h: f64) -> f64 {
    let by = shore.beside(p);
    let of = |b: &Beside| shore.drawn(p, h, b, [0.0; 2]).0;
    let blended = shore.ponds_about(&by).map(|ponds| ponds.map(|(b, w)| w * of(&b)).sum::<f64>() / by.share);
    blended.unwrap_or_else(|| of(&by))
}

/// The own height at `p`, even between the samples' centres.
fn own(s: &Samples, p: [f64; 2]) -> f64 {
    let (u, w) = ((p[0] - 0.5).max(0.0), (p[1] - 0.5).max(0.0));
    let at = |c: f64, r: f64| s.h[(r as usize).min(s.down - 1) * s.across + (c as usize).min(s.across - 1)];
    let (fx, fy) = (u.fract(), w.fract());
    (at(u, w) * (1.0 - fx) + at(u + 1.0, w) * fx) * (1.0 - fy) + (at(u, w + 1.0) * (1.0 - fx) + at(u + 1.0, w + 1.0) * fx) * fy
}

/// The shore drawn has no step: not across a line through the samples' centres, where a point's sixteen samples change
/// (beside the ground a pond spills down below its pass too), nor across one of their edges. The island's coarse ground
/// is steep and holds ponds at many levels.
#[test]
fn the_shore_drawn_has_no_step() {
    let cfg = pcore::Config::default();
    let (map, terrain) = worldgen::terrain::island_ground(4, (24, 24), pcore::space::terrain::Shape::One, &cfg.phys);
    let coarse = map.sample_depth() - 1;
    let map = map.sampled(coarse);
    let s = terrain.samples(4, &map, (cfg.lat_south, cfg.lat_north));
    let shore = Shore::new(&s);
    let near = |p: [f64; 2]| shore.beside(p).pond != NONE;
    let (mut checked, eps) = (0, 1e-6);
    for axis in 0..2 {
        let (n, m) = if axis == 0 { (s.across, s.down) } else { (s.down, s.across) };
        for i in 1..2 * n {
            for j in 0..4 * m {
                let p = |d: f64| {
                    let (c, a) = (i as f64 * 0.5 + d, (j as f64 + 0.5) / 4.0);
                    if axis == 0 {
                        [c, a]
                    } else {
                        [a, c]
                    }
                };
                if !near(p(-eps)) && !near(p(eps)) {
                    continue;
                }
                let h = own(&s, p(0.0));
                let step = (drawn(&shore, p(eps), h) - drawn(&shore, p(-eps), h)).abs();
                assert!(step < 0.01, "a step of {step:.2} m at {:?} (samples)", p(0.0));
                checked += 1;
            }
        }
    }
    assert!(checked > 10_000, "{checked}");
}

/// The ponds about a point are those of its sixteen samples, each with the sum of their weights; the point is beside the
/// one of the most.
#[test]
fn the_ponds_about_a_point_share_its_weights() {
    let mut shore = Shore { across: 4, down: 4, pond: vec![NONE; 16], levels: vec![10.0, 20.0], ..Default::default() };
    let p = [2.25, 2.25];
    assert!(shore.beside(p).pond == NONE && shore.beside(p).share == 0.0);
    shore.pond.iter_mut().enumerate().for_each(|(k, q)| *q = [NONE, 0, 1, 1][k % 4]);
    let by = shore.beside(p);
    let ponds: Vec<_> = shore.ponds_about(&by).expect("two ponds").collect();
    assert_eq!(ponds.iter().map(|(b, _)| (b.pond, b.level)).collect::<Vec<_>>(), [(0, 10.0), (1, 20.0)]);
    let share = |q: u32| by.share(|k| shore.pond[k] == q);
    assert!((ponds[0].1 - share(0)).abs() < 1e-12 && (ponds[1].1 - share(1)).abs() < 1e-12);
    assert!((by.share - share(0) - share(1)).abs() < 1e-12 && share(NONE) > 0.0);
    assert_eq!(by.pond, if share(0) >= share(1) { 0 } else { 1 });
}
