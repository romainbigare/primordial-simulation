//! The working memory of Flow: its state and its caches.

use super::{FlowView, Latent, Sp, State};
use crate::{
    chem::Chemistry,
    flow::{air, land::NONE},
};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Working memory of the law: its saved state (`State`) and caches, rebuilt at each liquid step and when missing
/// (`flow::ensure`). Snapshots are taken at a month's start, where a liquid step comes, so a resumed run matches. A
/// copy of it (`Clone`) holds the state and the caches that are as of the last build, not the tables of the map, which
/// are most of its memory: `flow::ensure` builds those again.
#[derive(Debug, Default)]
pub struct Scratch {
    pub(in crate::flow) state: State,
    /// Rate landed on each cell in the latest air step, mol/(m² s). For the live view only, absent on load.
    pub last_fall: Vec<f32>,
    /// Low wind and the weather's gusts, m/s [east, south] for each day and air node of this month.
    /// Consumed before the next month starts. Never part of a saved world.
    pub transport_wind: Vec<Vec<[f64; 2]>>,
    /// Optional unsaved air transfer observations.
    pub air_observation: Option<super::AirObservation>,
    /// The parts of Flow under way, whose lifts and falls are booked at their end (`potential::Lifts`); whether the
    /// parts follow each other with nothing between (`flow::chain`), booked as one; and the world's time and potential
    /// energy as the last booking left them.
    pub(in crate::flow) lifts: Option<crate::flow::potential::Lifts>,
    pub(in crate::flow) chained: bool,
    /// The head of each ground cell and the mean head of each air node by the potential energy at Flow's last booking
    /// (`potential`), m: where the gas the laws after Flow lift between a cell and its air node lies (empty before it).
    pub(in crate::flow) lift_at: [Vec<f64>; 2],
    pub(in crate::flow) known: Option<(u64, crate::flow::potential::Potential)>,
    /// Room for the moves of a part of Flow (`potential::Lifts`), kept from part to part.
    pub(in crate::flow) moved: Vec<crate::flow::potential::Moved>,
    /// The time the state of ground nodes was last brought up to date, s (`flow::ground_now`).
    pub(in crate::flow) built_at: Option<u64>,
    /// The numbers of each substance.
    pub(in crate::flow) sp: Vec<Sp>,
    /// Heat capacity of the skin of each ground node's bed, J/K (at every step, `land::ground_state`).
    pub(in crate::flow) skin: Vec<f64>,
    /// Heat capacity of each ground node, J/K (from the amounts at every step; moves keep it).
    pub(in crate::flow) cap: Vec<f64>,
    /// Fusion enthalpy held off a plateau, per ground node.
    pub(in crate::flow) latent: Vec<Latent>,
    /// Height of the solid surface, and of the surface of all the liquid (pores filled first), m.
    pub(in crate::flow) z: Vec<f64>,
    pub(in crate::flow) head: Vec<f64>,
    /// How far the solid surface and the head of each ground node moved since its surface was last found, m
    /// (`land::lift`).
    pub(in crate::flow) shift: Vec<f64>,
    /// Pore space of the loose ground, as a depth of liquid over the cell, m: the first liquid fills it.
    pub(in crate::flow) pd: Vec<f64>,
    /// Reflectance of the ground's surface.
    pub(in crate::flow) alb: Vec<f64>,
    /// Of the soft solid cover: heat resistance (depth / conductivity), m² K / W; melting point (infinite with none), K;
    /// depth, m.
    pub(in crate::flow) cover: Vec<[f64; 3]>,
    /// The gases that dissolve in the ground's liquid this month (`air::henry`), each with its index in `State::gas`.
    pub(in crate::flow) henry: Vec<(usize, usize)>,
    /// The bodies of standing liquid of the cells and the ways to them (`bodies::Bodies`).
    pub(in crate::flow) bodies: crate::flow::bodies::Bodies,
    /// The bodies as the last full build of the state of ground nodes found them, their levels as the last runoff's pass
    /// left them (`basin::find`).
    pub(in crate::flow) basin: crate::flow::basin::Basin,
    /// The table of the saturation pressure of each substance, as far up as the exchange last asked (`air::Sat`).
    pub(in crate::flow) sat: Vec<air::Sat>,
    /// The air nodes each ground cell reads, and their weights (`air::lerp`; a slot of no weight reads nothing).
    pub(in crate::flow) near: Vec<[u32; air::SEES]>,
    pub(in crate::flow) wt: Vec<[f64; air::SEES]>,
    /// Which cells see each air node and which nodes each node's cells see (`air::Corners`).
    pub(in crate::flow) corners: air::Corners,
    /// The air's blocks, links and lines, found from the map (`air::Geometry`).
    pub(in crate::flow) geometry: air::Geometry,
    /// The area of the air each ground cell sees (`air::lerp`), m²; and how much colder than that air at its mean
    /// height the air touching the cell is, K (`air::touching`, at each air state).
    pub(in crate::flow) seen: Vec<f64>,
    pub(in crate::flow) cool: Vec<f64>,
    /// What the air of each node does to heat radiation, clear and under its cloud (`air::Skies`).
    pub(in crate::flow) heat: Vec<air::Skies>,
    /// Mean height of the ground under each air node, m; the air's volume, m³.
    pub(in crate::flow) za: Vec<f64>,
    pub(in crate::flow) vol: Vec<f64>,
    /// Amount, mol; heat capacity, J/K; and mass, kg, of each air node (moves keep them).
    pub(in crate::flow) nt: Vec<f64>,
    pub(in crate::flow) capa: Vec<f64>,
    pub(in crate::flow) mass: Vec<f64>,
    /// Of each air node: temperature drop, K/m; mean height, m; temperature, K.
    pub(in crate::flow) gam: Vec<f64>,
    pub(in crate::flow) zair: Vec<f64>,
    pub(in crate::flow) ta: Vec<f64>,
    /// Per gas [g * na + j]: may it condense; the height its amount fills near the ground, m; its share in the upper half.
    pub(in crate::flow) cond: Vec<bool>,
    pub(in crate::flow) hk: Vec<f64>,
    pub(in crate::flow) split: Vec<f64>,
    /// Room the passes keep from step to step (`spare::Spare`).
    pub(in crate::flow) spare: crate::flow::spare::Spare,
    /// The weather's daily draws kept from step to step (`air::Draws`).
    pub(in crate::flow) draws: air::Draws,
    /// The ground of each cell as liquid stands on it, its parts of the bodies (`curve::Curve`, `curve::build`).
    pub(in crate::flow) curves: Vec<crate::flow::curve::Curve>,
    /// Of each mixed ground node, its parts as its last solve found them (`parts::Mixed`).
    pub(in crate::flow) mixed: Vec<Option<Box<crate::flow::parts::Mixed>>>,
}

/// A copy holds all that Flow built from the world and the laws after it left standing (the state, and the caches "as of
/// the last build": the ground's heat capacities, surfaces, heads and latent heat, the air's sums, temperatures and
/// profiles, the heads of the last booking), so it is the world as the original is, bit for bit, and `flow::ensure`
/// on it solves and books nothing. It leaves out what is a function of the mesh, the map, the terrain and the
/// chemistry alone (the substances' numbers, the air nodes each cell reads, the air's geometry, the curves and bodies
/// of the ground, the saturation tables) and the room the passes keep: `flow::ensure` builds those again, each the
/// same as before. Of the parts of Flow under way, none is kept: a copy is taken between them.
impl Clone for Scratch {
    fn clone(&self) -> Scratch {
        let Scratch {
            state,
            lift_at,
            built_at,
            skin,
            cap,
            latent,
            z,
            head,
            shift,
            pd,
            alb,
            cover,
            henry,
            basin,
            cool,
            heat,
            za,
            vol,
            nt,
            capa,
            mass,
            gam,
            zair,
            ta,
            cond,
            hk,
            split,
            mixed,
            ..
        } = self;
        Scratch {
            state: state.clone(),
            last_fall: self.last_fall.clone(),
            lift_at: lift_at.clone(),
            built_at: *built_at,
            skin: skin.clone(),
            cap: cap.clone(),
            latent: latent.clone(),
            z: z.clone(),
            head: head.clone(),
            shift: shift.clone(),
            pd: pd.clone(),
            alb: alb.clone(),
            cover: cover.clone(),
            henry: henry.clone(),
            basin: basin.clone(),
            cool: cool.clone(),
            heat: heat.clone(),
            za: za.clone(),
            vol: vol.clone(),
            nt: nt.clone(),
            capa: capa.clone(),
            mass: mass.clone(),
            gam: gam.clone(),
            zair: zair.clone(),
            ta: ta.clone(),
            cond: cond.clone(),
            hk: hk.clone(),
            split: split.clone(),
            mixed: mixed.clone(),
            ..Default::default()
        }
    }
}

/// Only the state is saved (`Scratch`): a snapshot is taken at a month's start, where the state is built in full again.
impl Serialize for Scratch {
    fn serialize<S: Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
        self.state.serialize(to)
    }
}

/// A loaded world has the state and no cache.
impl<'de> Deserialize<'de> for Scratch {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        Ok(Scratch { state: State::deserialize(from)?, ..Default::default() })
    }
}

impl Scratch {
    /// Temperature of ground node `i` at the last flow step, K, and the substance on its plateau with its molten share.
    pub(crate) fn plateau(&self, i: usize) -> Option<(f64, Option<(usize, f64)>)> {
        let t = *self.state.tg.get(i)?;
        Some((t, (self.state.pk[i] != NONE).then(|| (self.state.pk[i], self.state.phi[i]))))
    }
    /// For Law 2, from the last flow step (`flow::ensure` builds it where Flow has not run).
    pub(crate) fn view(&self) -> FlowView<'_> {
        FlowView {
            tg: &self.state.tg,
            skin: &self.skin,
            head: &self.head,
            lift_at: [&self.lift_at[0], &self.lift_at[1]],
            ta: &self.ta,
            latent: &self.latent,
            pk: &self.state.pk,
            z: &self.z,
            pd: &self.pd,
        }
    }
    /// Heat capacity of a ground node or of a part of one with its share `skin` of its bed's skin and the loose amounts
    /// `amt`, mol, J/K (`ground::ground_cap` over `loose`).
    pub(in crate::flow) fn part_cap(&self, skin: f64, amt: impl Fn(usize) -> f64) -> f64 {
        crate::ground::ground_cap(skin, self.state.loose.iter().copied(), amt, |k| self.sp[k].cp)
    }
    /// Loose substances that may be liquid between `tmin` and `tmax`, K, or (with `dissolved`) gases dissolved in it.
    pub(in crate::flow) fn liquids(&self, chem: &Chemistry, (tmin, tmax): (f64, f64), dissolved: bool) -> Vec<usize> {
        self.state
            .loose
            .iter()
            .copied()
            .filter(|&k| self.sp[k].melt <= tmax && (self.sp[k].boil > tmin || dissolved && chem.subs[k].solubility > 0.0))
            .collect()
    }
    /// The solids of the loose ground: loose substances solid in some node (melting above the coldest, `tmin`, K) that
    /// are none of the liquids `liq` (`liquids`): a liquid's frozen solid, snow or ice, is no ground.
    pub(in crate::flow) fn solids(&self, tmin: f64, liq: &[usize]) -> Vec<usize> {
        self.state.loose.iter().copied().filter(|&k| self.sp[k].melt > tmin && !liq.contains(&k)).collect()
    }
    /// `k` has come into the loose ground: add it to `loose` and to `vary` (at its end, which keeps the order of sums,
    /// or `in_order` of melting point).
    pub(in crate::flow) fn add_loose(&mut self, k: usize, in_order: bool) {
        if self.state.loose.contains(&k) {
            return;
        }
        let at = self.state.loose.partition_point(|&x| x < k);
        self.state.loose.insert(at, k);
        if in_order {
            let at = self.state.vary.partition_point(|&x| self.sp[x].melt < self.sp[k].melt);
            self.state.vary.insert(at, k);
        } else {
            self.state.vary.push(k);
        }
    }
}
