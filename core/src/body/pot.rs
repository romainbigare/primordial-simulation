//! The sharing of a pot (laws.md 3b): what was taken in the month goes so that each body that gets any is left with the
//! same days of life over its weight, what it holds and gets over what it must burn times what it weighs to who shares.

/// The share f_i of `total` each body gets, of the bodies that must burn `need`, hold `store` (all in one unit, the
/// energy of what would pay it) and weigh `weight`: f_i = max(0, level × weight_i × need_i − store_i), the level such
/// that the shares add to `total`. So those that hold more days over their weight than the level get none, and one of
/// weight 0 gets none. Exact: the bodies are taken from the one with the fewest days up until the level of those taken
/// is no more than the days of the next.
pub(super) fn shares(need: &[f64], store: &[f64], weight: &[f64], total: f64) -> Vec<f64> {
    let mut out = vec![0.0; need.len()];
    if total <= 0.0 {
        return out;
    }
    let want: Vec<f64> = need.iter().zip(weight).map(|(n, w)| n * w).collect();
    let mut order: Vec<usize> = (0..need.len()).filter(|&i| want[i] > 0.0).collect();
    order.sort_by(|&a, &b| (store[a] / want[a]).total_cmp(&(store[b] / want[b])));
    let (mut needs, mut held, mut level, mut taken) = (0.0, 0.0, 0.0, 0);
    for &i in &order {
        if taken > 0 && level <= store[i] / want[i] {
            break;
        }
        (needs, held, taken) = (needs + want[i], held + store[i], taken + 1);
        level = (total + held) / needs;
    }
    order[..taken].iter().for_each(|&i| out[i] = (level * want[i] - store[i]).max(0.0));
    out
}

#[cfg(test)]
mod tests {
    use super::shares;

    const NEED: [f64; 3] = [10.0, 4.0, 2.0];
    const STORE: [f64; 3] = [5.0, 12.0, 0.0];

    /// The days of life each is left with over its weight `w`, after the shares `f`.
    fn days(w: [f64; 3], f: &[f64]) -> [f64; 3] {
        std::array::from_fn(|i| (STORE[i] + f[i]) / (NEED[i] * w[i]))
    }

    #[test]
    fn who_gets_any_is_left_with_the_same_days_and_the_richest_gets_none_of_a_short_pot() {
        for total in [100.0, 40.0] {
            let f = shares(&NEED, &STORE, &[1.0; 3], total);
            assert!(f.iter().all(|&x| x > 0.0), "{f:?}");
            assert!((f.iter().sum::<f64>() - total).abs() <= 1e-12 * total);
            let d = days([1.0; 3], &f);
            assert!(d.iter().all(|x| (x - d[0]).abs() <= 1e-12), "{d:?}");
        }
        let f = shares(&NEED, &STORE, &[1.0; 3], 3.0);
        assert_eq!(f[1], 0.0, "the richest got some of a short pot: {f:?}");
        assert!((f.iter().sum::<f64>() - 3.0).abs() <= 1e-12);
        let d = days([1.0; 3], &f);
        assert!((d[0] - d[2]).abs() <= 1e-12 && d[1] > d[0], "{d:?}");
        assert_eq!(shares(&NEED, &STORE, &[1.0; 3], 0.0), [0.0; 3]);
    }

    #[test]
    fn days_are_equal_over_the_weight_and_weight_none_gets_none() {
        let weight = [1.0, 2.0, 0.5];
        let f = shares(&NEED, &STORE, &weight, 100.0);
        assert!((f.iter().sum::<f64>() - 100.0).abs() <= 1e-10);
        let d = days(weight, &f);
        assert!(f.iter().all(|&x| x > 0.0) && d.iter().all(|x| (x - d[0]).abs() <= 1e-12), "{f:?} {d:?}");
        let f = shares(&NEED, &STORE, &[1.0, 1.0, 0.0], 40.0);
        assert!(f[2] == 0.0 && (f[0] + f[1] - 40.0).abs() <= 1e-12, "{f:?}");
    }
}
