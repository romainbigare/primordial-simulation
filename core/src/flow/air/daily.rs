//! The air level day by day over an air step (laws.md 1.4 to 1.6): each node's exchange with the ground under it, its
//! rain and its heat radiation to space, then what eddies even out within a day (`geometry`) and the wind across the links
//! between blocks. Explicit, on plain arrays of the level.

use super::super::Scratch;
use super::cell::Cell;
use super::days::{saturating, vapour, Days};
use super::draw::Draw;
use super::edge::Edges;
use super::geometry::Built;
use super::ground::{given, Ground};
use super::implicit::{wind, Implicit, WindStart};
use super::rain::Wet;
use super::rise::through;
use super::soak::{land, Soaks};
use super::stretch::Stretch;
use super::together::Together;
use super::weather::{Draws, Weather};
use super::wind::gradient;
use super::wind::{even, pushes, End};
use super::{air_temp, at_height, heat::UP, step::Active};
use crate::{math::mean_passed, store::Class, units::DAY, World, AIR};

/// Instructions of a node's heat radiation to space (`Skies::glow`, `par::pays`).
const GLOW_WORK: usize = 480;
/// Instructions of the clouds over a place of the nodes' rain (`Seen::clouded`, `par::pays`).
const CLOUD_WORK: usize = 60;
/// Number of days per weather solve in the reduced profile.
const REDUCED_DAYS: usize = 2;

/// What the air level does over a step: per node its mean temperature, K, and the heat it sends to space, J; per gas
/// of the air and node (`[gi * na + j]`) its mean amount, mol; per active gas and node what rains, mol, the fusion
/// enthalpy it keeps as it falls liquid, J, and what of it lands on each place that sees the node, mol, per entry of the
/// node (`Seen::cell`; empty where it rained none); per bucket of `Ground::soaks` what the rain adds to what it
/// evaporates, mol, and what sinks out of it over its wet amount on the days it rains, mol; per node the share of its sky its clouds cover, a mean over the step; what moves between nodes
/// (`Moved`); and what crosses the map's open edges (`Edges`).
pub(super) struct Mean {
    pub(super) t: Vec<f64>,
    pub(super) space: Vec<f64>,
    pub(super) x: Vec<f64>,
    pub(super) rain: Vec<f64>,
    pub(super) rain_fusion: Vec<f64>,
    pub(super) landed: Vec<Vec<f64>>,
    pub(super) soaked: Vec<f64>,
    pub(super) passed: Vec<f64>,
    pub(super) cloud: Vec<f64>,
    pub(super) moved: Moved,
    pub(super) edges: Edges,
    /// Daily weather at the map centre and wind over each slope, recorded only on request.
    pub(super) observed_weather: Vec<[f64; 2]>,
    pub(super) gusts: Vec<Vec<[f64; 2]>>,
    pub(super) observed_lift_wind: Vec<Vec<[f64; 2]>>,
}

/// What moves between pairs of air nodes over a step (the links between blocks, then each block's other nodes from its
/// hub): per gas of the air and pair (`[gi * pairs + p]`) mol from `a` to `b`, and per pair the heat, J.
pub(super) struct Moved {
    pub(super) a: Vec<u32>,
    pub(super) b: Vec<u32>,
    pub(super) mol: Vec<f64>,
    pub(super) heat: Vec<f64>,
}

/// The air level over a step of `dt` seconds, in days: each node's exchange with its ground and its rain (`exchange`, by
/// the law `ground` of its cells), then each block evened out (`even`) and the wind across the links between blocks
/// (`wind`), under the nodes as ends of the links (`ends`) and the overturning cell of the month (`cell`).
pub(super) fn run(
    w: &World,
    s: &Scratch,
    (act, ground): (&[Active], &Ground),
    (ends, cell): (&[End], &Cell),
    dt: f64,
    draws: &mut Draws,
) -> Mean {
    let (air, ng, nx) = (w.mesh.level(AIR), s.state.gas.len(), act.len());
    let na = air.n();
    let days = (dt / DAY).ceil().max(1.0);
    let day = dt / days;
    let stride = if w.map.is_reduced() { REDUCED_DAYS } else { 1 };
    let dd = day * stride.min(days as usize) as f64;
    let Built { blocks, block, links, border, a, b, lines, .. } = s.geometry.get();
    let push = pushes(&w.cfg, Stretch::of(w), ends, air, (links, cell));
    let one = Together::of(s, ground, (blocks, block), nx);
    let pairs = a.len();
    let moved = Moved { a: a.clone(), b: b.clone(), mol: vec![0.0; ng * pairs], heat: vec![0.0; pairs] };
    let v = |len: usize| vec![0.0; len];
    let edges = Edges::of(w, s, ends, cell);
    let slope = gradient(w.mesh.cells(), &s.head, &[]);
    let mut out = Mean {
        t: v(na),
        space: v(na),
        x: v(ng * na),
        rain: v(nx * na),
        rain_fusion: v(nx * na),
        landed: vec![Vec::new(); nx * na],
        soaked: v(ground.soaks.len()),
        passed: v(ground.soaks.len()),
        cloud: v(na),
        moved,
        edges,
        gusts: Vec::new(),
        observed_weather: Vec::new(),
        observed_lift_wind: Vec::new(),
    };
    let mut x: Vec<f64> = s.state.gas.iter().flat_map(|&k| w.store.amounts(Class::Air)[k * na..(k + 1) * na].iter().copied()).collect();
    let mut e = w.store.heat(Class::Air).to_vec();
    let mut working = Days::new((na, ng, nx), blocks, &one);
    // The buckets the step's rain wets as it falls (`Soak`).
    let mut soaks = Soaks::new(ground.soaks.clone(), ground.wet(), nx);
    // The wind of the step's days: with no weather, one implicit part for all of them, found from the air of the step's
    // start; with weather, each day lifts the nodes' air, drawing their lower halves toward the lift and
    // their upper halves away (`Draw`), and moves where the edges' air comes from. The ground reads the
    // resulting signed lower flow; each implicit part is found from the air of the step's start.
    let wind_start = WindStart::new(s, &x);
    let winds = match Weather::of(w, s, ends, days as usize, draws) {
        None => Winds::Plain(Implicit::of(s, (&push, border, lines), (&out.moved.a, &out.moved.b), &wind_start, dd)),
        Some(wx) => Winds::Drawn(Box::new((Draw::of(&w.cfg, air, (links, border, block), ends), wx))),
    };
    let mut ground_slopes = None;
    let rains: Vec<bool> = act.iter().map(|ac| ac.cond).collect();
    let mut adjusted = None;
    let plain_wind = matches!(winds, Winds::Plain(_)).then(|| through(w, ends, links, border, blocks, &push));
    for d in (0..days as usize).step_by(stride) {
        let count = stride.min(days as usize - d);
        let duration = day * count as f64;
        for _ in 0..count {
            if s.air_observation.is_some() {
                out.observed_weather.push(match &winds {
                    Winds::Drawn(drawn) => drawn.1.wind(d),
                    Winds::Plain(_) => [0.0; 2],
                });
            }
            if s.chained && !w.map.wrap {
                out.gusts.push(match &winds {
                    Winds::Drawn(drawn) => air.centre().iter().map(|&at| drawn.1.surface(at, d)).collect(),
                    Winds::Plain(_) => vec![[0.0; 2]; na],
                });
            }
        }
        let drawn_push = match &winds {
            Winds::Plain(_) => None,
            Winds::Drawn(drawn) => Some(push.drawn(ends, links, border, &drawn.0.flows(&drawn.1.lift(w, d)), &w.cfg)),
        };
        let today = drawn_push.as_ref().unwrap_or(&push);
        let drawn_wind = drawn_push.as_ref().map(|today| through(w, ends, links, border, blocks, today));
        let moving = drawn_wind.as_ref().or(plain_wind.as_ref()).expect("a day's wind");
        if s.air_observation.is_some() {
            for _ in 0..count {
                out.observed_lift_wind.push(moving.clone());
            }
        }
        let changed = moving.iter().any(|v| v[0] != 0.0 || v[1] != 0.0);
        let wet = if changed {
            let wet = adjusted.get_or_insert_with(|| ground.wet().clone());
            let ground_slopes = ground_slopes.get_or_insert_with(|| ground.wet().slopes(w, &slope));
            wet.along((w, s), (ground.wet(), ground_slopes), (act, &rains), moving, &x);
            &*wet
        } else {
            ground.wet()
        };
        exchange(w, s, (act, ground), (blocks, &one, wet), (&mut x, &mut e), (duration, dt), (&mut out, &mut working, &mut soaks));
        even(w, s, blocks, (&mut x, &mut e), border.len(), &mut out.moved);
        // A shorter final interval needs its own implicit transport even in still weather.
        let computed;
        let imp = match &winds {
            Winds::Plain(imp) if count == stride.min(days as usize) => imp,
            _ => {
                computed = Implicit::of(s, (today, border, lines), (&out.moved.a, &out.moved.b), &wind_start, duration);
                &computed
            }
        };
        wind(w, s, (today, border, lines, imp), (&mut x, &mut e), duration, &mut out.moved);
        if let Winds::Drawn(drawn) = &winds {
            out.edges.weather(w, s, (ends, cell), |xy| drawn.1.shift(xy, d));
        }
        out.edges.day(s, (&mut x, &mut e), (duration, w.cfg.gravity));
    }
    out
}

/// The wind of a step's days over the links between blocks (`run`): with no weather, its implicit part for every day
/// (`Implicit`); with weather, what draws the day's flows (`Draw`) and the step's weather.
enum Winds<'a> {
    Plain(Implicit<'a>),
    Drawn(Box<(Draw, Weather)>),
}

/// The temperature of each air node with gases `x` (`[gi * na + j]`) and heat `e`, K, into `t`.
pub(super) fn temps(s: &Scratch, x: &[f64], e: &[f64], t: &mut [f64]) {
    let na = e.len();
    t.iter_mut()
        .enumerate()
        .for_each(|(j, t)| *t = air_temp(e[j], s.state.gas.iter().enumerate().map(|(q, &k)| x[q * na + j] * s.sp[k].cp).sum()));
}

/// One day of `dd` seconds of each node's exchange with its ground, its heat radiation to space and its rain, its means
/// over the step of `dt` added to `out`. Each block's heat (`warmth`), then its vapour with its rain (`vapour`), follow
/// it exactly through the day, as the eddies even it, the air outside it as at the day's start. The day's air is its
/// mean over the day, and each node gets what its cells' law gives at it (`Ground::gives`: their heat radiation,
/// sensible heat and the gas they evaporate), so the book, which takes each cell's law at the step's mean air
/// (`cells::Response::booked`), gives the air just what its days did. Rain frees its vaporisation enthalpy (and its fusion
/// enthalpy where the air at the node's mean ground is below the gas's melting point: snow); the node's layers send
/// heat to space (`Heat::glow`). The day works in `days` (`Days`).
fn exchange(
    w: &World,
    s: &Scratch,
    (act, ground): (&[Active], &Ground),
    (blocks, one, wet): (&[Vec<u32>], &Together, &Wet),
    (x, e): (&mut [f64], &mut [f64]),
    (dd, dt): (f64, f64),
    (out, days, soaks): (&mut Mean, &mut Days, &mut Soaks),
) {
    let (air, na, nx, share) = (w.mesh.level(AIR), e.len(), act.len(), dd / dt);
    let Days { start, t, ts, moved, got, warms, stocks, mean, rain, ratio, dx } = days;
    // What the ground gives at the day's start (`given`); at the day's warmth (`Together::warmed`) as the vapour reads
    // it; at the day's mean vapour too (`Together::shared`), as the day books it: the ground's law is linear in the air.
    temps(s, x, e, start);
    given(ground, act, (start, x), (moved, got));
    warmth(w, s, blocks, one, (x, start, got), (dd, dt), (t, warms));
    one.warmed(got, warms);
    ts.iter_mut().enumerate().for_each(|(j, ts)| *ts = at_height(t[j], s.gam[j], s.za[j], s.zair[j]));
    vapour(w, s, act, (blocks, one, wet), (x, got, ts), (dd, dt), (stocks, [&mut mean[..], rain, ratio, dx]));
    one.shared(got, dx);
    (0..s.state.gas.len() * na).for_each(|at| out.x[at] += mean[at] * share);
    // The share of each node's sky its clouds cover at the day's mean vapour (`Seen::clouded`), the most of its gases'.
    let clouds = crate::par::map_n(na, wet.cells() * CLOUD_WORK, |j| {
        let of = |(y, ac): (usize, &Active)| {
            let full = saturating(w, s, ac, j, ts[j]);
            if full > 0.0 {
                wet.nodes[j].clouded(y, mean[ac.gi * na + j] / full, w.cfg.moist_min)
            } else {
                0.0
            }
        };
        act.iter().enumerate().filter(|p| p.1.cond).map(of).fold(0.0, f64::max)
    });
    out.cloud.iter_mut().zip(&clouds).for_each(|(c, of)| *c += of * share);
    // Where each node's rain lands and the air it meets there, per active gas and node (`[y * na + j]`), and what it
    // adds to what its cells evaporate (`soak::land`).
    let touched = wet.touched(s, t, rain);
    let met = land(wet, act, (rain, ratio, &touched), (soaks, dd), (x, e, out));
    // What each node's layers send to space over the day, J, on the pool.
    let sky = crate::par::map_n(na, na.saturating_sub(1) * GLOW_WORK, |j| s.heat[j].sends(&w.chem, ts[j], UP) * air.area()[j] * dd);
    for j in 0..na {
        out.t[j] += t[j] * share;
        let (sky, day) = (sky[j], &got[j * (1 + nx)..(j + 1) * (1 + nx)]);
        e[j] += day[0] * share - sky;
        out.space[j] += sky;
        for (y, ac) in act.iter().enumerate() {
            let (at, sp, i, m) = (ac.gi * na + j, s.sp[ac.k], y * na + j, rain[y * na + j]);
            x[at] += day[1 + y] * share - m;
            if m > 0.0 {
                // The rain leaves the air frozen or liquid as the air at the node's mean ground is, at the temperature of
                // the air touching the cells it falls on (`rain_air`, as the book lands it), the air paying what warms
                // it on the way down.
                let liquid = if ts[j] < sp.melt { 0.0 } else { sp.lf };
                let tr = met[i].unwrap_or(ts[j]);
                e[j] += m * (sp.lv + sp.lf - liquid - sp.cp * tr);
                (out.rain[i], out.rain_fusion[i]) = (out.rain[i] + m, out.rain_fusion[i] + m * liquid);
            }
        }
    }
}

/// Each node's mean temperature over a day of `dd` seconds into `t`, K, from its air `x` (`[gi * na + j]`) at `start`
/// K, with what its ground gives it there (`got`, `[j * (1 + nx) + o]`), and its block's warming into `warms`, K: its
/// block's heat follows what its ground gives it (`Ground::gives`) and what its layers send to space (`Heat::glow`, with
/// its slope), each linear in the block's temperature through the day (`Together::heat`), all its nodes warming alike.
fn warmth(
    w: &World,
    s: &Scratch,
    blocks: &[Vec<u32>],
    one: &Together,
    (x, start, got): (&[f64], &[f64], &[f64]),
    (dd, dt): (f64, f64),
    (t, warms): (&mut [f64], &mut Vec<f64>),
) {
    let (air, na) = (w.mesh.level(AIR), start.len());
    let outs = got.len() / na.max(1);
    t.copy_from_slice(start);
    warms.clear();
    // Per node what its layers send to space, W, and its slope with the temperature, W/K, on the pool.
    let sky = crate::par::map_n(na, na.saturating_sub(1) * GLOW_WORK, |j| {
        let (area, ts) = (air.area()[j], at_height(start[j], s.gam[j], s.za[j], s.zair[j]));
        s.heat[j].glow(&w.chem, ts, UP).map(|x| x * area)
    });
    for (b, nodes) in blocks.iter().enumerate() {
        let (mut rate, mut slope, mut capa) = (0.0, -one.heat[b] / dt, 0.0);
        for &j in nodes {
            let j = j as usize;
            rate += got[j * outs] / dt - sky[j][0];
            slope += sky[j][1];
            capa += s.state.gas.iter().enumerate().map(|(q, &k)| x[q * na + j] * s.sp[k].cp).sum::<f64>();
        }
        let per = 1.0 / capa.max(f64::MIN_POSITIVE);
        let warm = rate * per * dd * mean_passed(slope * per * dd);
        nodes.iter().for_each(|&j| t[j as usize] += warm);
        warms.push(warm);
    }
}
