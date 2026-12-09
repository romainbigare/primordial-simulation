//! The air's fixed geometry (laws.md 1.6): its blocks, the links between them and the lines they make, found once from the
//! map and kept in `Scratch` until the map's shape or the eddies' reach changes.

use super::stretch::Stretch;
use super::wind::{lines, Links};
use super::Scratch;
use crate::{solve::line::Lines, units::DAY, World, AIR};
use std::collections::BTreeMap;

/// The time in which eddies even out a block of air, s: the air's day, so a block's side is the distance a diffusion of
/// `mix` spreads in it, sqrt(`mix` × this) (Taylor 1922), about 300 km (`blocks`).
const BLOCK_DAY: f64 = DAY;

/// What the geometry was found from: the air's node count, `Config::mix` and the map's stretch (`Stretch`).
type Key = (usize, f64, f64);

/// The air nodes in blocks (`blocks`), the block of each node, the links of the air level that share a border
/// (`Links`), those between blocks (`border`, of `links`) with their ends `a`, `b` (the links between blocks, then each
/// block's other nodes from its hub), and the lines they make (`wind::lines`).
#[derive(Debug)]
pub(super) struct Built {
    key: Key,
    pub(super) blocks: Vec<Vec<u32>>,
    pub(super) block: Vec<usize>,
    pub(super) links: Links,
    pub(super) border: Vec<usize>,
    pub(super) a: Vec<u32>,
    pub(super) b: Vec<u32>,
    pub(super) lines: [Lines; 2],
}

/// The geometry kept in `Scratch` (`ensure`). A copy of it is none (`Clone`): it is found again from the map.
#[derive(Debug, Default)]
pub(in crate::flow) struct Geometry(Option<Built>);

impl Clone for Geometry {
    fn clone(&self) -> Geometry {
        Geometry::default()
    }
}

impl Geometry {
    /// The geometry `ensure` found.
    pub(super) fn get(&self) -> &Built {
        self.0.as_ref().expect("the geometry of the air is found (`ensure`)")
    }
    /// The block of each air node, as the eddies' blocks of the geometry `ensure` found number them.
    pub(in crate::flow) fn block(&self) -> &[usize] {
        &self.get().block
    }
}

/// Find the geometry of the air of `w` where `s` holds none or one of another map.
pub(in crate::flow) fn ensure(w: &World, s: &mut Scratch) {
    let key = (w.mesh.level(AIR).n(), w.cfg.mix, Stretch::of(w).0);
    if s.geometry.0.as_ref().is_none_or(|g| g.key != key) {
        s.geometry = Geometry(Some(build(w, key)));
    }
}

fn build(w: &World, key: Key) -> Built {
    let (air, links, blocks) = (w.mesh.level(AIR), Links::of(w.mesh.level(AIR)), blocks(w));
    let mut block = vec![0; air.n()];
    blocks.iter().enumerate().for_each(|(b, nodes)| nodes.iter().for_each(|&j| block[j as usize] = b));
    let border: Vec<usize> = (0..links.a.len()).filter(|&l| block[links.a[l] as usize] != block[links.b[l] as usize]).collect();
    let (mut a, mut b): (Vec<u32>, Vec<u32>) = border.iter().map(|&l| (links.a[l], links.b[l])).unzip();
    for nodes in &blocks {
        a.extend(std::iter::repeat_n(nodes[0], nodes.len() - 1));
        b.extend_from_slice(&nodes[1..]);
    }
    let lines = lines(air, (&links, &border), (&a, &b));
    Built { key, blocks, block, links, border, a, b, lines }
}

/// The air nodes in blocks that eddies even out within a day: squares on the map of side
/// sqrt(`mix` × `BLOCK_DAY`) over the nodes' spacing as the stretched air takes it (`Stretch`), in whole nodes, at least
/// one. Each block's nodes, its hub first, in the order of their squares. An island smaller than a block is one block.
fn blocks(w: &World) -> Vec<Vec<u32>> {
    let air = w.mesh.level(AIR);
    let spacing = Stretch::of(w).length((air.area().iter().sum::<f64>() / air.n() as f64).sqrt());
    let side = ((w.cfg.mix * BLOCK_DAY).sqrt() / spacing).max(1.0) as usize;
    let mut of: BTreeMap<(usize, usize), Vec<u32>> = BTreeMap::new();
    for j in 0..air.n() {
        let (x, y) = w.mesh.tree().block_xy(j);
        of.entry((y / side, x / side)).or_default().push(j as u32);
    }
    of.into_values().collect()
}
