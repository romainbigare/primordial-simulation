//! The sharing of a record's pot (laws.md 3b): what was taken in the month goes so that each body that gets any is left
//! with the same days of life, what it holds and gets over what it must burn.

/// The share f_i of `total` each body gets, of the bodies that must burn `need` and hold `store` (all in one unit, the
/// energy of what would pay it): f_i = max(0, level × need_i − store_i), the level such that the shares add to `total`.
/// So those that hold more days than the level get none. Exact: the bodies are taken from the one with the fewest days
/// up until the level of those taken is no more than the days of the next.
pub(super) fn shares(need: &[f64], store: &[f64], total: f64) -> Vec<f64> {
    let mut out = vec![0.0; need.len()];
    if total <= 0.0 {
        return out;
    }
    let mut order: Vec<usize> = (0..need.len()).filter(|&i| need[i] > 0.0).collect();
    order.sort_by(|&a, &b| (store[a] / need[a]).total_cmp(&(store[b] / need[b])));
    let (mut needs, mut held, mut level, mut taken) = (0.0, 0.0, 0.0, 0);
    for &i in &order {
        if taken > 0 && level <= store[i] / need[i] {
            break;
        }
        (needs, held, taken) = (needs + need[i], held + store[i], taken + 1);
        level = (total + held) / needs;
    }
    order[..taken].iter().for_each(|&i| out[i] = (level * need[i] - store[i]).max(0.0));
    out
}

#[cfg(test)]
mod tests {
    use super::shares;

    #[test]
    fn who_gets_any_is_left_with_the_same_days_and_the_richest_gets_none_of_a_short_pot() {
        let (need, store) = ([10.0, 4.0, 2.0], [5.0, 12.0, 0.0]);
        let days = |f: &[f64]| -> Vec<f64> { (0..3).map(|i| (store[i] + f[i]) / need[i]).collect() };
        for total in [100.0, 40.0] {
            let f = shares(&need, &store, total);
            assert!(f.iter().all(|&x| x > 0.0), "{f:?}");
            assert!((f.iter().sum::<f64>() - total).abs() <= 1e-12 * total);
            assert!(days(&f).iter().all(|d| (d - days(&f)[0]).abs() <= 1e-12), "{:?}", days(&f));
        }
        let f = shares(&need, &store, 3.0);
        assert_eq!(f[1], 0.0, "the richest got some of a short pot: {f:?}");
        assert!((f.iter().sum::<f64>() - 3.0).abs() <= 1e-12);
        let d = days(&f);
        assert!((d[0] - d[2]).abs() <= 1e-12 && d[1] > d[0], "{d:?}");
        assert_eq!(shares(&need, &store, 0.0), [0.0; 3]);
    }
}
