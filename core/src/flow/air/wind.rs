//! Wind: what moves air between neighbouring air nodes (laws.md 1.6): the three pushes on each link as rates, from the
//! air of the step's start (`pushes`), and what the air's days move by them (`daily`): each block evened (`even`), then
//! the wind across the links between blocks (`wind`).

use super::super::Scratch;
use super::cell::Cell;
use super::daily::Moved;
use super::edge::{beyond_offset, columns};
use super::stretch::Stretch;
use crate::{
    solve::line::{self, Lines},
    space::Level,
    units::R_GAS,
    Config, World, AIR,
};

/// A fit of a gradient whose neighbours nearly line up (the determinant below this share of the product of its
/// diagonal) is made along each axis alone.
const SINGULAR: f64 = 1e-9;

/// The links of the air level that share a border (width above 0), with their ends.
#[derive(Debug)]
pub(super) struct Links {
    pub(super) id: Vec<usize>,
    pub(super) a: Vec<u32>,
    pub(super) b: Vec<u32>,
}

impl Links {
    pub(super) fn of(air: &Level) -> Links {
        let id: Vec<usize> = (0..air.a().len()).filter(|&l| air.width()[l] > 0.0).collect();
        let (a, b) = id.iter().map(|&l| (air.a()[l], air.b()[l])).unzip();
        Links { id, a, b }
    }
}

/// The pushes on each link (`Links`): mixing by eddies, mol/s each way, and the heat they carry from its `a` to its
/// `b` over what the two columns' mean heat per mol carries, W (`stir`); overturning, mol/s of the lower half from its
/// `a` to its `b` (the upper half comes back), and the heat its halves carry from its `b` to its `a` over what their
/// mean heat per mol carries, W (`contrast`); and the conductance of the evening of pressure, mol/(Pa s).
#[derive(Clone)]
pub(super) struct Pushes {
    pub(super) mix: Vec<f64>,
    pub(super) stir: Vec<f64>,
    pub(super) over: Vec<f64>,
    pub(super) contrast: Vec<f64>,
    pub(super) even: Vec<f64>,
    pub(super) through: Vec<f64>,
}

/// One end of a link as its pushes read it (`push`): its air's mol per m³, the mean height of its ground, m, its
/// latitude, degrees, its warmth's gradient [east, south], K per m of the map (the warmth, K, its temperature raised to
/// a common height by its drop with height); the rise of a mol's static
/// energy over its column's height, J/(mol m); the energy a mol of its near-ground air holds over its column's mean heat
/// per mol, J/mol (`aloft`); the speed of sound in it, m/s; and its pressure per mol, Pa/mol.
pub(super) struct End {
    pub(super) rho: f64,
    pub(super) aloft: f64,
    pub(super) za: f64,
    pub(super) lat: f64,
    pub(super) grad: [f64; 2],
    pub(super) rise: f64,
    pub(super) sound: f64,
    pub(super) c: f64,
}

impl End {
    /// Air node `j` as the last state left it (`Scratch::nt`, `capa`, `mass`, `ta`, `gam`) and its warmth's gradient
    /// `grad`.
    pub(super) fn of(cfg: &Config, s: &Scratch, air: &Level, j: usize, grad: [f64; 2]) -> End {
        // A mol's static energy, cp T + M g z, grows with height by M g - cp gam as its temperature falls by gam.
        let rise = (cfg.gravity * s.mass[j] - s.capa[j] * s.gam[j]) / s.nt[j].max(f64::MIN_POSITIVE);
        // gamma = cp / (cp - R) per mol; p = c n with c = RT/V.
        let cp = s.capa[j] / s.nt[j];
        let sound = (cp / (cp - R_GAS) * R_GAS * s.ta[j] * s.nt[j] / s.mass[j]).sqrt();
        let aloft = aloft(cp, s.mass[j] / s.nt[j] * cfg.gravity, s.gam[j], (s.zair[j], s.za[j]));
        End { rho: s.nt[j] / s.vol[j], aloft, za: s.za[j], lat: air.lat()[j], grad, rise, sound, c: R_GAS * s.ta[j] / s.vol[j] }
    }
}

/// What a mol of a column's near-ground air holds over the column's mean heat per mol, J/mol, the column of `cp`
/// J/(mol K) cooling by `gam` K/m with height, its mean at `zair` m, its ground at `za` m, a mol weighing `mg` N: the
/// near-ground air's static energy cp T + M g z (its temperature at the ground, `at_height`) less the mean's cp T. So
/// a column's near-ground energy per mol is its heat per mol plus this.
pub(super) fn aloft(cp: f64, mg: f64, gam: f64, (zair, za): (f64, f64)) -> f64 {
    cp * gam * (zair - za) + mg * za
}

/// The pushes on a link from end `a` to end `b`, of width `wd` and length `d` as the stretched air takes them
/// (`Stretch::length`), `ab` apart on the map, m [east, south]: its eddies, mol/s each way; its overturning, mol/s of the
/// lower half from `a` to `b`; the heat its halves carry from `b` to `a` over their mean heat per mol, W; the conductance
/// of its evening of pressure, mol/(Pa s) (`Pushes`); and the heat its eddies carry from `a` to `b` over what the
/// columns' mean heat per mol carries, W: each mol they exchange holds its column's near-ground energy (`aloft`), as
/// eddies stir the lower air, where the contrast is the ground's. The upper half holds more heat per mol than the lower
/// (the rise of the static energy over half the column's depth), and the part of the overturning down the gradient
/// carries that from the warmer column to the colder; the part turned across the link runs along the isotherms, so what
/// its halves carry of it warms no column (a flow along the isotherms crosses none; Holton 2004, 3.4) and it carries
/// none. Down the gradient it runs inside the month's overturning cell (`Cell::share`).
pub(super) fn push(cfg: &Config, st: Stretch, (a, b): (&End, &End), (wd, d, ab): (f64, f64, [f64; 2]), cell: &Cell) -> [f64; 5] {
    let (rho, depth) = column(cfg, a, b);
    let lat = (a.lat + b.lat) / 2.0;
    let (turn, cell) = (cfg.rotation * lat.to_radians().sin(), cell.share(lat));
    // The warmth's differences along the link and across it, as the mean of its ends' fitted gradients times its
    // offset: on the map's metres, as the stretch lengthens both alike. A fitted gradient reads the warmth over each
    // end's neighbours, so a wave no longer than two nodes, the mesh's own mode and no flow of air's, drives none.
    let (ga, gb) = (a.grad, b.grad);
    let along = ((ga[0] + gb[0]) * ab[0] + (ga[1] + gb[1]) * ab[1]) / 2.0;
    let across = ((ga[0] + gb[0]) * ab[1] - (ga[1] + gb[1]) * ab[0]) / 2.0;
    let mix = st.per_column(cfg.mix * rho * depth * wd / d);
    // A mass flux by the gradient, the difference along the link over its length `d`, through its half cross-section,
    // so it does not depend on `d`: down the gradient inside the cell of the low latitudes (`in_cell`).
    let per_k = st.per_column(cfg.wind / d * rho * wd * depth / 2.0);
    let (down, over) = (per_k * cell * along, per_k * (cell * along + turn * across));
    let contrast = halves_heat(down, (a, b), depth);
    // Sound crosses the link in d / its speed. The stretched column holds the stretch squared times the mol at the same
    // pressure, so its c is that much less, and its rate per column of the map (`Stretch::per_column`) is this, with
    // the map's c, over the stretched `d`.
    let even = (a.sound + b.sound) / 2.0 / (d * (a.c + b.c));
    [mix, over, contrast, even, mix * (a.aloft - b.aloft)]
}

/// The air of a link between ends `a` and `b` (`End`): its mol per m³, their mean, and its column's depth over their
/// mean height (`air::column_depth`), m.
pub(super) fn column(cfg: &Config, a: &End, b: &End) -> (f64, f64) {
    ((a.rho + b.rho) / 2.0, super::column_depth(cfg.air_top_m, (a.za + b.za) / 2.0))
}

/// The heat that `flux` mol/s of a lower half flowing from end `a` to end `b`, and as much of the upper half back,
/// carry from `b` to `a` over their mean heat per mol, W, the column `depth` m deep: the upper half holds more heat per
/// mol than the lower by the rise of the static energy (`End::rise`), and the middles of the halves lie half the depth
/// apart. So where air rises, fed from below and leaving aloft, it cools as rising air does (Neelin and Held 1987).
pub(super) fn halves_heat(flux: f64, (a, b): (&End, &End), depth: f64) -> f64 {
    flux * (a.rise + b.rise) / 2.0 * depth / 2.0
}

/// What the wind carries across a link from end `a` to end `b`, of stretched width `wd` and `ab` apart on the map, m
/// [east, south], for the winds `(wa, wb)` at its ends, m/s [east, south]: the flow of the lower half from `a` to `b`,
/// mol/s (back where the wind blows from `b`), and the heat its halves carry from `b` to `a` over their mean heat per
/// mol, W. The speed across the face is the ends' mean along the link; the flow is that speed times the air's mol per m³
/// over the face of the lower half (`column`'s depth over two), a rate between the stretched columns of the map
/// (`Stretch::per_column`). It is a through-flow: the sender's lower air enters the receiver's lower half and no upper
/// half goes back (`Implicit`); the lower half holds less heat per mol than the column's mean by half the rise of the
/// static energy over half its depth, so the heat it carries over the mean is half of `halves_heat`'s, and its sign that
/// of the flow. Where the flows into a node do not balance (the wind converges or diverges: air rising or sinking out of
/// the lower half; Holton 2004, 3.2) the node's pressure is the node's to even (`wind::pressure`).
pub(super) fn carried(
    cfg: &Config,
    st: Stretch,
    (a, b): (&End, &End),
    (wd, ab): (f64, [f64; 2]),
    (wa, wb): ([f64; 2], [f64; 2]),
) -> [f64; 2] {
    let (rho, depth) = column(cfg, a, b);
    let along = ((wa[0] + wb[0]) * ab[0] + (wa[1] + wb[1]) * ab[1]) / 2.0 / ab[0].hypot(ab[1]).max(f64::MIN_POSITIVE);
    let flux = st.per_column(rho * along * wd * depth / 2.0);
    [flux, halves_heat(flux, (a, b), depth) / 2.0]
}

impl Pushes {
    /// These pushes with what the wind `wind` (per node, m/s [east, south]) carries across the links between blocks
    /// (`border`, of `links`) added to the through-flow of the lower half and the heat it carries (`carried`).
    pub(super) fn carry(
        &mut self,
        ends: &[End],
        (air, st): (&Level, Stretch),
        (links, border): (&Links, &[usize]),
        wind: impl Fn(usize) -> [f64; 2],
        cfg: &Config,
    ) {
        for &l in border {
            let (a, b) = (links.a[l] as usize, links.b[l] as usize);
            let wd = st.length(air.width()[links.id[l]]);
            let [flux, heat] = carried(cfg, st, (&ends[a], &ends[b]), (wd, air.offset(a, b)), (wind(a), wind(b)));
            self.through[l] += flux;
            self.contrast[l] += heat;
        }
    }

    /// These pushes with the lower halves' flows `drawn` (`draw::Draw::flows`) on the links between blocks (`border`,
    /// by their place, mol/s from each link's `a` to its `b`) added to the overturning's, and the heat their halves carry
    /// (`halves_heat`) to its contrast. The eddies' mixing stays whole: it is their net flux down the gradient, and the
    /// drawn flow, whose sign follows the weather's lift, is not a part of it (laws.md 1.6).
    pub(super) fn drawn(&self, ends: &[End], links: &Links, border: &[usize], drawn: &[f64], cfg: &Config) -> Pushes {
        let mut p = self.clone();
        for (&l, &f) in border.iter().zip(drawn) {
            let (a, b) = (&ends[links.a[l] as usize], &ends[links.b[l] as usize]);
            p.over[l] += f;
            p.contrast[l] += halves_heat(f, (a, b), column(cfg, a, b).1);
        }
        p
    }
}

/// Three pushes on each link (`push`): the column's pressure, evened in the time sound takes to cross it (Lamb waves,
/// Lindzen 1990, 9.2); overturning by the warmth gradient, its lower half toward the warmer node at `wind` per K/m
/// inside the month's cell of the low latitudes (`Cell`), turned by the rotation at the link's latitude; and eddy
/// mixing (`mix` × width / length). Each over the link's length and
/// width as the stretched air takes them, and a rate between the stretched columns (`Stretch`). From the air of each
/// node as the last state left it (`ends`).
pub(super) fn pushes(cfg: &Config, st: Stretch, ends: &[End], air: &Level, (links, cell): (&Links, &Cell)) -> Pushes {
    let v = || Vec::with_capacity(links.id.len());
    let mut p = Pushes { mix: v(), stir: v(), over: v(), contrast: v(), even: v(), through: vec![0.0; links.id.len()] };
    for &l in &links.id {
        let (a, b, wd, d) = (air.a()[l] as usize, air.b()[l] as usize, st.length(air.width()[l]), st.length(air.dist()[l]));
        let [mix, over, contrast, even, stir] = push(cfg, st, (&ends[a], &ends[b]), (wd, d, air.offset(a, b)), cell);
        p.mix.push(mix);
        p.stir.push(stir);
        p.over.push(over);
        p.contrast.push(contrast);
        p.even.push(even);
    }
    p
}

/// Each air node as an end of its links (`End`), as the last state left it: its warmth, its temperature raised to a
/// common height by its drop with height, and that's gradient (`gradient`).
pub(super) fn ends(w: &World, s: &Scratch) -> Vec<End> {
    let (cfg, air) = (&w.cfg, w.mesh.level(AIR));
    let warmth: Vec<f64> = (0..air.n()).map(|j| s.ta[j] + s.gam[j] * s.zair[j]).collect();
    // An edge node's neighbours include the columns of the planet's air beyond it (`edge::columns`), as a node inside
    // the map has its neighbours on every side.
    let mut beyond = vec![Vec::new(); air.n()];
    for (j, side, _, b) in columns(w) {
        beyond[j].push((beyond_offset(side, air.area()[j].sqrt()), b.warmth));
    }
    let grad = gradient(air, &warmth, &beyond);
    (0..air.n()).map(|j| End::of(cfg, s, air, j, grad[j])).collect()
}

/// The gradient of `v` at each node [east, south], per m: the least-squares fit of its differences to its bordering
/// nodes and to the points `beyond` it (per node, each its offset, m, and value; none where it is empty), 0 along an
/// axis with none.
pub(super) fn gradient(air: &Level, v: &[f64], beyond: &[Vec<([f64; 2], f64)>]) -> Vec<[f64; 2]> {
    (0..air.n())
        .map(|j| {
            let (mut m, mut r) = ([0.0; 3], [0.0; 2]);
            let links = air.around(j).0.iter().zip(air.around(j).1).filter(|e| air.width()[*e.0 as usize] > 0.0);
            let points =
                links.map(|(_, &k)| (air.offset(j, k as usize), v[k as usize])).chain(beyond.get(j).into_iter().flatten().copied());
            for (d, value) in points {
                let dv = value - v[j];
                m = [m[0] + d[0] * d[0], m[1] + d[0] * d[1], m[2] + d[1] * d[1]];
                r = [r[0] + d[0] * dv, r[1] + d[1] * dv];
            }
            let det = m[0] * m[2] - m[1] * m[1];
            if det > SINGULAR * m[0] * m[2] {
                [(m[2] * r[0] - m[1] * r[1]) / det, (m[0] * r[1] - m[1] * r[0]) / det]
            } else {
                [r[0] / m[0].max(f64::MIN_POSITIVE), r[1] / m[2].max(f64::MIN_POSITIVE)]
            }
        })
        .collect()
}

/// Each block's air evened out: every gas of each node in proportion to its volume, and the heat so that the warmth of
/// each (its temperature at its mean height, raised to a common height by the block's drop with height, as the wind's
/// overturning reads it, `wind::pushes`) is the block's; so its pressure, shares and warmth are the block's. What
/// moves goes from the block's hub to each other node, pairs `first` on (`Moved`); the node the mass enters pays its
/// lift.
pub(super) fn even(w: &World, s: &Scratch, blocks: &[Vec<u32>], (x, e): (&mut [f64], &mut [f64]), first: usize, moved: &mut Moved) {
    let (na, ng, pairs, g) = (e.len(), s.state.gas.len(), moved.heat.len(), w.cfg.gravity);
    let mut p = first;
    for nodes in blocks.iter().filter(|b| b.len() > 1) {
        let (hub, vol) = (nodes[0] as usize, nodes.iter().map(|&j| s.vol[j as usize]).sum::<f64>());
        let gas: Vec<f64> = (0..ng).map(|q| nodes.iter().map(|&j| x[q * na + j as usize]).sum()).collect();
        let heat: f64 = nodes.iter().map(|&j| e[j as usize]).sum();
        // Each node's heat capacity once evened, J/K; the block's drop with height, K/m, and its warmth, K: its heat with
        // what that drop takes from its mean height, over its capacity.
        let capa = |j: usize| s.state.gas.iter().enumerate().map(|(q, &k)| gas[q] * s.vol[j] / vol * s.sp[k].cp).sum::<f64>();
        let caps: Vec<f64> = nodes.iter().map(|&j| capa(j as usize)).collect();
        let all = caps.iter().sum::<f64>().max(f64::MIN_POSITIVE);
        let gam = nodes.iter().zip(&caps).map(|(&j, c)| c * s.gam[j as usize]).sum::<f64>() / all;
        let warmth = (heat + nodes.iter().zip(&caps).map(|(&j, c)| c * gam * s.zair[j as usize]).sum::<f64>()) / all;
        for (&m, cap) in nodes[1..].iter().zip(&caps[1..]) {
            let (j, share) = (m as usize, s.vol[m as usize] / vol);
            let mut kg = 0.0;
            for (q, &k) in s.state.gas.iter().enumerate() {
                let d = gas[q] * share - x[q * na + j];
                x[q * na + j] += d;
                x[q * na + hub] -= d;
                moved.mol[q * pairs + p] += d;
                kg += d * s.sp[k].mm;
            }
            let d = cap * (warmth - gam * s.zair[j]) - e[j];
            e[j] += d;
            e[hub] -= d;
            moved.heat[p] += d;
            lift((hub, j), kg, (s, g), e);
            p += 1;
        }
    }
}

/// `kg` of mass moves from node `a` to node `b` (back where negative): the node it enters pays its lift from its heat,
/// from the mean ground of the node it leaves to its own (`potential`).
pub(super) fn lift((a, b): (usize, usize), kg: f64, (s, g): (&Scratch, f64), e: &mut [f64]) {
    let (from, to) = if kg > 0.0 { (a, b) } else { (b, a) };
    e[to] -= g * kg.abs() * (s.za[to] - s.za[from]);
}

/// The lines (`solve::line`) that the links between blocks (`border`, of `links`) make, by their place in `border` (as
/// `Moved` holds their ends `a`, `b`): those east and west, then those north and south, as every link of the air that
/// shares a border runs (`Square::mesh`).
pub(super) fn lines(air: &Level, (links, border): (&Links, &[usize]), (a, b): (&[u32], &[u32])) -> [Lines; 2] {
    let east =
        |p: &usize| [0, 4].iter().any(|&d| air.way(a[*p] as usize, d).is_some_and(|e| air.adj_link()[e] as usize == links.id[border[*p]]));
    let (zonal, meridional): (Vec<usize>, Vec<usize>) = (0..border.len()).partition(east);
    [zonal, meridional].map(|chosen| line::lines(a, b, &chosen, air.n()))
}

#[cfg(test)]
mod tests {
    use super::super::cell::Cell;
    use super::super::stretch::Stretch;
    use super::{aloft, carried, push, End};
    use crate::solve::line;
    use crate::Config;

    /// Two columns with the same air at the ground but different heat aloft (one cooling faster with height, so a lower
    /// mean heat per mol) hold the same near-ground energy per mol, and their eddies carry no heat; a contrast of the
    /// air at the ground carries cp per K of it per mol exchanged.
    #[test]
    fn the_eddies_carry_the_near_ground_airs_energy() {
        let (cp, mg, (zair, za), ground) = (29.1, 0.285, (4000.0, 200.0), 288.0);
        // A mol's heat at the column's mean, cp T there, and its near-ground energy.
        let near = |gam: f64, ground: f64| {
            let mean = cp * (ground - gam * (zair - za));
            mean + aloft(cp, mg, gam, (zair, za))
        };
        assert!((near(0.0045, ground) - near(0.0080, ground)).abs() < 1e-9, "heat aloft moved heat");
        assert!((near(0.0065, ground + 2.0) - near(0.0065, ground) - 2.0 * cp).abs() < 1e-9);
        assert!((near(0.0065, ground) - cp * ground - mg * za).abs() < 1e-9);
    }

    /// The overturning's halves carry the static energy the upper holds over the lower from the warmer column to the colder
    /// as far as they run down the gradient, and none as far as they run along the isotherms: at 45° (past the cell),
    /// two columns whose warmth falls across their link move air along it, and no heat by their halves; inside the
    /// cell, where it rises along the link, its warmer end draws heat from it.
    #[test]
    fn the_overturning_along_the_isotherms_carries_no_heat_by_its_halves() {
        let cfg = Config::default();
        let end = |lat: f64, grad: [f64; 2]| End { rho: 40.0, aloft: 0.0, za: 0.0, lat, grad, rise: 1.5, sound: 1e-6, c: 1e-3 };
        let (st, link) = (Stretch(1.0), (1e5, 1e5, [1e5, 0.0]));
        let [_, over, contrast, _, _] = push(&cfg, st, (&end(45.0, [0.0, 1e-5]), &end(45.0, [0.0, 1e-5])), link, &Cell::year(&cfg));
        assert!(over != 0.0 && contrast == 0.0, "along the isotherms: {over} mol/s, {contrast} W by the halves");
        let [_, over, contrast, _, _] = push(&cfg, st, (&end(10.0, [1e-5, 0.0]), &end(10.0, [1e-5, 0.0])), link, &Cell::year(&cfg));
        assert!(over > 0.0 && contrast > 0.0, "down the gradient: {over} mol/s, {contrast} W from the warmer end");
    }

    /// The wind carries the lower half across a link as the speed across its face times the air's mol per m³ over the
    /// lower half's depth: none in still air or across a wind along the face, linear in the wind, its sign that of the wind
    /// along the link; and a step of vapour on a line of nodes goes downwind, its total kept and none negative, though the
    /// wind would replace a node's lower air several times in the step.
    #[test]
    fn the_wind_carries_the_lower_air_downwind() {
        let cfg = Config::default();
        let end = End { rho: 40.0, aloft: 0.0, za: 0.0, lat: 45.0, grad: [0.0; 2], rise: 1.5, sound: 1e-6, c: 1e-3 };
        let (st, face, ab) = (Stretch(1.0), 8e3, [8e3, 0.0]);
        let flow = |wind: [f64; 2]| carried(&cfg, st, (&end, &end), (face, ab), (wind, wind));
        assert_eq!(flow([0.0; 2]), [0.0; 2]);
        assert_eq!(flow([0.0, 5.0])[0], 0.0);
        let (east, west, double) = (flow([2.0, 0.0]), flow([-2.0, 0.0]), flow([4.0, 0.0]));
        assert!(east[0] > 0.0 && (east[0] + west[0]).abs() < 1e-9 && (double[0] - 2.0 * east[0]).abs() < 1e-9 * east[0]);
        // Three nodes of 1e6 mol, all the vapour in the first: each link sends its sender's lower air and takes none back.
        let (nt, dt) = (1e6, 0.3 * 1e6 / east[0]);
        let (ca, cb) = (vec![east[0] / nt; 2], vec![0.0; 2]);
        let (a, b) = ([0u32, 1], [1u32, 2]);
        let lines = line::lines(&a, &b, &[0, 1], 3);
        let step = line::factor(&lines, &a, (&ca, &cb), dt);
        let (x, mut y) = ([1.0, 0.0, 0.0], [0.0; 3]);
        line::solve(&lines, &step, &a, None, &x, &mut y);
        assert!(y[0] < x[0] && y[1] > y[2] && y[2] > 0.0 && y.iter().all(|v| *v >= 0.0), "{y:?}");
        assert!((y.iter().sum::<f64>() - 1.0).abs() < 1e-12, "{y:?}");
    }
}
