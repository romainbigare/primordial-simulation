use super::{canopy_base, fell, Cover, Physics, NP};
use crate::cover::{stand, Group, MATTER, WALL};

const MM: [f64; NP] = [1.0; NP];
const RHO: f64 = 500.0;

fn cohort(ph: &Physics, n: f64, height: f64) -> Group {
    let stem = n * (height / stand::height(ph, 1.0, 1.0, RHO)).powi(4);
    Group { stem, ..Group::new(n, stem * 2.0) }
}

fn put(c: &mut Cover, ph: &Physics, x: usize, groups: &[Group]) {
    let stem = groups.iter().map(|g| g.stem).sum::<f64>();
    let soft = groups.iter().map(|g| g.kg - g.stem).sum::<f64>();
    c.root[x] = x as u32;
    c.mol[x][WALL] = stem + soft * ph.leaf_walls;
    c.mol[x][MATTER] = soft * (1.0 - ph.leaf_walls);
    // Keep identical cohorts separate to test attribution before they coalesce.
    for (k, g) in groups.iter().enumerate() {
        c.plants[x][k] = g.n;
        c.stem_share[x][k] = g.stem / stem;
        c.other_share[x][k] = (g.kg - g.stem) / soft;
    }
}

#[test]
fn trace_height_cannot_route_surface_tissue_or_veto_a_gap() {
    let ph = Physics { crown_density: 1000.0, ..Physics::default() };
    let at = (&ph, &MM, RHO);
    let herb = cohort(&ph, 1e6, 1.0);
    let trace = cohort(&ph, 8e-29, 121.0);
    let understorey = cohort(&ph, 1000.0, 5.0);
    let oak = cohort(&ph, 100.0, 30.0);
    let mut c = Cover::default();
    put(&mut c, &ph, 0, &[herb, trace]);
    put(&mut c, &ph, 1, &[understorey, oak]);

    let herb_sizes = c.sizes(&ph, &MM, 0);
    assert!(herb_sizes.height(&ph, RHO, herb_sizes.large()) > 120.0);
    let short = herb_sizes.surface_groups(&ph, RHO);
    assert_eq!(short, [1.0, 0.0, 0.0, 0.0]);
    let standing = c.shares_of(&ph, &MM, 0, &short);
    assert!(standing[MATTER] > 0.999 && standing[WALL] > 0.999);
    let base = canopy_base(&c, at, 0);
    assert!(base > 5.0 && base < 30.0, "canopy base {base}");

    let tree_sizes = c.sizes(&ph, &MM, 1);
    fell(&mut c, at, 0, (&herb_sizes, &[0.5; super::GROUPS]));
    fell(&mut c, at, 1, (&tree_sizes, &[0.5; super::GROUPS]));
    let expected = 0.5 * tree_sizes.footprint(&ph, 1);
    assert!(c.fell[0] < 1e-24 * expected);
    assert_eq!(c.fell[1], expected);

    put(&mut c, &ph, 1, &[understorey, oak.scaled(0.25), oak.scaled(0.75)]);
    let split_sizes = c.sizes(&ph, &MM, 1);
    assert!((canopy_base(&c, at, 0) - base).abs() < 1e-12);
    c.fell[1] = 0.0;
    fell(&mut c, at, 1, (&split_sizes, &[0.5; super::GROUPS]));
    assert!((c.fell[1] - expected).abs() < 1e-12 * expected);
}
