//! The laws of a course's step on grounds built by hand: liquid at rest stays at rest, the step keeps the liquid, a
//! dam's break runs as the shallow liquid's exact solutions say, liquid runs downhill, fills a hollow to its pass and
//! leaves over it, and a step is the same whichever way the ground is turned.

use super::drag::Stems;
use super::field::{Field, Grid, Ground, Spot};
use super::step::{Forced, Law, Room, WET_LEAST_M};

/// A ground built by hand: of each sample its ground, its depth of liquid at the start (of the open liquid its level),
/// whether it is open, one list of stems for all, and the samples with a channel (`Spot::channel`).
struct Built {
    z: Vec<f64>,
    start: Vec<f64>,
    open: Vec<bool>,
    stems: Stems,
    channels: Vec<(usize, (u8, f32, f32))>,
}

impl Ground for Built {
    fn spot(&mut self, k: usize) -> Spot {
        let channel = self.channels.iter().find(|c| c.0 == k).map(|c| c.1);
        Spot { open: self.open[k], z: self.z[k], start: self.start[k], channel, stems: 0 }
    }

    fn stems(&self, _: u32) -> &Stems {
        &self.stems
    }
}

/// The gravity the tests run under, m/s².
const G: f64 = 9.81;

/// A field of `across` by `down` samples `dx` m square over `ground`, every sample taken in.
fn field(across: usize, down: usize, dx: f64, ground: &mut Built) -> Field {
    let mut f = Field::new(Grid { across, down, dy: dx, dx: vec![dx; down] });
    (0..across * down).for_each(|k| _ = f.take(k, ground));
    f
}

/// The field run for `until` s under `law`, each step as long as the state allows: the liquid that came in and left.
fn run(f: &mut Field, ground: &mut Built, law: &Law, until: f64) -> (f64, f64) {
    run_risen(f, ground, law, (until, 0.0))
}

/// What forces a step of the field `f` (`Forced`): its open liquid risen by `rise` m, and `rain` m on each sample.
fn forced(f: &Field, rise: f64, rain: &dyn Fn(usize) -> f64) -> Forced {
    let lift: Vec<f64> = (0..f.len()).map(|c| if f.open[c] { rise } else { 0.0 }).collect();
    Forced { most: lift.clone(), lift, rain: (0..f.len()).map(rain).collect() }
}

/// The field run for `until` s under `law`, the open liquid risen by `rise` m all the while: the liquid that came in
/// and left.
fn run_risen(f: &mut Field, ground: &mut Built, law: &Law, (until, rise): (f64, f64)) -> (f64, f64) {
    let (mut t, mut room, mut moved) = (0.0, Room::default(), (0.0, 0.0));
    let mut dt = f.allows(law.g, &forced(f, rise, &|_| 0.0).most);
    while t < until {
        let step = dt.min(until - t);
        let done = f.step((step, t), law, &forced(f, rise, &|_| 0.0), ground, &mut room);
        (t, dt, moved) = (t + step, done.next, (moved.0 + done.came, moved.1 + done.left));
    }
    moved
}

/// The liquid the field's samples hold, m³, by their place on the map.
fn held(f: &Field) -> f64 {
    let mut v: Vec<(u32, f64)> = (0..f.len()).filter(|&c| !f.open[c]).map(|c| (f.k[c], f.d[c] * f.area(c))).collect();
    v.sort_by_key(|p| p.0);
    v.iter().map(|p| p.1).sum()
}

/// The depth of each sample by its place on the map.
fn depths(f: &Field, n: usize) -> Vec<f64> {
    let mut d = vec![0.0; n];
    (0..f.len()).for_each(|c| d[f.k[c] as usize] = f.d[c]);
    d
}

/// A rough ground: a sample's height of a hash of its place, between 0 and `relief` m.
fn rough(k: usize, relief: f64) -> f64 {
    let h = (k as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15).rotate_left(17).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    relief * (h >> 11) as f64 / (1u64 << 53) as f64
}

#[test]
fn liquid_at_rest_over_rough_ground_stays_at_rest() {
    // (A pond 4 m deep at most over rough ground, the open liquid at its level on its west edge, land above it east.)
    let (across, down, level) = (24, 16, 4.0);
    let z: Vec<f64> = (0..across * down).map(|k| if k % across >= 18 { level + 0.5 + rough(k, 2.0) } else { rough(k, level) }).collect();
    let open: Vec<bool> = (0..across * down).map(|k| k % across < 3).collect();
    let start: Vec<f64> = (0..across * down).map(|k| if open[k] { level } else { (level - z[k]).max(0.0) }).collect();
    let mut ground = Built { z, start: start.clone(), open, stems: Stems::of(vec![[0.05, 1.0]]), channels: Vec::new() };
    let mut f = field(across, down, 50.0, &mut ground);
    let law = Law { g: G, n: 0.035, roots: 0.5 };
    let moved = run(&mut f, &mut ground, &law, 3600.0);
    let d = depths(&f, across * down);
    for k in (0..across * down).filter(|&k| !ground.open[k]) {
        assert!((d[k] - start[k]).abs() <= 1e-9, "sample {k} moved from {} to {}", start[k], d[k]);
    }
    assert_eq!(moved, (0.0, 0.0));
    assert!(f.qx.iter().chain(&f.qy).all(|&q| q == 0.0));
}

#[test]
fn a_step_keeps_the_liquid() {
    // (A mound of liquid on rough ground with plants, the open liquid along its south edge.)
    let (across, down) = (30, 30);
    let z: Vec<f64> = (0..across * down).map(|k| 2.0 + rough(k, 1.0) - 0.08 * (k / across) as f64).collect();
    let open: Vec<bool> = (0..across * down).map(|k| k / across >= down - 2).collect();
    let mound = |k: usize| {
        let (x, y) = ((k % across) as f64 - 12.0, (k / across) as f64 - 10.0);
        (3.0 - 0.4 * x.hypot(y)).max(0.0)
    };
    let start: Vec<f64> = (0..across * down).map(|k| if open[k] { 0.0 } else { mound(k) }).collect();
    let mut ground = Built { z, start, open, stems: Stems::of(vec![[0.02, 0.5], [0.004, 8.0]]), channels: Vec::new() };
    let mut f = field(across, down, 20.0, &mut ground);
    let before = held(&f);
    let law = Law { g: G, n: 0.03, roots: 0.5 };
    let (came, left) = run(&mut f, &mut ground, &law, 1800.0);
    assert!(left > 0.0, "some liquid reaches the open liquid");
    let drift = held(&f) + left - came - before;
    assert!(drift.abs() <= 1e-9 * before, "the liquid drifts by {drift} m³ of {before}");
    assert!(f.clipped <= 1e-12 * before, "the steps cut {} m³ below none", f.clipped);
    assert!(f.d.iter().all(|&d| d >= 0.0));
}

/// The depths of a dam's break along a level frictionless bed with liquid `left` m deep west of the dam at `x0` m and
/// `right` m deep east of it, at `x` m and `t` s: the fan of a rarefaction and, on a wet bed, a bore (Stoker 1957), on a
/// dry one the fan to its tip (Ritter 1892).
fn broken(left: f64, right: f64, x: f64, t: f64) -> f64 {
    let (cl, xi) = ((G * left).sqrt(), x / t);
    let fan = |xi: f64| (2.0 * cl - xi).powi(2) / (9.0 * G);
    if right <= 0.0 {
        return if xi < -cl {
            left
        } else if xi < 2.0 * cl {
            fan(xi)
        } else {
            0.0
        };
    }
    // (The depth between the fan and the bore: the fan's velocity there meets the bore's, by halving.)
    let bore = |hm: f64| (0.5 * G * hm * (hm + right) / right).sqrt();
    let gap = |hm: f64| 2.0 * (cl - (G * hm).sqrt()) - bore(hm) * (1.0 - right / hm);
    let (mut lo, mut hi) = (right, left);
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        if gap(mid) > 0.0 {
            lo = mid
        } else {
            hi = mid
        }
    }
    let hm = 0.5 * (lo + hi);
    let um = 2.0 * (cl - (G * hm).sqrt());
    if xi < -cl {
        left
    } else if xi < um - (G * hm).sqrt() {
        fan(xi)
    } else if xi < bore(hm) {
        hm
    } else {
        right
    }
}

/// The mean of the departure of a dam's break on a level frictionless bed 1 m wide from `broken`, over the mean depth
/// it runs through, after `t` s.
fn dam_break(left: f64, right: f64, t: f64) -> f64 {
    let (across, dx) = (800, 1.0);
    let x0 = across as f64 * dx / 2.0;
    let mut ground = Built {
        z: vec![0.0; across],
        start: (0..across).map(|k| if k < across / 2 { left } else { right }).collect(),
        open: vec![false; across],
        stems: Stems::of(Vec::new()),
        channels: Vec::new(),
    };
    let mut f = field(across, 1, dx, &mut ground);
    run(&mut f, &mut ground, &Law { g: G, n: 0.0, roots: 1.0 }, t);
    let d = depths(&f, across);
    let exact: Vec<f64> = (0..across).map(|k| broken(left, right, (k as f64 + 0.5) * dx - x0, t)).collect();
    let off: f64 = d.iter().zip(&exact).map(|(a, b)| (a - b).abs()).sum();
    off / exact.iter().sum::<f64>()
}

#[test]
fn a_dam_breaks_on_a_wet_bed_as_stoker_says() {
    // (The local-inertial step leaves out the advection of momentum: the bore runs a little fast and the fan is a little
    // steep where the flow's Froude number nears one (de Almeida and Bates 2013). That departure is the equations' own:
    // about 3.4 per cent of the depth on samples of 0.25, 1 and 4 m alike.)
    let off = dam_break(2.0, 1.0, 40.0);
    assert!(off < 0.04, "the mean departure is {off} of the depth");
}

#[test]
fn a_dam_breaks_on_a_dry_bed_as_ritter_says() {
    // (Over a dry bed the tip runs at twice the speed of a gravity wave, where the advection the step leaves out matters
    // most: the tip lags and the fan stands higher (de Almeida and Bates 2013), about 17 per cent of the depth on samples
    // of 0.25, 1 and 4 m alike.)
    let off = dam_break(2.0, 0.0, 40.0);
    assert!(off < 0.2, "the mean departure is {off} of the depth");
}

#[test]
fn liquid_runs_downhill_fills_a_hollow_to_its_pass_and_leaves_over_it() {
    // (A slope west to east, a hollow 2 m deep below a pass in its middle, the open liquid at its foot; three samples
    // across, walls north and south. Rain falls on the top of the slope for an hour, twice what the hollow holds.)
    let (across, down, dx) = (60, 3, 10.0);
    let ground_at = |x: usize| {
        let slope = 20.0 - 0.3 * x as f64;
        if (28..34).contains(&x) {
            slope - 2.0
        } else {
            slope
        }
    };
    let z: Vec<f64> = (0..across * down).map(|k| ground_at(k % across)).collect();
    let open: Vec<bool> = (0..across * down).map(|k| k % across >= across - 3).collect();
    let start: Vec<f64> = (0..across * down).map(|k| if open[k] { ground_at(across - 3) - 0.5 } else { 0.0 }).collect();
    let mut ground = Built { z, start, open, stems: Stems::of(Vec::new()), channels: Vec::new() };
    let mut f = field(across, down, dx, &mut ground);
    let (hollow, storm) = (2.0 * dx * dx * (6 * down) as f64, 3600.0);
    let rate = 2.0 * hollow / (storm * dx * dx * (12 * down) as f64);
    let top: Vec<bool> = (0..f.len()).map(|c| f.k[c] as usize % across < 12).collect();
    let law = Law { g: G, n: 0.03, roots: 1.0 };
    let (mut t, mut room, mut moved) = (0.0, Room::default(), (0.0, 0.0));
    let mut dt = (storm / 100.0).min(f.allows(G, &[]));
    while t < 6.0 * storm {
        let falls = (storm - t).clamp(0.0, dt);
        let rained = forced(&f, 0.0, &|c| if top.get(c) == Some(&true) { rate * falls } else { 0.0 });
        let done = f.step((dt, t), &law, &rained, &mut ground, &mut room);
        (t, dt, moved) = (t + dt, done.next.min(storm / 100.0), (moved.0 + done.came, moved.1 + done.left));
    }
    let d = depths(&f, across * down);
    // (The hollow's pass is the ground east of it: the hollow holds liquid to that level, and the slope above it drains.)
    let pass = ground_at(34);
    for y in 0..down {
        for x in 28..34 {
            let level = ground_at(x) + d[y * across + x];
            assert!((level - pass).abs() < 0.05, "the hollow stands at {level} m by its pass at {pass} m");
        }
        assert!((0..20).all(|x| d[y * across + x] < 0.05), "the slope above drains");
    }
    let kept = held(&f);
    let films = WET_LEAST_M * dx * dx * (across * down) as f64;
    assert!((moved.0 - 2.0 * hollow).abs() <= 1e-9 * hollow, "the rain brings {} m³", moved.0);
    assert!(kept < hollow + films && (kept + moved.1 - moved.0).abs() <= 1e-9 * hollow, "the rest leaves over the pass");
}

#[test]
fn a_step_is_the_same_whichever_way_the_ground_is_turned() {
    // (A mound of liquid on rough ground, turned by a mirror east to west, north to south and across its diagonal.)
    let n = 21;
    let fold = |x: usize| x.min(n - 1 - x);
    let z: Vec<f64> = (0..n * n).map(|k| (fold(k % n), fold(k / n))).map(|(a, b)| rough(a.min(b) * n + a.max(b), 0.6)).collect();
    let mound = |k: usize| (2.0 - 0.3 * ((k % n) as f64 - 10.0).hypot((k / n) as f64 - 10.0)).max(0.0);
    let mut ground = Built {
        z,
        start: (0..n * n).map(mound).collect(),
        open: vec![false; n * n],
        stems: Stems::of(vec![[0.01, 0.4]]),
        channels: Vec::new(),
    };
    let mut f = field(n, n, 10.0, &mut ground);
    run(&mut f, &mut ground, &Law { g: G, n: 0.03, roots: 1.0 }, 300.0);
    let d = depths(&f, n * n);
    let at = |x: usize, y: usize| d[y * n + x];
    let scale = d.iter().copied().fold(0.0, f64::max);
    for (x, y) in (0..n).flat_map(|x| (0..n).map(move |y| (x, y))) {
        for (other, how) in [(at(n - 1 - x, y), "east to west"), (at(x, n - 1 - y), "north to south"), (at(y, x), "across its diagonal")] {
            assert!((at(x, y) - other).abs() <= 1e-12 * scale, "turned {how}, ({x}, {y}) holds {} and {other}", at(x, y));
        }
    }
}

#[test]
fn a_surge_runs_farther_up_a_channel_than_over_its_banks() {
    // (A plain rising east from the open liquid on its west edge, a channel 10 m wide and 3 m deep down its middle row
    // to the open liquid (its way west, `AROUND`'s fourth); the open liquid risen by 2 m for five minutes, far less than
    // the front takes to run to where the plain stands at that level.)
    let (across, down, dx) = (80, 9, 25.0);
    let z: Vec<f64> = (0..across * down).map(|k| 0.5 + 0.001 * dx * (k % across) as f64).collect();
    let open: Vec<bool> = (0..across * down).map(|k| k % across < 2).collect();
    let start = vec![0.0; across * down];
    let middle = down / 2;
    let channels = (2..across).map(|x| (middle * across + x, (3u8, 10.0f32, 3.0f32))).collect();
    let mut ground = Built { z, start, open, stems: Stems::of(vec![[0.02, 1.0]]), channels };
    let mut f = field(across, down, dx, &mut ground);
    run_risen(&mut f, &mut ground, &Law { g: G, n: 0.03, roots: 1.0 }, (300.0, 2.0));
    let reach = |y: usize| {
        (0..f.len())
            .filter(|&c| !f.open[c] && f.k[c] as usize / across == y && f.peak[c] as f64 > WET_LEAST_M)
            .map(|c| f.k[c] as usize % across)
            .max()
            .unwrap_or(0)
    };
    assert!(reach(middle) > reach(0) + 2, "the surge ran {} samples up the channel, {} over the plain", reach(middle), reach(0));
}
