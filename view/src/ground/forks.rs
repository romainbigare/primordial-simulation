//! Sparse measured channel forks, expressed in the samples' own indices.
use pcore::space::{network::NONE, samples::Samples};
use std::collections::HashMap;

/// Each record's three sample indices in 12 little-endian bytes.
const RECORD: usize = 12;
/// A chain cannot be followed beyond this many distinct samples without being invalid.
const CHAIN_MOST: usize = 64;
/// A residual branch remains visible while its annual mean is this share of its source's mean.
const RESIDUAL_SHARE: f32 = 0.05;
/// Each branch must return to the primary within this many sample links.
const JOIN_STEPS: usize = 6;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fork {
    pub from: u32,
    pub via: u32,
    pub join: u32,
}

impl Fork {
    fn add_area(self, s: &Samples, area: &mut HashMap<usize, f64>) {
        let mut q = self.via;
        while q != self.join {
            // The full source area bounds the branch's future reach even as its share changes.
            *area.entry(q as usize).or_default() += s.up[self.from as usize];
            q = s.to[q as usize];
        }
    }
}

#[derive(Default)]
pub(super) struct Forks {
    pub entries: Vec<Fork>,
    pub area: HashMap<usize, f64>,
    pub via: HashMap<usize, Vec<usize>>,
}

impl Forks {
    pub fn read(bytes: &[u8], s: &Samples) -> Result<Self, String> {
        if !bytes.len().is_multiple_of(RECORD) {
            return Err("fork records must be 12 bytes each".into());
        }
        let mut entries = Vec::with_capacity(bytes.len() / RECORD);
        for record in bytes.chunks_exact(RECORD) {
            let u = |at: usize| u32::from_le_bytes(record[at..at + 4].try_into().expect("four bytes"));
            let fork = Fork { from: u(0), via: u(4), join: u(8) };
            if [fork.from, fork.via, fork.join].iter().any(|&k| k as usize >= s.h.len()) {
                return Err("invalid fork record".into());
            }
            let mut q = fork.via;
            for _ in 0..CHAIN_MOST {
                if q == fork.join || q == NONE {
                    break;
                }
                q = s.to[q as usize];
            }
            if q != fork.join {
                return Err("fork does not reach its join".into());
            }
            entries.push(fork);
        }
        entries.sort_by_key(|f| (f.from, f.via, f.join));
        if entries.windows(2).any(|f| f[0].from == f[1].from) {
            return Err("fork sources must be unique".into());
        }
        let mut out = Forks { entries, ..Forks::default() };
        for (i, f) in out.entries.iter().enumerate() {
            out.via.entry(f.via as usize).or_default().push(i);
            f.add_area(s, &mut out.area);
        }
        Ok(out)
    }
}

/// Samples in the conservative naming halo of a set of old or new branch chains.
pub(super) fn marked(s: &Samples, entries: &[Fork]) -> Vec<bool> {
    let mut moved = vec![false; s.h.len()];
    let radius = super::STEP_MOST + 1;
    for f in entries {
        let mut q = f.via;
        for _ in 0..=CHAIN_MOST {
            if q == NONE || q as usize >= s.h.len() {
                break;
            }
            let x = (q as usize % s.across) as i64;
            let y = (q as usize / s.across) as i64;
            for yy in (y - radius).max(0)..=(y + radius).min(s.down as i64 - 1) {
                for xx in (x - radius).max(0)..=(x + radius).min(s.across as i64 - 1) {
                    moved[yy as usize * s.across + xx as usize] = true;
                }
            }
            if q == f.join {
                break;
            }
            q = s.to[q as usize];
        }
    }
    moved
}

/// First common sample along the two downstream paths, bounded as in the split law.
fn joined(s: &Samples, from: u32, via: u32) -> Option<u32> {
    if from as usize >= s.h.len() || via as usize >= s.h.len() {
        return None;
    }
    let mut primary = Vec::new();
    let mut q = s.to[from as usize];
    for _ in 0..JOIN_STEPS {
        if q == NONE || q as usize >= s.h.len() {
            break;
        }
        primary.push(q);
        q = s.to[q as usize];
    }
    q = via;
    for _ in 0..JOIN_STEPS {
        if q == NONE || q as usize >= s.h.len() {
            break;
        }
        if primary.contains(&q) {
            return Some(q);
        }
        q = s.to[q as usize];
    }
    None
}

/// The forks a shell draws: those that run now, and those whose mean still shows (`RESIDUAL_SHARE`), one of each source.
/// Where each joins is found on the samples as they stand: those of a saved world are built again, and another machine's
/// rounding may turn a sample on the way.
fn visible(w: &pcore::World) -> impl Iterator<Item = Fork> {
    use std::collections::BTreeMap;
    let samples = w.terrain_samples();
    let on_samples = |from, via| joined(&samples, from, via).map(|join| Fork { from, via, join });
    let mut selected: BTreeMap<u32, (Fork, f32)> =
        w.forks.iter().filter_map(|f| Some((f.from, (on_samples(f.from, f.via)?, f32::INFINITY)))).collect();
    for (&(from, via), &mean) in &w.fork_means {
        let source = w.discharge.get(from as usize).copied().unwrap_or(0.0);
        if !mean.is_finite() || mean <= 0.0 || !source.is_finite() || source <= 0.0 || mean < source * RESIDUAL_SHARE {
            continue;
        }
        if selected.get(&from).is_some_and(|(_, old)| *old >= mean) {
            continue;
        }
        if let Some(fork) = on_samples(from, via) {
            selected.insert(from, (fork, mean));
        }
    }
    selected.into_values().map(|(f, _)| f)
}

/// The same added catchment used by the tiles to make room for the secondary arm.
pub(crate) fn extra_area(w: &pcore::World) -> HashMap<usize, f64> {
    let samples = w.terrain_samples();
    let mut area = HashMap::new();
    for f in visible(w) {
        f.add_area(&samples, &mut area);
    }
    area
}

pub fn bytes(w: &pcore::World) -> Vec<u8> {
    let mut out = Vec::with_capacity(w.forks.len() * RECORD);
    for f in visible(w) {
        for n in [f.from, f.via, f.join] {
            out.extend(n.to_le_bytes());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ground::Ground;
    use pcore::{space::terrain::Shape, Config};
    use std::sync::Arc;

    fn ground() -> (Ground, [u32; 4]) {
        let cfg = Config::default();
        let (map, terrain) = worldgen::terrain::island_ground(1, (8, 8), Shape::One, &cfg.phys);
        let mut samples = terrain.samples(1, &map, (cfg.lat_south, cfg.lat_north));
        let s = Arc::make_mut(&mut samples);
        let from = 50 * s.across + 50;
        let primary = from + s.across;
        let via = from + 1;
        let join = primary + 1;
        s.to[from] = primary as u32;
        s.to[primary] = join as u32;
        s.to[via] = join as u32;
        s.main[primary] = from as u32;
        s.main[join] = primary as u32;
        s.up[from] = 1e8;
        let other = from + 32;
        s.to[other] = (other + s.across) as u32;
        s.to[other + 1] = (other + s.across + 1) as u32;
        s.to[other + s.across] = (other + s.across + 1) as u32;
        let ground = Ground::on(1, (map, terrain, (cfg.lat_south, cfg.lat_north)), (&cfg.phys, cfg.gravity), samples);
        (ground, [from as u32, via as u32, join as u32, primary as u32])
    }
    fn row(from: u32, via: u32, join: u32) -> Vec<u8> {
        [from, via, join].into_iter().flat_map(u32::to_le_bytes).collect()
    }

    #[test]
    fn secondary_discharge_uses_the_source_catchment_until_the_join() {
        let mut w = worldgen::testkit::small_world();
        let s = w.terrain_samples();
        let land = |&k: &usize| s.pond[k] == NONE && s.to[k] != NONE && s.h[k] > 0.0;
        // The most fed sample with a neighbour, off its own way down, whose way meets its own.
        let beside = |k: usize| [k - 1, k + 1, k - s.across, k + s.across].into_iter().filter(land);
        let (from, via, join) = (s.across..s.h.len() - s.across)
            .filter(land)
            .flat_map(|k| beside(k).map(move |v| (k, v)))
            .filter_map(|(k, v)| Some((k, v, joined(&s, k as u32, v as u32)?)))
            .filter(|&(k, v, join)| v != join as usize && s.to[v] as usize != k && v != s.to[k] as usize)
            .max_by(|a, b| s.up[a.0].total_cmp(&s.up[b.0]))
            .unwrap();
        let table = crate::Table::new(&w);
        w.discharge.resize(s.h.len(), 0.0);
        w.discharge[via] = 1.0e9;
        let original = table.discharge(&w);
        w.forks.push(pcore::flow::Fork { from: from as u32, via: via as u32, join, share: 0.35, mol_s: 1.0e9 });
        let linked = table.discharge(&w);
        assert!(linked[via] > original[via]);
        assert_eq!(linked[via], crate::held_flow(w.cfg.phys.channel_width_exp)(s.up[from] + s.up[via]) as f32);
        assert_eq!(linked[join as usize], original[join as usize]);
        // A saved world's samples are built again: a join told on others is found on these.
        w.forks[0].join = NONE;
        assert_eq!(table.discharge(&w), linked);
        assert_eq!(visible(&w).next(), Some(Fork { from: from as u32, via: via as u32, join }));
    }

    #[test]
    fn fork_topology_is_sparse_validated_and_change_tracked() {
        let (mut ground, [from, via, join, _]) = ground();
        let bytes = row(from, via, join);
        assert_eq!(joined(&ground.samples, from, via), Some(join));
        assert!(ground.set_forks_bytes(&bytes).unwrap().iter().any(|v| *v));
        assert!(ground.set_forks_bytes(&bytes).unwrap().iter().all(|v| !v));
        assert!(ground.set_forks_bytes(&[0]).is_err());
        assert!(ground.set_forks_bytes(&row(from, join, via)).is_err());
        assert!(ground.set_forks_bytes(&[]).unwrap().iter().any(|v| *v));
    }

    #[test]
    fn unchanged_forks_do_not_invalidate_their_squares() {
        let (mut both, [from, via, join, _]) = ground();
        let (mut only, _) = ground();
        let one = row(from, via, join);
        let other = row(from + 32, via + 32, join + 32);
        let mut pair = one.clone();
        pair.extend_from_slice(&other);
        both.set_forks_bytes(&pair).unwrap();
        let removed = both.set_forks_bytes(&other).unwrap();
        let added = only.set_forks_bytes(&one).unwrap();
        assert_eq!(removed, added);
    }

    #[test]
    fn tile_field_keeps_both_sides_of_a_split() {
        let (mut ground, [from, via, join, _]) = ground();
        ground.set_forks_bytes(&row(from, via, join)).unwrap();
        let s = &ground.samples;
        let window = crate::ground::channels::Window {
            x0: (from as usize % s.across) as i64 * 8 - 8,
            y0: (from as usize / s.across) as i64 * 8 - 8,
            wide: 32,
            high: 32,
            k: 0.125,
        };
        let field = ground.channels(*ground.depths().end()).field(window);
        let values = field.sample.iter().chain(&field.other);
        assert!(values.clone().any(|&q| q == from), "main thread missing");
        assert!(values.clone().any(|&q| q == via), "secondary thread missing");
    }

    #[test]
    fn connector_joins_both_drawn_lines_and_does_not_invent_flow() {
        let (mut ground, [from, via, join, _]) = ground();
        ground.set_forks_bytes(&row(from, via, join)).unwrap();
        let branch = ground.channel_branch_points(from as usize, 0.0);
        assert!(branch.len() >= 10, "the connector has intermediate curved vertices");
        let source = ground.channel_points(from as usize, 0.0);
        let distance = |p: [f64; 2], a: [f64; 2], b: [f64; 2]| crate::ground::channels::to_segment(p, a, b).1.sqrt();
        assert!(source.windows(2).map(|v| distance(branch[0], v[0], v[1])).fold(f64::INFINITY, f64::min) < 1e-9);
        let target = ground.channel_points(via as usize, 0.0);
        assert!(target.windows(2).flat_map(|v| branch.iter().map(move |&p| distance(p, v[0], v[1]))).fold(f64::INFINITY, f64::min) < 1e-9);
        assert!(ground.channel_branch_points((from + 3) as usize, 0.0).is_empty());
    }
}
