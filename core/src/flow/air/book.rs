//! What an air step moves, booked at once (laws.md 0, "The books"): the bodies' gas coming up (`up_from_bodies`), then
//! each cell's exchange with its air node at the step's mean air, the rain, the sunlight and the heat to space, the wind
//! and the evening of blocks, the lifts and falls, and the light of the cover (`book`).

use super::super::layers;
use super::super::parts::{after_air, LAND, TOP};
use super::super::potential::apply;
use super::super::{follow, year_weight, Scratch};
use super::cells::{Response, ABSORBED, AIR_SUN, GROUND_LIGHT, KEPT, LIGHT, LINK, SPACE, SUN, UP};
use super::daily::Mean;
use super::exchange::cloud;
use super::rain::Landed;
use super::soak::Soak;
use super::step::Active;
use super::{sums, touching};
use crate::store::{held_more, Batch, Boundary, Class, LinkFlux};
use crate::{World, AIR};

/// The gas the aside nodes hold comes up whole into their cells' air nodes, holding its latent heat as the air does;
/// the air pays its lift (laws.md 1.5, `potential`). The aside nodes hold only gases of the air.
pub(super) fn up_from_bodies(w: &mut World, s: &mut Scratch) {
    let n = w.mesh.cells().n();
    let held = w.store.amounts(Class::Aside);
    if let Some(observation) = &mut s.air_observation {
        observation.aside_up = vec![0.0; w.mesh.level(AIR).n()];
        if s.state.gas.contains(&observation.substance) {
            for (i, &j) in w.mesh.cells().parent().iter().enumerate() {
                observation.aside_up[j as usize] += held[observation.substance * n + i];
            }
        }
    }
    let ks: Vec<u16> =
        s.state.gas.iter().copied().filter(|&k| held[k * n..(k + 1) * n].iter().any(|&m| m != 0.0)).map(|k| k as u16).collect();
    if ks.is_empty() {
        return;
    }
    let (cells, parent): (Vec<u32>, Vec<u32>) = ((0..n as u32).collect(), w.mesh.cells().parent().to_vec());
    let mol: Vec<f64> = ks.iter().flat_map(|&k| held[k as usize * n..(k as usize + 1) * n].iter().copied()).collect();
    let up = LinkFlux { class: [Class::Aside, Class::Air], a: &cells, b: &parent, ks: &ks, mol: &mol, heat: &[] };
    apply(w, s, &[up], &[]);
}

/// Book what the step of `dt` seconds moves: over each cell's link to its air node what evaporates and its heat, at the
/// step's mean air with what its rain added to what its buckets (`soaks`) evaporate (`Response::booked`, the law the
/// air's days summed); over the links to each node it sees its rain
/// (`rain`, per active gas (cell, node, mol)), reaching it at the temperature of the air touching it (`touching`), the
/// air paying what warms it on the way down, frozen or liquid as the node's days rained it; the sunlight it absorbs and keeps
/// for its cover, the sunlight its air absorbs, the heat it and its air send to space; and the wind and the evening of blocks, with their lifts and
/// falls (`potential`). Then what each part of a cell of parts gained (`parts_moved`), the light on the cover, the clouds of
/// what rained (`exchange::cloud`, which the next step's sunlight and heat radiation pass), and the tape's rain and
/// evaporation.
pub(super) fn book(
    w: &mut World,
    s: &mut Scratch,
    (act, response, rain, soaks): (&[Active], &Response, &[Landed], &[Soak]),
    mean: &Mean,
    dt: f64,
    low_wind: &[[f64; 2]],
) {
    let (n, na, nx, area) = (w.mesh.cells().n(), w.mesh.level(AIR).n(), act.len(), w.mesh.cells().area().to_vec());
    // Each cell's outputs at the mean air it saw.
    let sr = &*s;
    let xs: Vec<&[f64]> = act.iter().map(|ac| &mean.x[ac.gi * na..(ac.gi + 1) * na]).collect();
    let (out, wet) = response.booked(sr, (&mean.t, &xs), (soaks, &mean.soaked));
    let at = |i: usize, o: usize| out[i * (UP + nx) + o];
    let (cells, parent): (Vec<u32>, Vec<u32>) = ((0..n as u32).collect(), w.mesh.cells().parent().to_vec());
    let (ks, gases): (Vec<u16>, Vec<u16>) = (act.iter().map(|a| a.k as u16).collect(), s.state.gas.iter().map(|&k| k as u16).collect());
    let mol = crate::par::map_n(nx * n, crate::par::UNCOUNTED, |x| at(x % n, UP + x / n));
    let (link, to_space) =
        (crate::par::map_n(n, crate::par::UNCOUNTED, |i| at(i, LINK)), crate::par::map_n(n, crate::par::UNCOUNTED, |i| at(i, SPACE)));
    // The rain, at the air touching each cell, with the fusion enthalpy each mol of its node's rain keeps.
    let mut rained = Batch::new([Class::Ground, Class::Air], &ks);
    let (mut fell, mut warmed) = (vec![0.0; nx * n], vec![0.0; n]);
    for (y, list) in rain.iter().enumerate() {
        for &(i, j, m) in list {
            let (at, sp) = (y * na + j as usize, s.sp[ks[y] as usize]);
            let per = sp.cp * touching(sr, &mean.t, i as usize) + mean.rain_fusion[at] / mean.rain[at];
            rained.add((i as usize, j as usize), ks[y], (-m, -m * per));
            fell[y * n + i as usize] += m;
            warmed[i as usize] += m * per;
        }
    }
    let (sun, space) = (Boundary::Sun as usize, Boundary::Space as usize);
    let (mut lit, mut kept, mut cooled) = (
        Batch::new([Class::Boundary, Class::Ground], &[]),
        Batch::new([Class::Boundary, Class::Aside], &[]),
        Batch::new([Class::Ground, Class::Boundary], &[]),
    );
    for (i, &out) in to_space.iter().enumerate() {
        lit.link((sun, i), response.fixed(i, SUN));
        cooled.link((i, space), out);
        if response.fixed(i, KEPT) > 0.0 {
            kept.link((sun, i), response.fixed(i, KEPT));
        }
    }
    let (mut sky, mut aired) = (Batch::new([Class::Air, Class::Boundary], &[]), Batch::new([Class::Boundary, Class::Air], &[]));
    for (j, &q) in mean.space.iter().enumerate() {
        sky.link((j, space), q);
    }
    // The sunlight each node's air absorbs over its cells (`Light::shares`).
    let mut air_sun = vec![0.0; na];
    (0..n).for_each(|i| air_sun[parent[i] as usize] += response.fixed(i, AIR_SUN));
    for (j, &q) in air_sun.iter().enumerate().filter(|e| *e.1 > 0.0) {
        aired.link((sun, j), q);
    }
    let up = LinkFlux { class: [Class::Ground, Class::Air], a: &cells, b: &parent, ks: &ks, mol: &mol, heat: &link };
    let m = &mean.moved;
    let wind = LinkFlux { class: [Class::Air, Class::Air], a: &m.a, b: &m.b, ks: &gases, mol: &m.mol, heat: &m.heat };
    let mut fluxes = vec![up, rained.flux(), wind, lit.flux(), kept.flux(), cooled.flux(), sky.flux(), aired.flux()];
    let edges = edges(w, &mean.edges, &gases);
    if let Some((outside, heat)) = &edges {
        let e = &mean.edges;
        fluxes.push(LinkFlux { class: [Class::Boundary, Class::Air], a: outside, b: &e.node, ks: &gases, mol: &e.mol, heat });
    }
    if let Some(observation) = &mut s.air_observation {
        let gas = gases.iter().position(|&k| k as usize == observation.substance);
        let active = ks.iter().position(|&k| k as usize == observation.substance);
        let selected = |values: &[f64], index: Option<usize>, count: usize| {
            index.map_or_else(|| vec![0.0; count], |i| values[i * count..(i + 1) * count].to_vec())
        };
        let mut rain_air = vec![0.0; na];
        if let Some(y) = active {
            for &(_, j, amount) in &rain[y] {
                rain_air[j as usize] += amount;
            }
        }
        observation.steps.push(super::super::AirStep {
            dt,
            a: m.a.clone(),
            b: m.b.clone(),
            mol: selected(&m.mol, gas, m.a.len()),
            heat: m.heat.clone(),
            outside_node: mean.edges.node.clone(),
            outside_side: mean.edges.side.clone(),
            outside_mol: selected(&mean.edges.mol, gas, mean.edges.node.len()),
            outside_heat: edges.as_ref().map_or_else(Vec::new, |(_, heat)| heat.clone()),
            rain: selected(&fell, active, n),
            rain_air,
            evap: selected(&mol, active, n),
            low_wind: low_wind.to_vec(),
            daily_weather: mean.observed_weather.clone(),
            lift_wind: mean.observed_lift_wind.clone(),
            aside_up: std::mem::take(&mut observation.aside_up),
        });
    }
    apply(w, s, &fluxes, &[]);
    parts_moved(s, (act, response), (&out, &wet), (&fell, &warmed), dt);
    for (y, ac) in act.iter().enumerate() {
        let net = |i: usize| mol[y * n + i] - fell[y * n + i];
        (0..n).any(|i| net(i) < 0.0).then(|| s.add_loose(ac.k, false));
        (0..n).filter(|&i| net(i) != 0.0).for_each(|i| s.note(ac.k, i, -net(i), area[i]));
    }
    w.life.cover_light.resize(n, Default::default());
    for (i, (light, budget)) in w.light.iter_mut().zip(&mut w.life.cover_light).enumerate() {
        *light += response.fixed(i, LIGHT);
        budget.absorbed += response.fixed(i, ABSORBED);
        budget.ground += response.fixed(i, GROUND_LIGHT);
        budget.aside += response.fixed(i, KEPT);
    }
    s.state.cloud = (0..na)
        .map(|j| {
            // What condensed over the node in the step as liquid, m³.
            let liquid: f64 = act.iter().enumerate().map(|(y, ac)| mean.rain[y * na + j] * s.sp[ac.k].v[1]).sum();
            cloud(mean.cloud[j], liquid / (w.mesh.level(AIR).area()[j] * dt), (w.cfg.cloud_life, w.cfg.drop_m))
        })
        .collect();
    let ema = year_weight(w, dt);
    s.last_fall.resize(n, 0.0);
    for (i, (r, e)) in w.rain.iter_mut().zip(&mut w.evap).enumerate() {
        let (got, up) = ((0..nx).map(|y| fell[y * n + i]).sum::<f64>(), (0..nx).map(|y| mol[y * n + i]).sum::<f64>());
        let fall = (got / (area[i] * dt)) as f32;
        s.last_fall[i] = fall;
        follow(r, fall, ema);
        follow(e, (up / (area[i] * dt)) as f32, ema);
    }
    if let Some(y) = act.iter().position(|ac| Some(ac.k) == layers::key(w)) {
        // What sank out of the buckets of the key liquid on the step's wet days, per cell (`Soak::day`).
        let mut passed = vec![0.0; n];
        soaks.iter().zip(&mean.passed).filter(|(b, _)| b.y == y).for_each(|(b, &m)| passed[b.cell as usize] += m);
        layers::after(w, s, act[y].k, (&fell[y * n..(y + 1) * n], &mol[y * n..(y + 1) * n], &passed));
    }
    sums(w, s);
}

/// What crossed the map's open edges in the step (`edge::Edges`), as the boundary node for outside gives it: per link
/// the boundary's end, and the heat, J, sensible and the latent heat its gases hold in the air (`store::held_more`).
/// The mass that enters pays its lift from 0 m and what leaves takes its potential energy to the boundary
/// (`potential::Lifts`). The heat that came in is counted at each edge (`Counters::edges`). None where no edge is open.
fn edges(w: &mut World, e: &super::edge::Edges, gases: &[u16]) -> Option<(Vec<u32>, Vec<f64>)> {
    let links = e.node.len();
    if links == 0 {
        return None;
    }
    let mut heat = e.heat.clone();
    for (l, h) in heat.iter_mut().enumerate() {
        *h += gases
            .iter()
            .enumerate()
            .map(|(q, &k)| e.mol[q * links + l] * held_more(&w.chem, Class::Boundary, Class::Air, k as usize))
            .sum::<f64>();
        w.counts.edges[e.side[l]] += *h;
    }
    Some((vec![Boundary::Outside as u32; links], heat))
}

/// What the step of `dt` seconds moved of the parts that face the air of each cell of parts (`parts::after_air`): of a
/// cell with land, of its liquid's top what its own outputs say (`Response::wet`, at the step's mean air), of its land
/// the cell's less those, the rain on the cell (`fell`, per active gas and cell, mol) and its heat (`warmed`, J) on
/// each by its area; of one whose top alone faces the air, all of the cell's.
fn parts_moved(
    s: &mut Scratch,
    (act, response): (&[Active], &Response),
    (out, wet): (&[f64], &[f64]),
    (fell, warmed): (&[f64], &[f64]),
    dt: f64,
) {
    let (n, outs) = (warmed.len(), UP + act.len());
    let heat = |o: &[f64]| o[LINK] + o[SPACE];
    for (c, (i, _)) in response.wet.iter().enumerate() {
        let i = *i as usize;
        let Some(share) = s.mixed(i).map(|m| m.piece[TOP].share) else { continue };
        let by = [1.0 - share, share];
        let (all, liquid) = (&out[i * outs..(i + 1) * outs], &wet[c * outs..(c + 1) * outs]);
        let sun = [response.fixed(i, SUN) - response.wet_fixed(c, SUN), response.wet_fixed(c, SUN)];
        let heat = [sun[LAND] - (heat(all) - heat(liquid)) + by[LAND] * warmed[i], sun[1] - heat(liquid) + by[1] * warmed[i]];
        let moved: Vec<(usize, [f64; 2])> = act
            .iter()
            .enumerate()
            .map(|(y, ac)| (ac.k, [by[LAND] * fell[y * n + i] - (all[UP + y] - liquid[UP + y]), by[1] * fell[y * n + i] - liquid[UP + y]]))
            .collect();
        after_air(s, i, (heat, &moved), dt);
    }
    let alone: Vec<usize> = (0..n).filter(|&i| s.top_alone(i).is_some()).collect();
    for i in alone {
        let all = &out[i * outs..(i + 1) * outs];
        let moved: Vec<(usize, [f64; 2])> = act.iter().enumerate().map(|(y, ac)| (ac.k, [0.0, fell[y * n + i] - all[UP + y]])).collect();
        after_air(s, i, ([0.0, response.fixed(i, SUN) - heat(all) + warmed[i]], &moved), dt);
    }
}
