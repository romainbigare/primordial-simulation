//! One cell's exchange with the air over a step (laws.md 1.4), in stages: the sunlight through the air of its node
//! (`lit`), the heat radiation its air sends and absorbs (`air_heat`), the gases as their evaporation reads them
//! (`vapours`), the surface balance with what evaporates and its slopes (`Solve`), the reflectance a soft cover ends the
//! step with (`Solve::reflect`) and the buckets the rain wets (`Solve::rain`).

use super::super::parts::TOP;
use super::cells::{Ctx, Response, FIXED, GAS, TO_AIR, TO_SPACE};
use super::heat::DOWN;
use super::outs::{carried, column, hold, put};
use super::soak::{cols, SOAK};
use super::surf::{end_reflectance, Surf};
use super::surface::{Air, Balance, Surface};
use super::vapour::Vapour;
use super::{at_height, SEES};
use crate::AIR;

/// A ground node's surface balance is solved again about the temperature it gives, up to this many times, until that
/// moves by less than `SURFACE_STILL_K`, K.
const SURFACE_ROUNDS: usize = 8;
const SURFACE_STILL_K: f64 = 1e-3;
/// The reflectance a ground node's balance takes is guessed again up to this many times, until it moves by less than
/// `REFLECT_STILL` from the one its end state gives.
const REFLECT_ROUNDS: usize = 8;
const REFLECT_STILL: f64 = 1e-3;

/// The buffers of one task's exchanges (`exchange`), kept from cell to cell: its active gases as their evaporation reads
/// them (`Vapour`), what each evaporates (`Vapour::evaporate`), its parts (`put`), what each mol of each gas carries
/// (`carried`), its changing outputs as a soft cover's end reflectance reads them (`end_reflectance`), the heat it
/// may lose (`hold`), and its buckets the step's rain wets as it falls (`soak::cols`, per active gas).
#[derive(Default)]
pub(super) struct Work {
    gas: Vec<Vapour>,
    ev: Vec<[f64; 3]>,
    pub(super) p: Vec<f64>,
    pub(super) carry: Vec<[f64; 2]>,
    out: Vec<f64>,
    loss: Vec<f64>,
    pub(super) soak: Vec<f64>,
}

/// What `g` reads of its air, `f` of each node it sees, shared between the centres of the nodes it sees (`lerp`), so
/// nothing it reads steps at a node's border; what it gives and takes is booked with its node.
fn seen(cx: &Ctx, g: &Surf, f: &dyn Fn(usize) -> f64) -> f64 {
    let s = cx.s;
    s.near[g.cell].iter().zip(&s.wt[g.cell]).filter(|e| *e.1 > 0.0).map(|(&q, &x)| x * f(q as usize)).sum::<f64>()
}

/// Under the reflectance `alb` of its ground, with the share its cover and ground reflect and its air's shares of the
/// light at the top, clear and under its cloud (`Light::shares`, found once for each node it sees): [the sunlight that
/// reaches it, in all its passes (per unit of capture area the cover intercepts cover / a of it, all of it where it is
/// thin); what it absorbs; what is set aside for its cover], W/m², and the share of the light at the top its air absorbs.
/// What its cover's law finds its leaves catch over it (`cover::over`, under the liquid standing on it `cover::dimmed`)
/// is `Surf::catch`.
fn lit(cx: &Ctx, g: &Surf, alb: f64) -> [f64; 4] {
    let (s, top, cover) = (cx.s, g.sun, g.catch);
    let caught = cover * g.absorb;
    let mut shares = [[0.0; 3]; SEES];
    for ((&q, _), o) in s.near[g.cell].iter().zip(&s.wt[g.cell]).zip(&mut shares).filter(|e| *e.0 .1 > 0.0) {
        *o = cx.light[q as usize].shares((1.0 - cover) * alb + cover * (1.0 - g.absorb));
    }
    let [ground, in_air] = [0, 1]
        .map(|c| s.near[g.cell].iter().zip(&s.wt[g.cell]).zip(&shares).filter(|e| *e.0 .1 > 0.0).map(|((_, &x), o)| x * o[c]).sum::<f64>());
    let sun = top * ground;
    let kept = sun * caught * g.keep;
    [sun, sun * ((1.0 - cover) * (1.0 - alb) + caught) - kept, kept, in_air]
}

/// The heat radiation its air absorbs of what it sends, at the shares of its temperature at the step's start; what each
/// node it sees sends down, found once, at the air touching it, `tl` K.
fn air_heat(cx: &Ctx, g: &Surf, tl: f64) -> Air {
    let (w, s) = (cx.w, cx.s);
    let (shares, mut glow) = (w.chem.heat_shares(g.tg), [[0.0; 2]; SEES]);
    for ((&q, _), o) in s.near[g.cell].iter().zip(&s.wt[g.cell]).zip(&mut glow).filter(|e| *e.0 .1 > 0.0) {
        *o = s.heat[q as usize].glow(&w.chem, tl, DOWN);
    }
    let of =
        |c: usize| s.near[g.cell].iter().zip(&s.wt[g.cell]).zip(&glow).filter(|e| *e.0 .1 > 0.0).map(|((_, &x), o)| x * o[c]).sum::<f64>();
    Air { tl, f: seen(cx, g, &|q| s.heat[q].absorbs(&shares)), down: of(0), slope: of(1) }
}

/// The active gases of `g` as their evaporation reads them (`Vapour`), into `gas`, under air `air` (its temperature, K,
/// then each active gas, mol) at `tl` K near the ground.
fn vapours(cx: &Ctx, g: &Surf, (air, tl): (&[f64], f64), gas: &mut Vec<Vapour>) {
    let (s, na, area) = (cx.s, cx.w.mesh.level(AIR).n(), g.area);
    // The share of the air it sees that lies over it (`over_cell`).
    let over = area / g.seen_area;
    gas.clear();
    gas.extend(
        cx.act
            .iter()
            .enumerate()
            .map(|(y, &ac)| Vapour::of(cx, g, ac, air[1 + y], super::per_mol(over, tl, area, seen(cx, g, &|q| s.hk[ac.gi * na + q])))),
    );
}

/// The surface balance of the ground `g` over the step under its air `rad`, with what its active gases `gas` evaporate.
struct Solve<'a> {
    cx: &'a Ctx<'a>,
    g: &'a Surf,
    gas: &'a [Vapour],
    rad: &'a Air,
    /// Its area times the step, m² s.
    adt: f64,
}

impl Solve<'_> {
    /// The balance with what evaporates linearised about `t0`.
    fn balance(&self, t0: f64, sw: f64) -> Balance {
        let (cx, adt) = (self.cx, self.adt);
        let (mut gain, mut slope) = (0.0, 0.0);
        for v in self.gas.iter().filter(|v| v.up) {
            let [m, dm_dt, _] = v.evaporate(cx.s, t0, cx.dt);
            (gain, slope) = (gain - v.lat(m) / adt, slope - v.lat(dm_dt) / adt);
        }
        let surface = Surface { sw, air: self.rad, t0, gain, slope: slope.min(0.0) };
        surface.balance(self.g, cx.dt, cx.w.cfg.sensible)
    }

    /// Newton's steps, kept between the temperatures the end has been shown to lie between: the net heat a node gets
    /// falls as its end temperature rises, so a step down from `from` says the end lies below it. It may move with the
    /// end temperature where a gas may evaporate (none may at the start and much at the end).
    fn solve(&self, sw: f64) -> Balance {
        let moves = self.gas.iter().any(|v| v.up);
        let (mut bal, mut from, (mut lo, mut hi)) = (self.balance(self.g.tg, sw), self.g.tg, (f64::MIN, f64::MAX));
        for _ in 1..SURFACE_ROUNDS {
            if !moves || (bal.ts - from).abs() < SURFACE_STILL_K {
                break;
            }
            (lo, hi) = if bal.ts < from { (lo, from) } else { (from, hi) };
            from = if bal.ts > lo && bal.ts < hi { bal.ts } else { 0.5 * (lo + hi) };
            bal = self.balance(from, sw);
        }
        bal
    }

    /// The parts (`TO_AIR`) where it absorbs the sunlight `sw`, what evaporates at the end temperature, with their
    /// slopes: the air's temperature moves the air touching the cell and each gas's partial pressure, a gas's amount
    /// its own. Into `p` and `ev` (what each gas evaporates, with its slopes).
    fn parts(&self, sw: f64, p: &mut Vec<f64>, ev: &mut Vec<[f64; 3]>) -> Balance {
        let (cx, g, gas, rad, adt) = (self.cx, self.g, self.gas, self.rad, self.adt);
        let (nx, stride) = (cx.act.len(), 2 + cx.act.len());
        let bal = self.solve(sw);
        ev.clear();
        ev.extend(gas.iter().map(|v| v.evaporate(cx.s, bal.ts, cx.dt)));
        p.clear();
        p.resize((GAS + nx) * stride, 0.0);
        (p[TO_AIR * stride], p[TO_SPACE * stride]) = (bal.to_air, bal.to_space);
        ev.iter().enumerate().for_each(|(y, e)| p[(GAS + y) * stride] = e[0]);
        for v in 0..1 + nx {
            // How the air's change `v` moves each gas's partial pressure, Pa per K or per mol.
            let dpa = |y: usize| {
                if v == 0 {
                    gas[y].pa / rad.tl
                } else if v == 1 + y {
                    gas[y].per
                } else {
                    0.0
                }
            };
            let dgain = -gas.iter().zip(ev.iter()).enumerate().map(|(y, (h, e))| h.lat(e[2] * dpa(y))).sum::<f64>() / adt;
            let [dts, d_air, d_space] = rad.moves(g, cx.dt, cx.w.cfg.sensible, &bal, (if v == 0 { 1.0 } else { 0.0 }, dgain));
            (p[TO_AIR * stride + 1 + v], p[TO_SPACE * stride + 1 + v]) = (d_air, d_space);
            ev.iter().enumerate().for_each(|(y, e)| p[(GAS + y) * stride + 1 + v] = e[1] * dts + e[2] * dpa(y));
        }
        bal
    }

    /// The reflectance its surface has at the step's start; where a soft cover lies, the one it ends the step with, as
    /// backward Euler takes it (`end_reflectance`): from the start's, each guess followed to the end it gives, and
    /// halved between two once a guess and its end cross, until they agree, so a cover that melts away darkens the
    /// ground in its step. Returns the light under it (`lit`) and the balance in it, its parts left in `p` and `ev`.
    fn reflect(&self, carry: &[[f64; 2]], (p, ev, out): (&mut Vec<f64>, &mut Vec<[f64; 3]>, &mut Vec<f64>)) -> ([f64; 4], Balance) {
        let (cx, g) = (self.cx, self.g);
        let (mut alb, mut lo, mut hi) = (g.alb, f64::NAN, f64::NAN);
        let mut light = lit(cx, g, alb);
        let mut bal = self.parts(light[1], p, ev);
        if g.cover[2] > 0.0 {
            out.resize(Response::width(cx.act.len()) - FIXED, 0.0);
            put(p, carry, out);
        }
        for _ in 1..if g.cover[2] > 0.0 { REFLECT_ROUNDS } else { 1 } {
            let end = end_reflectance(cx, g, (self.adt * light[1], out));
            if (end - alb).abs() < REFLECT_STILL {
                break;
            }
            (lo, hi) = if end > alb { (alb, hi) } else { (lo, alb) };
            alb = if lo.is_nan() || hi.is_nan() { end } else { 0.5 * (lo + hi) };
            light = lit(cx, g, alb);
            bal = self.parts(light[1], p, ev);
            put(p, carry, out);
        }
        (light, bal)
    }

    /// Each bucket of its own ground the step's rain wets as it falls (`Vapour::soak`), into `soak`, and per mol the rain
    /// adds to what it evaporates its outputs: its latent heat moves the surface's balance (`Air::moves`) and so what the
    /// others evaporate (`ev`, with the balance `bal`).
    fn rain(&self, bal: &Balance, (ev, carry): (&[[f64; 3]], &[[f64; 2]]), soak: &mut Vec<f64>) {
        let (cx, g, gas, adt) = (self.cx, self.g, self.gas, self.adt);
        let nx = cx.act.len();
        soak.clear();
        soak.resize(nx * cols(nx), 0.0);
        // The liquid's top of a cell of parts is a body's surface, not the cell's own ground.
        let ground = g.part != Some(TOP);
        for (y, block) in soak.chunks_exact_mut(cols(nx)).enumerate().filter(|e| ground && cx.act[e.0].cond) {
            let Some([share, held, e]) = gas[y].soak(cx.s, bal.ts, cx.dt) else { continue };
            let [dts, d_air, d_space] = self.rad.moves(g, cx.dt, cx.w.cfg.sensible, bal, (0.0, -gas[y].lat(1.0) / adt));
            block[..SOAK].copy_from_slice(&[g.share, share, held, gas[y].wet(), e]);
            let part = |r: usize| match r {
                TO_AIR => d_air,
                TO_SPACE => d_space,
                _ => ev[r - GAS][1] * dts + if r - GAS == y { 1.0 } else { 0.0 },
            };
            column(part, carry, |o, v| block[SOAK + o] = v);
        }
    }
}

/// The exchange of the ground `g` over the step under the air it sees, `air` (its temperature, K, then each active gas,
/// mol): into `work`, its parts (`put`) and what each mol of each gas carries (`carried`); returned, its fixed outputs.
/// Sunlight through the air of its node, clear and under its cloud, down and back up over what the surface and its
/// cover reflect (`lit`), what the cover intercepts less the share its light reaction stores (set aside for it,
/// laws.md 1.4); the surface balance with what evaporates, by Newton's steps about its end temperature (`Solve`), under
/// the reflectance of its surface, or a soft cover's end (`Solve::reflect`). The slopes come from the last balance on
/// the branch it ended on (`Air::moves`), held to what the cell holds (`hold`).
pub(super) fn exchange(cx: &Ctx, g: &Surf, air: &[f64], work: &mut Work) -> [f64; FIXED] {
    let (dt, act) = (cx.dt, cx.act);
    let tl = at_height(air[0], g.gam, g.head, g.zair);
    let rad = air_heat(cx, g, tl);
    let Work { gas, ev, p, carry, out, loss, soak } = work;
    vapours(cx, g, (air, tl), gas);
    carry.clear();
    carry.extend(act.iter().map(|ac| carried(cx, g, ac.k)));
    let (a, cover, top) = (g.canopy, g.catch, g.sun);
    let adt = g.area * dt;
    let solve = Solve { cx, g, gas, rad: &rad, adt };
    let ([sun, sw, kept, in_air], bal) = solve.reflect(carry, (p, ev, out));
    if PROBE_ET_ON.load(std::sync::atomic::Ordering::Relaxed) && g.part.is_none() {
        for v in gas.iter().filter(|v| v.up && v.key() == PROBE_KEY.load(std::sync::atomic::Ordering::Relaxed)) {
            let sp = v.split(cx.s, bal.ts, cx.dt);
            if let Ok(mut l) = PROBE_ET.lock() {
                if l.len() <= g.cell {
                    l.resize(g.cell + 1, [0.0; 2]);
                }
                l[g.cell][0] += sp[0];
                l[g.cell][1] += sp[1];
            }
        }
    }
    hold(cx, g, (air, adt * sw), carry, (p, loss));
    solve.rain(&bal, (ev, carry), soak);
    // A leaf catches no more than the light at the ground, and none of a cover with no capture area: the light a unit
    // of capture area meets is at most the sun's.
    let per_area = if cover > 0.0 && a > 0.0 { (cover / a).min(1.0) } else { 1.0 };
    [adt * sw, sun * per_area * dt, kept * adt, adt * top * in_air]
}

/// PROBE: what each cell's soil and second film evaporated while on, mol.
pub static PROBE_ET: std::sync::Mutex<Vec<[f64; 2]>> = std::sync::Mutex::new(Vec::new());
pub static PROBE_ET_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub static PROBE_KEY: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
