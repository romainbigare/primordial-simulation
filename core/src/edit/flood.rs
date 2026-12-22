//! The flood (handover.md 11.3): what liquid that ran over the land does, however it came there: over the land from
//! the open liquid (`World::begin_surge`), or fallen from the air (`World::begin_rain`). Its course (`course`) records of
//! each sample how deep and fast it ran, how long it stood over the plants' roots and how deep it stands at its end; the
//! land samples it flooded (`Flooded`) take one path (`World::flood`): it scours and lays the ground (`World::scour`),
//! drowns the plants under it by the time it stood over their roots (`Flooded::drown_share`, `World::drown`: the dead
//! trees stand) and the takers it caught (`World::drown_takers`), carries the dead that lie to its edge (`World::wrack`), fills the closed hollows it ends in
//! (`World::pour_pond`), and what stands on the land stays as a sheet over the ground (`flow::lay_sheet`) until the
//! month's passes run it down the ways, swelling the channels it runs into (`flow::flood_channels`).

use super::course::{rose_from, Course};
use super::logs::Felled;
use crate::cover::Footprint;
use crate::space::network::NONE;
use crate::space::samples::Samples;
use crate::World;
use std::collections::BTreeMap;

/// A share of a cell's ground under this is not made a patch of drowned plants: it would only crowd the cell's patches.
const DROWN_LEAST: f64 = 0.01;
/// A land sample a flood stood on no deeper than this, m, was wetted by its thin running sheet, not flooded: the depth
/// of a sheet flow off a slope in a heavy storm (Emmett 1978: some cm), under the head that drowns, scours or lays.
pub const FLOODED_LEAST_M: f64 = 0.1;
/// Halvings of the gap the level of a hollow filling is found by (`fill_level`): far finer than a mm.
const FILL_HALVINGS: usize = 48;

/// A land sample a flood ran over (deeper than `FLOODED_LEAST_M`): its place among the samples, its cell, its centre in
/// squares, the highest level the flood's surface stood at over it, m, the deepest it stood over the ground (its head,
/// m), how long it stood deeper than the plants' roots, s, how deep it stands at the course's end, m, its rank, 0 where
/// the flood ran fastest, 1 where it stood still (`World::scour`), and over its banks the most of its depth squared
/// times its speed squared, m⁴/s², the way it ran then (a unit vector east and south) and the most of its speed
/// squared, m²/s² (`World::break_under`).
pub(super) struct Flooded {
    pub k: usize,
    pub cell: usize,
    pub place: [f64; 2],
    pub level: f64,
    pub head: f64,
    pub deep_s: f64,
    pub end: f64,
    pub rank: f64,
    pub push: f64,
    pub rush: f64,
    pub dug: f64,
}

impl Flooded {
    /// The share of the plants over the sample that die. Their roots, `Config::edit_drown_m` deep, stood under the
    /// liquid for the time t₁ its course ran deeper than that; then the sheet it left, h deep at its end, stands over
    /// their base, falling as it drains as exp(−t / τ) (τ `Config::edit_sheet_days`), for t₂ = τ ln(1 + h / z) more.
    /// Flooded roots die at the rate 1 / D (D `Config::edit_drown_days`: Kozlowski 1997, a week or two of flooded roots
    /// kills most trees, a saline flood sooner), so the share 1 − exp(−(t₁ + t₂) / D) dies:
    /// 1 − exp(−t₁ / D) (1 + h / z)^(−τ / D).
    fn drown_share(&self, cfg: &crate::Config) -> f64 {
        let days = cfg.edit_drown_days * crate::units::DAY;
        1.0 - (-self.deep_s / days).exp() * (1.0 + self.end / cfg.edit_drown_m).powf(-cfg.edit_sheet_days / cfg.edit_drown_days)
    }
}

/// What a course leaves when it ends (`World::flood`): the key liquid (`liquid`); its land samples flooded deeper than
/// `FLOODED_LEAST_M` (`flooded`); the volume each sample of its set gained over the course (lost where under none), m³;
/// the depth of the liquid over each sample of its set at its end, m; the liquid an edit puts straight into each cell's
/// ground, m³ (a deluge's: what soaked in, what fell on the open liquid); and each sample of the open liquid the flood
/// ran into with what it laid there, m³ (none in a body a surge rose from: what ran back into it is its own liquid); the
/// bodies its surges rose from; what it did to the takers of each cell it ran over (`World::caught`); whether it was a
/// surge (`Course::landing`: its surface is the open liquid's level run up the land, not a sheet running down it); and
/// what its scour laid on each land sample, m (`World::scour_flood`); and the logs its course made, where they came to
/// rest (`World::lay_logs`).
pub(super) struct Left {
    pub liquid: usize,
    pub flooded: Vec<Flooded>,
    pub stands: Vec<(usize, f64)>,
    pub ends: Vec<(usize, f64)>,
    pub put: Vec<(usize, f64)>,
    pub offshore: Vec<(usize, f64)>,
    pub bodies: Vec<u32>,
    pub caught: BTreeMap<usize, super::caught::Ladder>,
    pub surge: bool,
    pub laid: Vec<(usize, f64)>,
    pub logs: Vec<Felled>,
}

impl World {
    /// What the course `c` that ended leaves (`Left`): its land samples flooded deeper than `FLOODED_LEAST_M`
    /// (`Flooded`, its rank by how fast it ran there against the fastest), and what it did to the takers
    /// (`World::caught`); the streams it left running are kept (`World::keep_streams`). None where it lays nothing: a
    /// surge that flooded no land, or a world with no key liquid.
    pub(super) fn take_course(&mut self, c: &Course) -> Option<Left> {
        let liquid = crate::cover::Parts::of(&self.chem).map(|p| p.liquid)?;
        let s = c.ground();
        let kept: Vec<_> = c.samples().filter(|p| c.keeps(p.k, p.peak)).collect();
        let fastest = kept.iter().map(|p| p.fast).fold(0.0f64, f64::max);
        let flooded: Vec<Flooded> = kept
            .iter()
            .map(|p| {
                let place = self.sample_place(p.k, s.across);
                let rank = if fastest > 0.0 { 1.0 - p.fast / fastest } else { 1.0 };
                Flooded {
                    k: p.k,
                    cell: self.cell_under(place),
                    place,
                    level: p.z + p.peak,
                    head: p.peak,
                    deep_s: p.deep_s,
                    end: p.end,
                    rank,
                    push: p.push,
                    rush: p.rush,
                    dug: 0.0,
                }
            })
            .collect();
        let surge = c.landing.is_some();
        if surge && !flooded.iter().any(|f| crate::contract::land(self, f.cell) > 0.0) {
            return None;
        }
        self.keep_streams(
            &c.samples().filter(|p| p.through >= crate::flow::FLOOD_LEAST_M3S).map(|p| (p.k as u32, p.through)).collect::<Vec<_>>(),
        );
        let stands = c.samples().map(|p| (p.k, (p.end - p.start) * p.area)).filter(|v| v.1 != 0.0).collect();
        // (What ran back into a body a surge rose from is its own liquid: none of it is laid. Of two surges from two
        // bodies, what one's liquid ran into the other's body is laid in neither: the liquid is the open liquid's.)
        let reached = c.offshore();
        let mut silt: BTreeMap<u32, f32> = std::mem::take(&mut self.aftermath.silt).into_iter().collect();
        reached.iter().filter(|c| c.1 > 0.0).for_each(|&(k, _)| _ = silt.insert(k as u32, 1.0));
        self.aftermath.silt = silt.into_iter().collect();
        let offshore = reached.into_iter().map(|(k, m3)| (k, if rose_from(s, &c.bodies, s.pond[k]) { 0.0 } else { m3 })).collect();
        let ends = c.samples().map(|p| (p.k, p.end)).collect();
        let caught = self.caught(c);
        let (put, bodies) = (c.put.clone(), c.bodies.clone());
        Some(Left { liquid, flooded, stands, ends, put, offshore, bodies, caught, surge, laid: Vec::new(), logs: Vec::new() })
    }

    /// The streams `ended` a course left running as it ended (each a sample and its stream then, m³/s, `Field::through`: its last
    /// frame's flow, `Frame::channel`) kept for the page (`Aftermath::streams`), at the time now; where an earlier
    /// course's stream still runs (`flow::streams_now`), the larger. So the channels a shell draws right after the
    /// laying are those the course drew last, and they fall back from there.
    fn keep_streams(&mut self, ended: &[(u32, f64)]) {
        let mut all: BTreeMap<u32, f64> = self.aftermath.streams.iter().map(|&(k, q)| (k, crate::flow::streams_now(self, q))).collect();
        ended.iter().for_each(|&(k, q)| {
            let at = all.entry(k).or_default();
            *at = at.max(q);
        });
        self.aftermath.streams = all.into_iter().map(|(k, q)| (k, q as f32)).collect();
        self.aftermath.streams_at = self.time;
    }

    /// The ground under the land samples a flood left (`left`) scoured and laid (`World::scour`; the backwash carries
    /// what the land does not take to the floor of the open liquid it ran into), what it laid kept in `left.laid`.
    /// Whether it moved ground: then the samples are built again over it before the flood goes on (`World::flood`).
    pub(super) fn scour_flood(&mut self, left: &mut Left) -> bool {
        if left.flooded.is_empty() {
            return false;
        }
        let shore: Vec<usize> = left.offshore.iter().map(|o| o.0).collect();
        let (laid, dug) = self.scour(&left.flooded.iter().collect::<Vec<_>>(), &shore);
        left.laid = laid;
        left.flooded.iter_mut().for_each(|f| f.dug = dug.get(&f.k).copied().unwrap_or(0.0));
        true
    }

    /// The one flood path (handover.md 11.3) of the land samples a flood left (`left`), its ground scoured and laid
    /// (`scour_flood`) and the samples built again over it. It breaks the stems its force passes and lays their logs
    /// (`break_under`, `lay_logs`), drowns the share `Flooded::drown_share` of the plants of
    /// the land it covers that is land still (`World::drown`; of a cell's land, `contract::land`), the dead trees left
    /// standing, and the takers it caught that could not swim (`World::drown_takers`, by `Left::caught`); the dead that
    /// lie, plants and takers, are carried to its edge (`World::wrack`), and the takers counted with where they came
    /// ashore (`Dead::count`, `Wrack::ends`). What each closed hollow gained is
    /// poured into its body (`fill_hollows`); what each other sample gained stands on its cell as a sheet (what it lost
    /// is taken from the sheet an earlier flood left there, no more than that holds), taken from the outside node at its
    /// ground temperature, liquid (`put_liquid`), with what an edit puts straight into each cell and what ran into the
    /// open liquid besides the body it rose from; and the sheet stands (`flow::lay_sheet`): the pores fill first, the
    /// rest stays over the ground until the month's pass runs it off down the ways to the streams and the low ground.
    /// `World::settle` answers each cell it stands over (`Settled::flooded`). For the page each cell keeps the ground
    /// laid on it and the mud of its sheet (`Counters::load_month`), and each land sample flooded the depth and the
    /// dead plants laid (`Aftermath::flood`).
    pub(super) fn flood(&mut self, left: Left) {
        let (liquid, flooded, laid) = (left.liquid, &left.flooded, &left.laid);
        let n = self.mesh.cells().n();
        let area = self.mesh.cells().area().to_vec();
        crate::month_start(self);
        let (s, ponds) = (self.terrain_samples(), self.pond_levels());
        // (The plants of the land it scoured under the open liquid are not drowned there: that land is not land now.)
        let standing: Vec<&Flooded> = flooded.iter().filter(|f| crate::flow::dry_at(&s, &ponds, f.k)).collect();
        let mut mud = vec![0.0f32; n];
        for &(k, m) in laid {
            let i = self.cell_under(self.sample_place(k, s.across));
            mud[i] += (m * s.area(k) / area[i]) as f32;
        }
        drop(s);
        let (mut dead, felled) = self.break_under(&standing, liquid, left.surge);
        dead.extend(self.lay_logs(&felled, &left.logs));
        dead.extend(self.drown_under(&standing, left.surge));
        // (The flood's own number for the draws of its takers: its first sample and the level its surface stands at there.)
        let edit = flooded.first().map_or(0, |f| f.level.to_bits() ^ (f.k as u64).rotate_left(32));
        let drowned = self.drown_takers(&left.caught, edit, &mut dead);
        let wrack = self.wrack(flooded, &dead);
        drowned.into_iter().for_each(|d| d.count(&mut self.counts, wrack.ends.get(&d.cell).copied()));
        let (mut sheet, poured) = self.fill_hollows(liquid, &left.stands, &left.bodies);
        let sub = &self.chem.subs[liquid];
        let per_m3 = sub.density[1] / sub.molar_mass;
        // (What a sample lost drains the sheet an earlier flood left on its cell, no more than that still holds.)
        for (&i, m3) in sheet.iter_mut().filter(|c| *c.1 < 0.0) {
            *m3 = -(-*m3).min(crate::flow::sheet_m3(self, i));
        }
        let s = self.terrain_samples();
        let mut put: BTreeMap<usize, f64> = sheet.iter().map(|(&i, &m3)| (i, m3)).collect();
        left.put.iter().for_each(|&(i, m3)| *put.entry(i).or_default() += m3);
        left.offshore.iter().for_each(|&(k, m3)| *put.entry(self.cell_under(self.sample_place(k, s.across))).or_default() += m3);
        drop(s);
        for (&i, &m3) in put.iter().filter(|p| *p.1 != 0.0) {
            self.put_liquid(i, liquid, m3 * per_m3);
        }
        let sheet: Vec<(usize, f64)> = sheet.into_iter().filter(|c| c.1 != 0.0).collect();
        crate::flow::lay_sheet(self, &sheet);
        crate::month_start(self);
        let standing: Vec<(usize, f64)> = left.ends.iter().map(|&(k, end)| (k, poured.get(&k).copied().unwrap_or(end))).collect();
        self.count_flood(flooded, &standing, (&mud, &wrack.laid));
    }

    /// The volume each sample gained `stands` (m³) laid: what the samples of a closed hollow (a pond with a pass,
    /// `Samples::ponds`: a crater, a dug basin, a valley behind a ridge) gained poured into its body (`pour_pond`), to
    /// the level that holds it (`fill_level`) up to its pass: a hollow keeps what stands in it, and what it holds stays
    /// until it soaks in or is taken up. The bodies its surges rose from (`from`, a sample in each) are
    /// no hollows of it. Returns of each cell what
    /// stands on it as a sheet, m³: what its other samples gained, and what a hollow could not hold over its pass, by
    /// the area of its samples that gained; and of each sample of a hollow that gained, the depth of that sheet over it,
    /// m (what stands of the hollow's liquid is its body's).
    fn fill_hollows(&mut self, liquid: usize, stands: &[(usize, f64)], from: &[u32]) -> (BTreeMap<usize, f64>, BTreeMap<usize, f64>) {
        let (s, levels) = (self.terrain_samples(), self.pond_levels());
        let closed = |k: usize| s.pond[k] != NONE && !rose_from(&s, from, s.pond[k]) && s.ponds[s.pond[k] as usize].pass != NONE;
        let cell = |k: usize| self.cell_under(self.sample_place(k, s.across));
        let mut sheet: BTreeMap<usize, f64> = BTreeMap::new();
        let mut gains: BTreeMap<u32, (f64, Vec<usize>)> = BTreeMap::new();
        for &(k, m3) in stands {
            if closed(k) && m3 > 0.0 {
                let g = gains.entry(s.pond[k]).or_default();
                (g.0, g.1) = (g.0 + m3, [g.1.as_slice(), &[k]].concat());
            } else {
                *sheet.entry(cell(k)).or_default() += m3;
            }
        }
        let (mut pours, mut poured) = (Vec::new(), BTreeMap::new());
        for (p, (m3, gained)) in gains {
            let members: Vec<usize> = (0..s.h.len()).filter(|&k| s.pond[k] == p).collect();
            let from = levels.get(p as usize).copied().filter(|l| l.is_finite()).unwrap_or(f64::NEG_INFINITY);
            let level = fill_level(&s, &levels, &members, m3, s.ponds[p as usize].level);
            let held: f64 = members.iter().map(|&k| (level - s.h[k].max(from)).max(0.0) * s.area(k)).sum();
            let over = m3 - held;
            let wide: f64 = gained.iter().map(|&k| s.area(k)).sum();
            gained.iter().for_each(|&k| *sheet.entry(cell(k)).or_default() += over * s.area(k) / wide);
            poured.extend(gained.iter().map(|&k| (k, (over / wide).max(0.0))));
            pours.push((p, from, level));
        }
        drop(s);
        for (pond, from, level) in pours {
            self.pour_pond(pond, liquid, (from, level), false);
        }
        (sheet, poured)
    }

    /// The flood's numbers kept for the page: of each cell the ground laid on it, m (`Counters::load_month`, its second);
    /// of each sample
    /// of the course's set the depth its liquid stands on it as the course ended (`standing`, m: over a hollow what it
    /// could not hold), of each sample it flooded (`flooded`) the deepest it stood there, m, and the dead plants it laid there,
    /// kg/m² (`wrack`; `Aftermath::flood`: the latest course's end where it ended, the deepest and the sum of all floods
    /// since its sheet last ran off), kept of the samples that are land still, out of the liquid that stands
    /// (`flow::dry_at`: a shore scoured under the planet's level is the open liquid's).
    fn count_flood(&mut self, flooded: &[Flooded], standing: &[(usize, f64)], (mud, wrack): (&[f32], &BTreeMap<usize, f64>)) {
        let n = self.mesh.cells().n();
        let (s, ponds) = (self.terrain_samples(), self.pond_levels());
        let (c, after) = (&mut self.counts, &mut self.aftermath);
        c.load_month.resize(n, [0.0; 2]);
        for i in (0..n).filter(|&i| mud[i] > 0.0) {
            c.load_month[i][1] += mud[i];
        }
        let mut kept: BTreeMap<u32, [f32; 4]> = std::mem::take(&mut after.flood).into_iter().collect();
        for &(k, end) in standing {
            match kept.get_mut(&(k as u32)) {
                Some(at) => at[0] = end as f32,
                None if end > 0.0 => _ = kept.insert(k as u32, [end as f32, 0.0, 0.0, 0.0]),
                None => {}
            }
        }
        for f in flooded {
            let at = kept.entry(f.k as u32).or_default();
            at[1] = at[1].max(f.head as f32);
            at[2] += wrack.get(&f.k).copied().unwrap_or(0.0) as f32;
            at[3] = 1.0;
        }
        after.flood = kept.into_iter().filter(|&(k, _)| crate::flow::dry_at(&s, &ponds, k as usize)).collect();
    }

    /// The plants under the flood's heads `flooded` drowned (`World::drown`): of each cell the share s of its land its
    /// heads drown (`Flooded::drown_share`), on the ground under the level the flood stood to over the samples they
    /// drown about their middle, each by the land it drowns (`inside::flood_foot`: the dead lie where the flood stood). The ground an earlier flood left
    /// bare (its patches of `Footprint::Flood` that hold no living plant, the share d of the land; not the ground whose
    /// stems it broke, where the plants that bore its force live on) lies under this one first and is drowned already: of the
    /// rest the share (s − d) / (1 − d) dies, so the drowned ground is the share s, not more. Returns what of them lies
    /// dead on each cell's ground, mol of each substance (`World::drown`).
    fn drown_under(&mut self, flooded: &[&Flooded], surge: bool) -> Vec<(usize, Vec<(usize, f64)>)> {
        let s = self.terrain_samples();
        // (Of each cell, of each sample its heads drown, the land drowned, m² (its area by the share its head drowns),
        // its centre, squares, and the level the flood stood to over it, m.)
        let mut drowned: BTreeMap<usize, Vec<(f64, [f64; 2], f64)>> = BTreeMap::new();
        for f in flooded {
            drowned.entry(f.cell).or_default().push((s.area(f.k) * f.drown_share(&self.cfg), f.place, f.level));
        }
        drop(s);
        let mut dead = Vec::new();
        for (i, killed) in drowned {
            let Some(foot) = crate::inside::flood_foot(self, i, &killed, !surge) else { continue };
            let (land, m2) = (crate::contract::land(self, i), killed.iter().map(|k| k.0).sum::<f64>());
            let c = self.life.cover(i);
            let bare = |k: usize| matches!(c.patches[k].foot, Some(Footprint::Flood { .. })) && c.held_in(k).next().is_none();
            let before: f64 = (0..c.patch_count()).filter(|&k| bare(k)).map(|k| c.patches[k].share).sum();
            let reach = if land > 0.0 { (m2 / land).min(1.0) } else { 0.0 };
            let share = if before < 1.0 { (reach - before).max(0.0) / (1.0 - before) } else { 0.0 };
            if share >= DROWN_LEAST {
                if let Some(lying) = self.drown(i, share, Some(foot)) {
                    dead.push((i, lying));
                }
            }
        }
        dead
    }
}

/// The level at which the closed hollow of the samples `ks` of `s` holds `m3` more than it does now (`levels`) over
/// their surfaces (`flow::surface_at`), m, no higher than its pass `pass`: found by halving the gap between its lowest
/// surface and the pass (`FILL_HALVINGS`).
fn fill_level(s: &Samples, levels: &[f64], ks: &[usize], m3: f64, pass: f64) -> f64 {
    let holds = |l: f64| ks.iter().map(|&k| (l - crate::flow::surface_at(s, levels, k)).max(0.0) * s.area(k)).sum::<f64>();
    let mut lo = ks.iter().map(|&k| crate::flow::surface_at(s, levels, k)).fold(pass, f64::min);
    let mut hi = pass;
    for _ in 0..FILL_HALVINGS {
        let mid = 0.5 * (lo + hi);
        if holds(mid) < m3 {
            lo = mid
        } else {
            hi = mid
        }
    }
    lo
}
