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
use super::implicit::{wind, Implicit};
use super::rise::Lift;
use super::soak::{land, Soaks};
use super::stretch::Stretch;
use super::together::Together;
use super::weather::{Draws, Weather};
use super::wind::{even, pushes, End};
use super::{air_temp, at_height, heat::UP, step::Active};
use crate::{math::mean_passed, store::Class, units::DAY, World, AIR};

/// Instructions of a node's heat radiation to space (`Skies::glow`, `par::pays`).
const GLOW_WORK: usize = 480;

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
    /// Daily weather wind used in slope lift, recorded only when observations are enabled.
    pub(super) observed_weather: Vec<[f64; 2]>,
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
    (act, ground, low): (&[Active], &Ground, &[[f64; 2]]),
    (ends, cell): (&[End], &Cell),
    dt: f64,
    draws: &mut Draws,
) -> Mean {
    let (air, ng, nx) = (w.mesh.level(AIR), s.state.gas.len(), act.len());
    let na = air.n();
    let days = (dt / DAY).ceil().max(1.0);
    let dd = dt / days;
    let Built { blocks, block, links, border, a, b, lines, .. } = s.geometry.get();
    let push = pushes(&w.cfg, Stretch::of(w), ends, air, (links, cell));
    let one = Together::of(s, ground, (blocks, block), nx);
    let pairs = a.len();
    let moved = Moved { a: a.clone(), b: b.clone(), mol: vec![0.0; ng * pairs], heat: vec![0.0; pairs] };
    let v = |len: usize| vec![0.0; len];
    let edges = Edges::of(w, s, ends, cell);
    let lift = Lift::of(w, s);
    let mut lifts = lift.at(low, [0.0; 2]);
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
        observed_weather: Vec::new(),
        observed_lift_wind: Vec::new(),
    };
    let mut x: Vec<f64> = s.state.gas.iter().flat_map(|&k| w.store.amounts(Class::Air)[k * na..(k + 1) * na].iter().copied()).collect();
    let mut e = w.store.heat(Class::Air).to_vec();
    let mut working = Days::new((na, ng, nx), blocks, &one);
    // The buckets the step's rain wets as it falls (`Soak`).
    let mut soaks = Soaks::new(ground.soaks.clone(), ground.wet(), nx);
    // The wind of the step's days: with no weather, one implicit part for all of them, found from the air of the step's
    // start; with weather, each day lifts the nodes' air, drawing their lower halves' air toward where it lifts and
    // their upper halves' away (`Draw`), moves where the edges' air comes from, and adds its wind to the low wind the
    // ground lifts the air in (`Weather`), each day's implicit part found from the air of the step's start.
    let winds = match Weather::of(w, s, ends, days as usize, draws) {
        None => Winds::Plain(Implicit::of(s, (&push, border, lines), (&out.moved.a, &out.moved.b), &x, dd)),
        Some(wx) => Winds::Drawn(Box::new((Draw::of(&w.cfg, air, (links, border, block), ends), wx)), x.clone()),
    };
    for d in 0..days as usize {
        // The ground lifts the air in the wind of the day: the low wind of the step and the eddies' wind of that day.
        let weather_wind = match &winds {
            Winds::Drawn(drawn, _) => drawn.1.wind(d),
            Winds::Plain(_) => [0.0; 2],
        };
        if let Winds::Drawn(_, _) = &winds {
            lifts = lift.at(low, weather_wind);
        }
        if s.air_observation.is_some() {
            out.observed_weather.push(weather_wind);
            out.observed_lift_wind.push(low.iter().map(|v| [v[0] + weather_wind[0], v[1] + weather_wind[1]]).collect());
        }
        exchange(w, s, (act, ground), (blocks, &one, &lifts), (&mut x, &mut e), (dd, dt), (&mut out, &mut working, &mut soaks));
        even(w, s, blocks, (&mut x, &mut e), border.len(), &mut out.moved);
        match &winds {
            Winds::Plain(imp) => wind(w, s, (&push, border, lines, imp), (&mut x, &mut e), dd, &mut out.moved),
            Winds::Drawn(drawn, start) => {
                let (draw, wx) = &**drawn;
                // The overturning's halves with the day's drawn flow, at the rates per mol of the step's start, as all
                // of it.
                let today = push.drawn(ends, links, border, &draw.flows(&wx.lift(w, d)), &w.cfg);
                let imp = Implicit::of(s, (&today, border, lines), (&out.moved.a, &out.moved.b), start, dd);
                wind(w, s, (&today, border, lines, &imp), (&mut x, &mut e), dd, &mut out.moved);
                out.edges.weather(w, s, (ends, cell), |xy| wx.shift(xy, d));
            }
        }
        out.edges.day(s, (&mut x, &mut e), (dd, w.cfg.gravity));
    }
    out
}

/// The wind of a step's days over the links between blocks (`run`): with no weather, its implicit part for every day
/// (`Implicit`); with weather, what draws the day's flows (`Draw`), the step's weather, and the air of the step's start
/// (`[gi * na + j]`, mol) that each day's implicit part is found from.
enum Winds {
    Plain(Implicit),
    Drawn(Box<(Draw, Weather)>, Vec<f64>),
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
    (blocks, one, lifts): (&[Vec<u32>], &Together, &[f64]),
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
    vapour(w, s, (act, ground), (blocks, one, lifts), (x, got, ts), (dd, dt), (stocks, [&mut mean[..], rain, ratio, dx]));
    one.shared(got, dx);
    (0..s.state.gas.len() * na).for_each(|at| out.x[at] += mean[at] * share);
    // The share of each node's sky its clouds cover at the day's mean vapour (`Seen::clouded`), the most of its gases'.
    for (j, c) in out.cloud.iter_mut().enumerate() {
        let of = |(y, ac): (usize, &Active)| {
            let full = saturating(w, s, ac, j, ts[j]);
            if full > 0.0 {
                ground.wet().nodes[j].clouded(y, mean[ac.gi * na + j] / full, w.cfg.moist_min)
            } else {
                0.0
            }
        };
        *c += act.iter().enumerate().filter(|p| p.1.cond).map(of).fold(0.0, f64::max) * share;
    }
    // Where each node's rain lands and the air it meets there, per active gas and node (`[y * na + j]`), and what it
    // adds to what its cells evaporate (`soak::land`).
    let touched = ground.wet().touched(s, t, rain);
    let met = land(ground.wet(), act, (rain, ratio, &touched), (soaks, dd), (x, e, out));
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
