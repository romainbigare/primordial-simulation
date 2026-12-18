use super::*;

#[test]
fn a_costly_stem_group_builds_with_its_own_fuel_share() {
    // Equal fuel for a seedling with no stems and a group that needs four kg of stem per kg of body.
    let fuel = [0.5, 0.5, 0.0, 0.0];
    let ratios = [0.0, 4.0, 0.0, 0.0];
    let conversions =
        [MATTER, WALL, SPLIT_CURB, BURN_CURB].map(|q| Reaction::conversion(vec![(FUEL as u16, 3), (NP as u16, 1)], vec![(q as u16, 2)]));
    let costs = Costs {
        products: std::array::from_fn(|q| Product::new(&conversions[q], (q + 1) as f64, FUEL)),
        work: Work { burn: &conversions[0], units: 0.5, fuel: 1.5 },
        leaf_walls: 0.5,
        fuel: FUEL,
        substances: NP + 1,
    };
    let mut genes = [0.0; NG];
    genes[crate::cover::SPLIT_CURBS] = -1.0;
    genes[crate::cover::BURN_CURBS] = -1.0;
    let store = 0.5;
    let (body, stems) = costs.weights(&genes, &fuel, &ratios, store);
    let mixed_ratio: f64 = stems.iter().sum();
    let cost = |ratio| (costs.per_kg(&genes, ratio).fuel + store) * (1.0 + costs.leaf_walls + ratio);
    assert!(body[0] > body[1] && stems[0] < stems[1]);
    for (k, available) in fuel.into_iter().take(2).enumerate() {
        let spent = cost(ratios[k]) * body[k] / cost(mixed_ratio);
        assert!((spent - available).abs() < 1e-12, "group {k}: {spent} vs {available}");
    }
}

#[test]
fn splitting_a_group_preserves_the_body_and_stems_its_fuel_builds() {
    let costs = (2.0, 1.0);
    let whole = body_weights(costs, &[0.5, 0.5, 0.0, 0.0], &[0.0, 4.0, 0.0, 0.0]);
    let split = body_weights(costs, &[0.5, 0.125, 0.375, 0.0], &[0.0, 4.0, 4.0, 0.0]);
    let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-12, "{a} vs {b}");
    near(whole[0], split[0]);
    near(whole[1], split[1] + split[2]);
    near(whole[1] * 4.0, split[1] * 4.0 + split[2] * 4.0);
}
