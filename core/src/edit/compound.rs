//! The compound edits of the shell's brushes (handover.md 11): what a brush means as edits of the world. A meteor on land is
//! a crater with the ground about it heated, in standing liquid a crater alone; planting clears the ground it plants and
//! places a stand on it; wrecking lays the plants a blast or a blanket reached; a deluge's paints gather by place. Each
//! returns the edits (`World::edit`); the shell only keeps strokes and undo.

use super::{Act, Brush, Edit, Under, BLANKET_RADII};
use crate::World;

/// The meteors of a shower (`World::meteors`): the edits to make, whether each place lies in standing liquid, and the
/// brushes that bury and blast what stands on the ground (`World::wreck_edits`).
pub struct Meteors {
    pub edits: Vec<Edit>,
    pub afloat: Vec<bool>,
    pub buried: Vec<Brush>,
    pub blasted: Vec<Brush>,
}

/// The centre of the brush of `brushes` nearest the place `p` (squares; `p` itself where there is none): the point a
/// patch an edit makes under them grows from (`Footprint::Near`).
fn nearest(brushes: &[Brush], p: [f64; 2]) -> [f64; 2] {
    brushes
        .iter()
        .map(|b| b.centre)
        .min_by(|a, z| (a[0] - p[0]).hypot(a[1] - p[1]).total_cmp(&(z[0] - p[0]).hypot(z[1] - p[1])))
        .unwrap_or(p)
}

impl World {
    /// Whether the place `at` (squares) lies under standing liquid deeper than `Config::edit_afloat_m` (the terrain's
    /// sample under it, in a pond whose liquid stands over it: a basin, or the open low ground).
    pub fn afloat(&self, at: [f64; 2]) -> bool {
        let s = self.terrain_samples();
        let per = (s.across / self.map.w) as f64;
        let cell = |v: f64, n: usize| ((v * per).floor().max(0.0) as usize).min(n - 1);
        let k = cell(at[1], s.down) * s.across + cell(at[0], s.across);
        let pond = s.pond[k];
        pond != crate::space::network::NONE && self.pond_levels()[pond as usize] - s.h[k] > self.cfg.edit_afloat_m
    }

    /// The meteors that strike the places `strikes` (squares, and the crater's depth at its centre, m), each cutting a
    /// crater of radius `radius_m` m (`Act::Impact`); where one strikes land, the ground about it out to
    /// `Config::edit_blast_radii` craters of that heated by `Config::edit_impact_heat_j_m2` at its centre (`Act::Heat`: its
    /// fireball and thermal pulse scorch and light what the blast throws down, so the scorched ground has no living
    /// ring), and where it strikes standing liquid (`afloat`) no heat. The blankets and blasts are what wrecking lays
    /// the plants under (`wreck_edits`).
    pub fn meteors(&self, strikes: &[([f64; 2], f64)], radius_m: f64) -> Meteors {
        let blast = self.cfg.edit_blast_radii * radius_m;
        let heat = Act::Heat { radius_m: blast, joules_m2: self.cfg.edit_impact_heat_j_m2 };
        let afloat: Vec<bool> = strikes.iter().map(|&(place, _)| self.afloat(place)).collect();
        let edits = strikes
            .iter()
            .zip(&afloat)
            .flat_map(|(&(place, depth_m), &wet)| {
                let crater = Edit { place, act: Act::Impact { radius_m, depth_m } };
                if wet {
                    vec![crater]
                } else {
                    vec![crater, Edit { place, act: heat.clone() }]
                }
            })
            .collect();
        let around = |radius_m: f64| strikes.iter().map(|&(centre, _)| Brush { centre, radius_m }).collect();
        Meteors { edits, afloat, buried: around(BLANKET_RADII * radius_m), blasted: around(blast) }
    }

    /// The height of the wave a crater of radius `crater_m` m raises in standing liquid, m (`Config::edit_splash_height`),
    /// the `Act::Surge` of the ring of waves that runs out from it.
    pub fn splash_height(&self, crater_m: f64) -> f64 {
        self.cfg.edit_splash_height * crater_m
    }

    /// Of each cell under the brushes `planting` (`World::under`), the share of it they covered cleared about its sample
    /// nearest one's centre (`Act::Clear`), then `stand` placed in it (a grown stand, `Act::Grown`, or seedlings,
    /// `Act::Plant`). The cells, and two edits for each, in their order.
    pub fn plant_edits(&self, planting: &[Brush], stand: Act) -> (Vec<Under>, Vec<Edit>) {
        let under = self.under(planting);
        let edits = under
            .iter()
            .flat_map(|u| {
                [Act::Clear { share: u.share, about: nearest(planting, u.place) }, stand.clone()].map(|act| Edit { place: u.place, act })
            })
            .collect();
        (under, edits)
    }

    /// Of each land cell under the blankets `buried` (`World::under`), the share of it they covered cleared
    /// (`Act::Clear`: its plants buried under the thrown-out ground, dead to remains); of the share the blasts `blasted`
    /// covered past that, felled from the centre of the blast nearest it (`Act::Flatten`: its plants die above the
    /// ground, its tall ones' trunks lie pointing away from that centre, the rest as remains).
    pub fn wreck_edits(&self, buried: &[Brush], blasted: &[Brush]) -> Vec<Edit> {
        let under = self.under(buried);
        self.under(blasted)
            .iter()
            .filter(|u| crate::contract::land(self, u.cell) > 0.0)
            .flat_map(|u| {
                let b = under.iter().find(|c| c.cell == u.cell);
                let share = b.map_or(0.0, |c| c.share);
                let mut cell = Vec::new();
                if let Some(c) = b {
                    cell.push(Edit { place: c.place, act: Act::Clear { share, about: nearest(buried, c.place) } });
                }
                // (The share past the blankets, of what the clearing left of the cell.)
                if u.share > share {
                    cell.push(Edit {
                        place: u.place,
                        act: Act::Flatten { share: (u.share - share) / (1.0 - share), from: nearest(blasted, u.place) },
                    });
                }
                cell
            })
            .collect()
    }

    /// The paints of rain `raining` (each its brush and depth, m) gathered by place, in the order each place was first
    /// painted: of each, the brush of the first paint there, its centre the mean of its paints' by their depth, and the
    /// sum of their depths. Paints whose centres lie within `Config::edit_rain_place_radii` of the brush's radius of the
    /// first of a place's are of that place: a brush held still, or near it, rains one deluge.
    pub fn rain_places(&self, raining: &[(Brush, f64)]) -> Vec<(Brush, f64)> {
        let side = self.map.side;
        let mut out: Vec<(Brush, [f64; 2], f64)> = Vec::new();
        for &(b, depth) in raining.iter().filter(|p| p.1 > 0.0) {
            let near = |o: &&mut (Brush, [f64; 2], f64)| {
                (o.0.centre[0] - b.centre[0]).hypot(o.0.centre[1] - b.centre[1]) * side <= self.cfg.edit_rain_place_radii * o.0.radius_m
            };
            match out.iter_mut().find(near) {
                Some(o) => (o.1, o.2) = ([o.1[0] + depth * b.centre[0], o.1[1] + depth * b.centre[1]], o.2 + depth),
                None => out.push((b, [depth * b.centre[0], depth * b.centre[1]], depth)),
            }
        }
        out.into_iter().map(|(b, sum, depth)| (Brush { centre: [sum[0] / depth, sum[1] / depth], radius_m: b.radius_m }, depth)).collect()
    }

    /// The deluges of the paints of rain `raining` (`rain_places`) as edits (`Act::Rain`).
    pub fn rain_edits(&self, raining: &[(Brush, f64)]) -> Vec<Edit> {
        self.rain_places(raining)
            .into_iter()
            .map(|(b, depth_m)| Edit { place: b.centre, act: Act::Rain { radius_m: b.radius_m, depth_m } })
            .collect()
    }

    /// The rain the paints `raining` have kept at the place of the brush `b`, m at its centre (`rain_places`); none kept: 0.
    pub fn rained_at(&self, raining: &[(Brush, f64)], b: Brush) -> f64 {
        let side = self.map.side;
        self.rain_places(raining)
            .iter()
            .filter(|p| {
                (p.0.centre[0] - b.centre[0]).hypot(p.0.centre[1] - b.centre[1]) * side <= self.cfg.edit_rain_place_radii * p.0.radius_m
            })
            .map(|p| p.1)
            .fold(0.0, f64::max)
    }
}
