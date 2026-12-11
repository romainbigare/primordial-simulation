//! One pass a month of the runoff: the liquid that may run off, the sheets of a flood, and the load the liquid carries.

use super::*;

/// One pass a month of `dt` seconds (the module's doc), of the liquids `liq` (what boils below the coldest node, `tmin`,
/// is a dissolved gas); `slope` and `runs` as the drain to the channels inside each cell found them (`drain::springs`),
/// and what left each land cell for the cells that are not land under the surface in the step (`drain::OffLand`), to which
/// it adds what leaves them in the pass. Over no time (a settle, `liquid::settle`: `dt` none, no `off`) what runs through
/// the samples is not followed: it carries no load and moves no yearly mean.
pub(in crate::flow) fn surface(
    w: &mut World,
    s: &mut Scratch,
    (liq, tmin): (&[usize], f64),
    (slope, runs, off, losers): (&[f64], &[f64], Option<OffLand>, Vec<Loser>),
    dt: f64,
) {
    let (q, vol, pores) = movable_now(w, s, liq, tmin);
    let b = std::mem::take(&mut s.bodies);
    let mut x = Crossings { a: Vec::new(), b: Vec::new(), rows: Vec::new(), width: liq.len() + 1, class: [Class::Ground; 2] };
    let mut edge =
        Crossings { a: Vec::new(), b: Vec::new(), rows: Vec::new(), width: liq.len() + 1, class: [Class::Boundary, Class::Ground] };
    // (The room for what runs through each sample is kept from month to month, `spare::Spare`; a settle uses none.)
    let mut into = std::mem::take(&mut s.spare.samples);
    into.clear();
    if dt > 0.0 {
        into.resize(b.cell_of.len(), [0.0; 2]);
    }
    let mut h = Held { q, vol, width: liq.len() + 1, part: s.state.held.iter().map(|v| vec![0.0; v.m3.len()]).collect(), into };
    let mm: Vec<f64> = liq.iter().map(|&k| s.sp[k].mm).collect();
    let mut seeps = Seeps::of(losers, &b, &w.terrain_samples(), (h.width, std::mem::take(&mut s.spare.near)));
    send(w, s, &b, (&mut h, &mut x, &mut seeps), (liq, slope, runs, &mm), (&pores, dt));
    let deep = lose((w, s, &b), &mut seeps, (&mut h, &mut x), (liq, &mm, dt));
    let (levels, came) = stand(s, &b, &mut h, (&mut x, &mut edge), (liq, &mm, w.edges_open()));
    s.basin.level = levels;
    s.state.held =
        std::mem::take(&mut h.part).into_iter().zip(&s.state.held).map(|(m3, was)| Holding { ponds: was.ponds.clone(), m3 }).collect();
    if dt > 0.0 {
        discharge(w, &b, &seeps, &mut h.into);
    }
    let flux = h.into;
    // The cells a sheet stood over as the pass began: their channels carry its mud (`SHEET_LOAD_G`).
    let sheeted: Vec<usize> = (0..s.state.sheet.len()).filter(|&i| s.state.sheet[i] > 0.0).collect();
    age_sheets(w, s, dt);
    book_all(w, s, liq, &[&x, &edge, &deep]);
    if !edge.a.is_empty() {
        let heat: f64 = edge.rows.chunks_exact(edge.width).map(|r| r[edge.width - 1]).sum();
        (w.counts.edge_liquid[0], w.counts.edge_liquid[1]) = (w.counts.edge_liquid[0] + came, w.counts.edge_liquid[1] + heat);
    }
    // What the liquid carries is booked apart from the liquid, so the heat of each lands with its own matter in a cell
    // of parts (`parts::to_liquid`): the loose ground's solids (`Scratch::solids`). Over no time (a settle, `settle`)
    // the liquid carries none, and the yearly means of what runs do not move.
    if let Some(off) = off.filter(|_| dt > 0.0) {
        follow_load(w, s, &b, (&x, &edge), (&flux, liq, tmin), (off, &sheeted), dt);
    }
    (s.bodies, s.spare.samples, s.spare.near) = (b, flux, seeps.into_room());
}

/// What each cell holds that may move as the pass goes (`basin::movable`: rows of the liquids then the heat; and the
/// volume, m³), and what the pores under each cell's liquid take, m³ (of a cell of parts, its liquid's liquid alone,
/// over the pores under it, `parts::liquid_movable`).
fn movable_now(w: &World, s: &Scratch, liq: &[usize], tmin: f64) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let n = w.mesh.cells().n();
    let all: Vec<u32> = (0..n as u32).collect();
    let (mut q, mut vol) =
        movable(w, s, liq, &all, tmin, (|k, i| crate::flow::land::wet(s, k, i), |i, mol| liquid_heat(w, s, liq, i, mol)));
    let mut pores: Vec<f64> = (0..n).map(|i| s.pd[i] * w.mesh.cells().area()[i]).collect();
    for i in 0..n {
        if let Some([v, p]) = liquid_movable(s, (liq, tmin), i, &mut q[i * (liq.len() + 1)..(i + 1) * (liq.len() + 1)]) {
            (vol[i], pores[i]) = (v, p);
        }
    }
    (q, vol, pores)
}

/// The sheets of a flood and what they left, a pass of `dt` seconds on: what of a sheet stays standing is what its cell
/// kept, and its next pass keeps the same share of that; a sheet thinner than `SHEET_LEAST_M` on its cell's mean is gone.
/// Where the surges stood, their liquid falls as the sheet drains, the same share; their mark stays; the dead they laid
/// stay, and rot as the dead walls standing fall (`Physics::snag_life`). Over a month the silt a flood carried out into
/// the open liquid has settled (a settle takes no time), and a course's stream that fell under a channel's swell is over.
fn age_sheets(w: &mut World, s: &mut Scratch, dt: f64) {
    let kept = sheet_kept(w, dt);
    s.state
        .sheet
        .iter_mut()
        .zip(w.mesh.cells().area())
        .for_each(|(m3, a)| *m3 = if *m3 * kept < SHEET_LEAST_M * a { 0.0 } else { *m3 * kept });
    let rots = (-dt / w.cfg.phys.snag_life).exp() as f32;
    w.aftermath.flood.iter_mut().for_each(|f| f.1 = [f.1[0] * kept as f32, f.1[1], f.1[2] * rots]);
    if s.state.sheet.iter().all(|&m3| m3 <= 0.0) {
        s.state.sheet = Vec::new();
        w.aftermath.flood.iter_mut().for_each(|f| f.1[0] = 0.0);
    }
    w.aftermath.flood.retain(|f| f.1[0] > 0.0 || f.1[2] >= WRACK_LEAST_KG);
    if dt > 0.0 {
        w.aftermath.silt = Vec::new();
    }
    let streams: Vec<(u32, f32)> = std::mem::take(&mut w.aftermath.streams);
    w.aftermath.streams = streams.into_iter().filter(|&(_, q)| crate::flow::streams_now(w, q) >= crate::flow::FLOOD_LEAST_M3S).collect();
}

/// What the liquid that ran through the samples carries (`carry_load`), the mud of the sheets over `sheeted` cells, and
/// the yearly means of what ran: what moved and left the land cells goes into `off` (`drain::OffLand`).
fn follow_load(
    w: &mut World,
    s: &mut Scratch,
    b: &Bodies,
    (x, edge): (&Crossings, &Crossings),
    (flux, liq, tmin): (&[[f64; 2]], &[usize], f64),
    (mut off, sheeted): (OffLand, &[usize]),
    dt: f64,
) {
    carry_load(w, s, b, (flux, liq, tmin), dt);
    let month = &mut w.counts.load_month;
    for &i in sheeted {
        if let Some(load) = month.get_mut(i) {
            load[0] = load[0].max(SHEET_LOAD_G);
        }
    }
    for (l, row) in x.rows.chunks_exact(x.width).enumerate() {
        off.moved((x.a[l] as usize, x.b[l] as usize), row[..x.width - 1].iter().sum());
    }
    // (What leaves over the planet's level goes from the open low ground's hub, `stand`.)
    for (l, row) in edge.rows.chunks_exact(edge.width).enumerate() {
        off.left(edge.b[l] as usize, -row[..edge.width - 1].iter().sum::<f64>());
    }
    follow_flux(w, b, (flux, &off.mol), dt);
}

/// The load the liquid that ran through each sample (`flux`) carries in a month of `dt` s (`load::carry`), of the solids
/// of the loose ground at the liquids `liq`'s lowest temperature `tmin`: booked through the store, mixed into the
/// texture where it settles, laid on the relief or taken from it, and the bed it wore broken.
pub(super) fn carry_load(w: &mut World, s: &mut Scratch, b: &Bodies, (flux, liq, tmin): (&[[f64; 2]], &[usize], f64), dt: f64) {
    let sol = s.solids(tmin, liq);
    let mut load = Crossings { a: Vec::new(), b: Vec::new(), rows: Vec::new(), width: sol.len() + 1, class: [Class::Ground; 2] };
    let carried = load::carry(w, s, b, (flux, &sol), &mut load, dt);
    book_all(w, s, &sol, &[&load]);
    (w.counts.load_month, w.counts.plumes) = (carried.loads, carried.plumes);
    w.counts.load.iter_mut().zip(carried.volumes.counts()).for_each(|(a, v)| *a += v);
    load::mix(w, s, &carried.settled, &sol);
    let n = w.terrain_samples().h.len();
    for &(k, m) in &carried.relief {
        if m > 0.0 {
            w.relief.lay(k as usize, m, n)
        } else {
            w.relief.take(k as usize, -m);
        }
    }
    apply(w, s, &[], &carried.broke);
}

/// What the liquid of a flood's sheet carries into the channels, g/m³: thick with the mud it stood on (a muddy flood
/// carries some tens to hundreds of g/m³; Kirk 1994, from memory).
pub const SHEET_LOAD_G: f32 = 250.0;

/// A cell's sheet thinner than this on its mean, m, is gone.
pub(super) const SHEET_LEAST_M: f64 = 0.01;

/// A surge's debris on a sample lighter than this, kg/m², once its sheet ran off, is gone from the flood's record
/// (`Aftermath::flood`): a few twigs a m².
pub(super) const WRACK_LEAST_KG: f32 = 0.05;

/// The share of a sheet that stays standing over a pass of `dt` seconds (`Config::edit_sheet_days`): all over no time.
pub(super) fn sheet_kept(w: &World, dt: f64) -> f64 {
    (-dt / (w.cfg.edit_sheet_days * crate::units::DAY)).exp()
}
