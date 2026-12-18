use super::{passing, Layer};
use crate::Physics;

fn close(actual: f64, expected: f64) {
    assert!((actual - expected).abs() <= 1e-12 * expected.abs().max(1.0), "got {actual}, expected {expected}");
}

#[test]
fn an_isolated_crown_intercepts_light_over_its_own_footprint() {
    let ph = Physics::default();
    let depth = 4.0_f64;
    for footprint in [1.0, 0.5, 0.125] {
        let crown = Layer::new(&ph, (0, 0), (8.0, depth * footprint, footprint), (1.0, 1.0));
        let [capture, top, base] = passing(&[crown])[0];
        close(capture, footprint * (1.0 - (-depth).exp()));
        close(top, 1.0);
        close(base, (-depth).exp());
    }
}

#[test]
fn leaves_of_a_low_crown_can_spread_up_to_the_ground_available() {
    let ph = Physics::default();
    let height = 1.0;
    let leaf = 0.25;
    let footprint = 0.125;
    let narrow = Layer::new(&ph, (0, 0), (height, leaf, footprint), (1.0, 1.0));
    close(narrow.base, 0.0);
    close(narrow.own, height * ph.crown_density);
    let constrained = Layer::new(&ph, (0, 0), (height, leaf, footprint), (footprint, 1.0));
    close(constrained.own, leaf / footprint);
}

#[test]
fn a_tiny_tall_crown_leaves_most_light_for_the_understory() {
    let ph = Physics::default();
    let footprint = 1e-9;
    let overstory = Layer::new(&ph, (0, 1), (10.0, 1.0, footprint), (1.0, 1.0));
    let understory = Layer::new(&ph, (0, 0), (1.0, 0.5, 1.0), (1.0, 1.0));
    let got = passing(&[overstory, understory]);
    let absorbed: f64 = got[..2].iter().map(|g| g[0]).sum();
    close(absorbed, 1.0 - (-(overstory.depth + understory.depth)).exp());
    assert!(got[0][0] < got[1][0]);
    assert!(got[0][1] > got[1][1]);
}

#[test]
fn splitting_a_crown_into_slots_preserves_its_interception() {
    let ph = Physics::default();
    let whole = Layer::new(&ph, (0, 0), (8.0, 4.0, 0.5), (1.0, 1.0));
    let mut split = [Layer::new(&ph, (0, 0), (8.0, 2.0, 0.25), (1.0, 1.0)), Layer::new(&ph, (1, 0), (8.0, 2.0, 0.25), (1.0, 1.0))];
    super::fit_layers(&mut split, &ph);
    let [catch, top, base] = passing(&[whole])[0];
    for [part, part_top, part_base] in &passing(&split)[..2] {
        close(*part, catch / 2.0);
        close(*part_top, top);
        close(*part_base, base);
    }
}

#[test]
fn the_reaction_and_seedlings_share_one_light_budget_over_rooted_rings() {
    let ph = Physics::default();
    let crowns = [Layer::new(&ph, (0, 0), (8.0, 0.4, 0.5), (1.0, 0.5)), Layer::new(&ph, (1, 0), (3.0, 0.5, 1.0), (1.0, 1.0))];
    let ground = super::GroundLight::from_layers(&crowns);
    let caught: f64 = passing(&crowns)[..crowns.len()].iter().map(|g| g[0]).sum();
    close(caught + ground.mean((1.0, 0.0)), 1.0);
    assert!(ground.mean((0.5, 0.0)) < ground.mean((1.0, 0.5)));
}

#[test]
fn equal_leaf_areas_with_different_absorptance_use_the_light_each_crown_intercepts() {
    let ph = Physics::default();
    let upper = Layer::new(&ph, (0, 0), (4.0, 1.0, 1.0), (1.0, 1.0));
    let lower = Layer::new(&ph, (1, 0), (2.0, 1.0, 1.0), (1.0, 1.0));
    let absorptance = [0.25, 0.75];
    let mut stand = crate::contract::Stand::default();
    let cover = super::Cover::default();
    super::shade(&cover, &ph, &[upper, lower], |layer, intercepted, _, _| {
        stand.intercept(intercepted, absorptance[layer.slot]);
    });
    let reached_lower = (-1.0_f64).exp();
    let absorbed = (1.0 - reached_lower) * (absorptance[0] + reached_lower * absorptance[1]);
    close(stand.caught, 1.0 - (-2.0_f64).exp());
    close(stand.absorbed, absorbed);
    close(stand.absorb(), absorbed / stand.caught);
    assert!(stand.absorb() < 0.5);
}
