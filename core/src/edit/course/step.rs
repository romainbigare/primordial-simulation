//! One step of a flood's course (`Field::step`): the shallow liquid's equations in their local-inertial form, the
//! liquid's own advection of momentum left out (Bates, Horritt and Fewtrell 2010), in the q-centred scheme of de Almeida,
//! Bates, Freer and Souvignet 2012, the friction semi-implicit. Across each face between two samples, of length L
//! between their centres, the unit discharge q (m²/s) moves by gravity down the slope of the liquid's surface η and
//! is slowed by the bed and the plants' stems (`drag::friction`):
//!   q⁺ = (θ q + (1 − θ)/2 (q₋ + q₊) − g h Δt (η_b − η_a) / L) / (1 + Δt F(h) |q|),
//! h the depth of the liquid over the face (the higher surface over the higher ground), q₋ and q₊ the faces before and
//! after it the same way (θ = 1 on a face the liquid did not cross in the step before: at a wetting front the smoothing
//! would hand a face metres of the discharge of the deep faces beside it, a flow tens of m/s fast over a few cm).
//! Liquid shallower than `WET_LEAST_M` over a face does not cross it, so a surface at rest over any ground stays at rest
//! (the scheme is well balanced) and the front wets and dries the ground with no negative depth. A channel narrower
//! than a sample (Neal, Schumann and Bates 2012) is a link of its own along the samples' way, as wide as the channel, as
//! deep as the liquid over its banks and its own depth, and of the bed's friction only; the face it runs along is that
//! much narrower. No sample gives in a step more than it holds: where its faces would take
//! more, they all take that share less (laws.md 3.4). Each sample's depth then changes by what crossed its faces over
//! its area, and the rain falls on it. A step lasts `COURANT` of the time a gravity wave takes to cross the narrowest
//! sample it wets on its depth (Bates 2010), so the step is set by the state alone.

use super::drag::friction;
use super::field::{Field, Ground, AROUND, E, N, NO, NO_WAY, S, W};

/// Liquid shallower than this over a face does not cross it, m: the tip of a wetting front (de Almeida and others 2012).
pub(in crate::edit) const WET_LEAST_M: f64 = 1e-3;
/// The weight of a face's own discharge in the q-centred scheme, the rest its two neighbours' the same way: 0.7 damps the
/// scheme's checkerboard of discharges with little loss (de Almeida and others 2012).
const THETA: f64 = 0.7;
/// The share of the time a gravity wave takes to cross a sample that a step lasts: the scheme is stable
/// up to about 0.7 (Bates and others 2010; de Almeida and others 2012).
const COURANT: f64 = 0.7;
/// A depth's share a step may round below zero, the rounding of its sums: more is an overdraw (`Field::clipped`).
const ROUNDING: f64 = 1e-9;
/// The ways of `AROUND` that run east, west, south and north: a channel along one runs along that face.
const WAY_E: u8 = 4;
const WAY_W: u8 = 3;
const WAY_S: u8 = 6;
const WAY_N: u8 = 1;

/// The law a step follows: gravity, m/s², Manning's n of the bare ground, and the depth over a plant's roots under
/// which they drown, m (`Field::deep_s`).
pub(super) struct Law {
    pub g: f64,
    pub n: f64,
    pub roots: f64,
}

/// What forces a step, of each sample of the set: the rise of the open liquid over it at the step's start where a surge
/// comes ashore over it, m, the most that rise reaches while the surges under way run, m (none once they have passed),
/// and the rain that falls on it over the step, m.
#[derive(Clone, Debug, Default)]
pub(super) struct Forced {
    pub lift: Vec<f64>,
    pub most: Vec<f64>,
    pub rain: Vec<f64>,
}

/// What a step did: the liquid that came into the set from the open liquid and the rain, m³, and that left it into the
/// open liquid, m³; the fastest any liquid ran, m/s; and the step the state now allows, s.
pub(super) struct Done {
    pub came: f64,
    pub left: f64,
    pub fastest: f64,
    pub next: f64,
}

/// A face of the set: the sample that holds its discharge (`Field::qx` or `qy`), whether it is a south face (else an
/// east one), and the samples west or north of it (a) and east or south (b).
#[derive(Clone, Copy)]
struct Face {
    at: usize,
    south: bool,
    a: usize,
    b: usize,
}

/// The new discharges of a step before and after their limit (`Field::step`) and the depths they cross their faces at,
/// and what each sample gives, m³ and then m³/s; kept between steps only for their room.
#[derive(Clone, Debug, Default)]
pub(super) struct Room {
    qx: Vec<f64>,
    qy: Vec<f64>,
    hx: Vec<f64>,
    hy: Vec<f64>,
    qc: Vec<f64>,
    out: Vec<f64>,
    net: Vec<f64>,
}

impl Field {
    /// The faces of sample `c` (not of the open liquid) the step moves liquid across: its east and south faces, and its
    /// west and north ones where the open liquid lies there (the open liquid moves none itself).
    fn faces(&self, c: usize) -> [Option<Face>; 4] {
        let nb = self.nb[c];
        let open = |s: usize| nb[s] != NO && self.open[nb[s] as usize];
        let e = (nb[E] != NO).then(|| Face { at: c, south: false, a: c, b: nb[E] as usize });
        let s = (nb[S] != NO).then(|| Face { at: c, south: true, a: c, b: nb[S] as usize });
        let w = open(W).then(|| Face { at: nb[W] as usize, south: false, a: nb[W] as usize, b: c });
        let n = open(N).then(|| Face { at: nb[N] as usize, south: true, a: nb[N] as usize, b: c });
        [e, s, w, n]
    }

    /// The length between the centres of face `f`'s samples and its width, m: narrower by the channels that run along it.
    fn shape(&self, f: Face) -> (f64, f64) {
        let along = |c: usize, way: u8| if self.way[c] == way { self.cw[c] as f64 } else { 0.0 };
        if f.south {
            (self.grid.dy, (0.5 * (self.dx(f.a) + self.dx(f.b)) - along(f.a, WAY_S) - along(f.b, WAY_N)).max(0.0))
        } else {
            (self.dx(f.a), (self.grid.dy - along(f.a, WAY_E) - along(f.b, WAY_W)).max(0.0))
        }
    }

    /// The length of the channel of sample `c` to the sample it leads to, m.
    fn reach(&self, c: usize, t: usize) -> f64 {
        let (dx, dy) = AROUND[self.way[c] as usize];
        (dx as f64 * 0.5 * (self.dx(c) + self.dx(t))).hypot(dy as f64 * self.grid.dy)
    }

    /// The discharge face `f` held before the step, and those of the faces before and after it the same way.
    fn around(&self, f: Face) -> [f64; 3] {
        let q = if f.south { &self.qy } else { &self.qx };
        let before = self.nb[f.a][if f.south { N } else { W }];
        [q[f.at], if before == NO { 0.0 } else { q[before as usize] }, q[f.b]]
    }

    /// The depth of the liquid over the face between samples `a` and `b`, m: the higher surface over the higher floor
    /// (`Field::floor`), with the open liquid risen by `lift` m of each (`Forced::lift`; none where it is thinner than
    /// `WET_LEAST_M`); and the surfaces of `a` and `b`.
    fn over(&self, a: usize, b: usize, lift: &[f64]) -> (f64, f64, f64) {
        let (la, lb) = (self.level(a, lift[a]), self.level(b, lift[b]));
        let h = la.max(lb) - self.floor(a).max(self.floor(b));
        (if h > WET_LEAST_M { h } else { 0.0 }, la, lb)
    }

    /// The discharge `q` across a face `width` m wide between samples `a` and `b` of surfaces `la` and `lb` over a step of
    /// `dt` s, no more than draws the sample it takes from down to the face's floor and `WET_LEAST_M` over it (none where
    /// it stands lower): liquid under a crest does not cross it, whatever the flow's momentum, and a hollow is not drawn
    /// below its pass.
    fn under_crest(&self, q: f64, (a, b): (usize, usize), (la, lb): (f64, f64), (width, dt): (f64, f64)) -> f64 {
        let crest = self.floor(a).max(self.floor(b)) + WET_LEAST_M;
        let (giver, level) = if q > 0.0 { (a, la) } else { (b, lb) };
        if self.open[giver] {
            return q;
        }
        let most = ((level - crest) * self.area(giver) / (width * dt).max(1e-9)).max(0.0);
        q.clamp(-most, most)
    }

    /// The frontal area of the stems of the samples `a` and `b` that stand in liquid `h` deep, a m² of ground, and of
    /// all their stems a m of height (`Stems::frontal`): their means, of those not under the open liquid.
    fn frontal(&self, (a, b): (usize, usize), h: f64, ground: &impl Ground) -> (f64, f64) {
        let (mut frontal, mut tall, mut n) = (0.0, 0.0, 0.0);
        for c in [a, b].into_iter().filter(|&c| !self.open[c]) {
            let (f, t) = ground.stems(self.stems[c]).frontal(h);
            (frontal, tall, n) = (frontal + f, tall + t, n + 1.0);
        }
        let n = f64::max(n, 1.0);
        (frontal / n, tall / n)
    }

    /// The new discharge of face `f` over `dt` s (the module's doc), and the depth it crosses the face at, m.
    fn face_flux(&self, f: Face, (dt, law, lift): (f64, &Law, &[f64]), ground: &impl Ground) -> (f64, f64) {
        let (h, la, lb) = self.over(f.a, f.b, lift);
        if h <= 0.0 {
            return (0.0, 0.0);
        }
        let [q, before, after] = self.around(f);
        let len = self.shape(f).0;
        // (A face the liquid did not cross in the step before has no discharge of its own to smooth: the deep faces
        // beside it do not lend it theirs.)
        let wet_before = if f.south { self.hy[f.at] } else { self.hx[f.at] } > 0.0;
        let centred = if wet_before { THETA * q + 0.5 * (1.0 - THETA) * (before + after) } else { q };
        let q = (centred - law.g * h * dt * (lb - la) / len)
            / (1.0 + dt * friction(law.g, law.n, h, self.frontal((f.a, f.b), h, ground)) * q.abs());
        (self.under_crest(q, (f.a, f.b), (la, lb), (self.shape(f).1, dt)), h)
    }

    /// The new discharge along the channel of sample `c` to sample `t` over `dt` s: a channel's own depth under the liquid
    /// over its banks, the bed's friction only (the module's doc).
    fn channel_flux(&self, (c, t): (usize, usize), (dt, law, lift): (f64, &Law, &[f64])) -> f64 {
        let (h, la, lb) = self.over(c, t, lift);
        if h <= 0.0 {
            return 0.0;
        }
        let deep = h + self.cd[c] as f64;
        let q = self.qc[c];
        let q = (q - law.g * deep * dt * (lb - la) / self.reach(c, t)) / (1.0 + dt * friction(law.g, law.n, deep, (0.0, 0.0)) * q.abs());
        self.under_crest(q, (c, t), (la, lb), (self.cw[c] as f64, dt))
    }

    /// The channel of sample `c` and the sample it leads to, where both are in the set.
    fn link(&self, c: usize) -> Option<usize> {
        (self.way[c] != NO_WAY && self.to[c] != NO).then_some(self.to[c] as usize)
    }

    /// The velocity of the liquid over the banks of sample `c`, m/s east and south (none where it holds under
    /// `WET_LEAST_M`), the flow the plants on them stand in: each way, what crosses its two faces over the depths it
    /// crosses them at (`Field::hx`, `hy`), the velocity at the faces where the scheme carries it (Bates and others
    /// 2010). A sample's own depth is not the depth its flow runs at: a bore that climbs onto a thin film from a deep
    /// neighbour crosses the face metres deep.
    pub fn bank_velocity(&self, c: usize) -> [f64; 2] {
        if self.open[c] || self.d[c] <= WET_LEAST_M {
            return [0.0; 2];
        }
        let nb = self.nb[c];
        let side = |s: usize, v: &[f64]| if nb[s] == NO { 0.0 } else { v[nb[s] as usize] };
        let at = |q: f64, h: f64| if h > 0.0 { q / h } else { 0.0 };
        [
            at(side(W, &self.qx) + self.qx[c], side(W, &self.hx) + self.hx[c]),
            at(side(N, &self.qy) + self.qy[c], side(N, &self.hy) + self.hy[c]),
        ]
    }

    /// The mean velocity of the liquid of sample `c` across its width, m/s east and south: over its banks their velocity
    /// (`bank_velocity`), along its channel the channel's discharge over its depth there, each by the share of the width
    /// it takes (none where it holds under `WET_LEAST_M`).
    pub fn velocity(&self, c: usize) -> [f64; 2] {
        let [ux, uy] = self.bank_velocity(c);
        if self.way[c] == NO_WAY || self.open[c] || self.d[c] <= WET_LEAST_M {
            return [ux, uy];
        }
        let (dx, dy) = AROUND[self.way[c] as usize];
        let wide = (self.cw[c] as f64 / self.dx(c).min(self.grid.dy)).min(1.0);
        let along = self.qc[c] / (self.d[c] + self.cd[c] as f64) / (dx as f64).hypot(dy as f64);
        [(1.0 - wide) * ux + wide * along * dx as f64, (1.0 - wide) * uy + wide * along * dy as f64]
    }

    /// One step of `dt` s from the time `t` s of the course, forced by `forced` (the module's doc). The samples beside
    /// those whose liquid moved join the set (`Field::spread_from`). Returns what it did (`Done`).
    pub fn step(&mut self, (dt, t): (f64, f64), law: &Law, forced: &Forced, ground: &mut impl Ground, room: &mut Room) -> Done {
        let n = self.len();
        for v in [&mut room.qx, &mut room.qy, &mut room.hx, &mut room.hy, &mut room.qc, &mut room.out, &mut room.net] {
            v.clear();
            v.resize(n, 0.0);
        }
        let at = (dt, law, forced.lift.as_slice());
        // (The new discharges, and what each sample would give.)
        for c in (0..n).filter(|&c| !self.open[c]) {
            for f in self.faces(c).into_iter().flatten() {
                let (q, h) = self.face_flux(f, at, ground);
                *(if f.south { &mut room.qy } else { &mut room.qx }).get_mut(f.at).expect("a face") = q;
                *(if f.south { &mut room.hy } else { &mut room.hx }).get_mut(f.at).expect("a face") = h;
                let giver = if q > 0.0 { f.a } else { f.b };
                room.out[giver] += q.abs() * self.shape(f).1 * dt;
            }
            if let Some(t) = self.link(c) {
                let q = self.channel_flux((c, t), at);
                room.qc[c] = q;
                room.out[if q > 0.0 { c } else { t }] += q.abs() * self.cw[c] as f64 * dt;
            }
        }
        // (No sample gives more than it holds: its share of what it would give.)
        let limit: Vec<f64> = (0..n)
            .map(|c| if self.open[c] || room.out[c] <= self.d[c] * self.area(c) { 1.0 } else { self.d[c] * self.area(c) / room.out[c] })
            .collect();
        room.out.iter_mut().for_each(|v| *v = 0.0);
        let mut done = Done { came: 0.0, left: 0.0, fastest: 0.0, next: f64::INFINITY };
        for c in 0..n {
            if self.open[c] {
                continue;
            }
            for f in self.faces(c).into_iter().flatten() {
                let q = if f.south { room.qy[f.at] } else { room.qx[f.at] };
                let q = q * limit[if q > 0.0 { f.a } else { f.b }];
                *(if f.south { &mut self.qy } else { &mut self.qx }).get_mut(f.at).expect("a face") = q;
                *(if f.south { &mut self.hy } else { &mut self.hx }).get_mut(f.at).expect("a face") =
                    if f.south { room.hy[f.at] } else { room.hx[f.at] };
                self.carry((f.a, f.b), q * self.shape(f).1, dt, (room, &mut done));
            }
            if let Some(t) = self.link(c) {
                let q = room.qc[c] * limit[if room.qc[c] > 0.0 { c } else { t }];
                self.qc[c] = q;
                self.carry((c, t), q * self.cw[c] as f64, dt, (room, &mut done));
            }
        }
        self.settle_step((dt, t), law, forced, &mut done, room);
        let spread: Vec<usize> =
            (0..n).filter(|&c| !self.open[c] && !self.spread[c] && self.d[c].to_bits() != self.start[c].to_bits()).collect();
        spread.into_iter().for_each(|c| self.spread_from(c, ground));
        done
    }

    /// `q` m³/s carried from sample `a` to `b` (back where under none) over `dt` s: what each gains and gives (`Room::net`,
    /// `Room::out`), and what came from and went to the open liquid (`Done`, `Field::got`).
    fn carry(&mut self, (a, b): (usize, usize), q: f64, dt: f64, (room, done): (&mut Room, &mut Done)) {
        let v = q * dt;
        let (from, to) = if v > 0.0 { (a, b) } else { (b, a) };
        let v = v.abs();
        room.net[from] -= v;
        room.net[to] += v;
        room.out[from] += v / dt;
        if self.open[from] {
            done.came += v;
        }
        if self.open[to] {
            done.left += v;
            self.got[to] += v;
        }
    }

    /// The time a gravity wave takes to cross sample `c`, s, on its liquid's depth as it stands (and its channel's), of
    /// the open liquid on the most `most` m a surge raises it (none where it moves none: infinite): the step's limit of Bates and others 2010 (their eq. 14) and de Almeida and others 2012, set by the
    /// depth alone. The liquid's own speed is left out as the scheme leaves out its advection: on a thin film it is a
    /// speed the face's depth never carries.
    fn crossing(&self, c: usize, g: f64, most: f64) -> f64 {
        let wide = self.dx(c).min(self.grid.dy);
        if self.open[c] {
            return if most > 0.0 { wide / (g * most).sqrt() } else { f64::INFINITY };
        }
        if self.d[c] <= WET_LEAST_M {
            return f64::INFINITY;
        }
        let deep = self.d[c] + if self.way[c] == NO_WAY { 0.0 } else { self.cd[c] as f64 };
        wide / (g * deep).sqrt()
    }

    /// The longest step the state allows, s: `COURANT` of the least time a gravity wave takes to cross a sample
    /// (`crossing`), the open liquid on the most `most` m a surge raises each.
    pub fn allows(&self, g: f64, most: &[f64]) -> f64 {
        COURANT * (0..self.len()).map(|c| self.crossing(c, g, most.get(c).copied().unwrap_or(0.0))).fold(f64::INFINITY, f64::min)
    }

    /// The depths after a step of `dt` s from `t` s: what crossed the faces over each sample's area, and the rain
    /// (`Forced::rain`); the records (`Field`); the fastest flow and the next step (`Done`, `allows`).
    fn settle_step(&mut self, (dt, t): (f64, f64), law: &Law, forced: &Forced, done: &mut Done, room: &Room) {
        for c in 0..self.len() {
            if !self.open[c] {
                let area = self.area(c);
                let rain = forced.rain[c];
                done.came += rain * area;
                let d = self.d[c] + room.net[c] / area + rain;
                // (The limit on what a sample gives keeps its depth from below zero but for the rounding of the sums.)
                debug_assert!(d >= -ROUNDING * self.d[c].max(WET_LEAST_M), "sample {} overdrawn to {d} m", self.k[c]);
                self.clipped += (-d).max(0.0) * area;
                self.d[c] = d.max(0.0);
                self.through[c] = self.stream(c, room.out[c]) as f32;
                self.most[c] = self.most[c].max(room.out[c] as f32);
                self.record(c, (dt, t), law, done);
            }
            done.next = done.next.min(self.crossing(c, law.g, forced.most[c]));
        }
        done.next *= COURANT;
    }

    /// The stream through sample `c`, m³/s, of `out` m³/s running out of it in all: overland flow gathers into a sample's
    /// low line only while it runs as a thin sheet over the banks, no deeper than `FLOODED_LEAST_M`; deeper, the
    /// channel lies under the flood and carries only its own discharge along its way.
    fn stream(&self, c: usize, out: f64) -> f64 {
        if self.d[c] <= crate::edit::FLOODED_LEAST_M {
            out
        } else {
            (self.qc[c] * self.cw[c] as f64).abs()
        }
    }

    /// The records of sample `c` after a step of `dt` s from `t` s (`Field`), and the fastest flow (`Done`).
    fn record(&mut self, c: usize, (dt, t): (f64, f64), law: &Law, done: &mut Done) {
        let d = self.d[c];
        if d <= WET_LEAST_M {
            return;
        }
        let v = self.velocity(c);
        let speed = v[0].hypot(v[1]);
        if self.arrive[c].is_nan() {
            self.arrive[c] = (t + dt) as f32;
        }
        self.peak[c] = self.peak[c].max(d as f32);
        self.fast[c] = self.fast[c].max(speed as f32);
        let bank = self.bank_velocity(c);
        let u2 = bank[0] * bank[0] + bank[1] * bank[1];
        if (d * d * u2) as f32 > self.push[c] {
            let u = u2.sqrt();
            (self.push[c], self.lean[c]) = ((d * d * u2) as f32, [(bank[0] / u) as f32, (bank[1] / u) as f32]);
        }
        self.rush[c] = self.rush[c].max(u2 as f32);
        if d > law.roots {
            self.deep_s[c] += dt as f32;
        }
        done.fastest = done.fastest.max(speed);
    }
}
