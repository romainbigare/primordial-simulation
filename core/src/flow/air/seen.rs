//! One air node's places for its rain (laws.md 1.5): the places that see it, the parts of its air over each that
//! saturate one after another as it moistens (`saturated`), what each would hold over its own saturation, and where
//! what the node rains lands (`Seen::landing`).

/// The standard number of equal moisture parts over a place.
pub(super) const MOIST_PARTS: usize = 4;
/// The reduced profile number of equal moisture parts over a place.
pub(super) const REDUCED_MOIST_PARTS: usize = 2;

/// The share of a body of air that is saturated, the cloud's share of its sky, where its mean amount is the ratio `r`
/// of what saturates it and its moistest air saturates at the ratio `r0` (Sundqvist et al. 1989): none below `r0`, all
/// at 1, 1 − √((1 − r) / (1 − r0)) between. It is the share past saturation of a spread of moisture as even as a
/// uniform one whose saturated part holds no more than saturates it (Tompkins 2005).
pub(super) fn saturated(r: f64, r0: f64) -> f64 {
    if r <= r0 {
        0.0
    } else if r >= 1.0 {
        1.0
    } else {
        1.0 - ((1.0 - r) / (1.0 - r0)).sqrt()
    }
}

/// The ratios to a place's saturation at which each of the `count` parts of the node's air over it saturates,
/// moistest first: `saturated` turned around at the middle of each part's share, 1 − (1 − `r0`)(1 − (k + ½) / parts)².
pub(super) fn parts(r0: f64, count: usize) -> Vec<f64> {
    (0..count).map(|k| 1.0 - (1.0 - r0) * (1.0 - (k as f64 + 0.5) / count as f64).powi(2)).collect()
}

/// One node's entries (`rain::Wet`): the places that see it, then the places only its drifting rain reaches (`cell`);
/// of the places that see it (the first `share.len()`) the share of the node's air over each, and per active gas the
/// node's saturation ratio (its amount over what saturates it at its mean ground) at which each place's air saturates
/// (`[y * len + e]`); the ratios, as shares of that, at which the parts of the air over a place saturate (`parts`); per
/// active gas the parts of those places in rising order of the ratio past which each rains, each `[ratio, Σ share so
/// far, Σ share × ratio so far]` (`Seen::new`); per place that sees it the share of what condenses over it that lands
/// there (`kept`); and per entry the share of what drifts that lands there (`drift`, summing to one).
#[derive(Clone)]
pub(super) struct Seen {
    pub(super) cell: Vec<u32>,
    share: Vec<f64>,
    ratio: Vec<f64>,
    parts: Vec<f64>,
    steps: Vec<[f64; 3]>,
    kept: Vec<f64>,
    drift: Vec<f64>,
}

impl Seen {
    /// From its places (those that see it first), the shares of those, per active gas their ratios, the parts of the
    /// air over each, what each keeps of what condenses over it, and what of the drift each entry gets; for a gas that
    /// cannot rain (`rains`) no entries in order (nothing reads them: `Pool::day` follows only nodes whose gas may
    /// condense), zeros.
    pub(super) fn new(
        cell: Vec<u32>,
        share: Vec<f64>,
        ratio: Vec<f64>,
        (rains, parts): (&[bool], &[f64]),
        (kept, drift): (Vec<f64>, Vec<f64>),
    ) -> Seen {
        let mut steps = vec![[0.0; 3]; ratio.len() * parts.len()];
        let mut order = Vec::new();
        let len = share.len();
        for (y, (by, &rain)) in ratio.chunks(len.max(1)).zip(rains).enumerate() {
            if rain {
                thresholds(by, &share, parts, &mut order, &mut steps[y * len * parts.len()..(y + 1) * len * parts.len()]);
            }
        }
        Seen { cell, share, ratio, parts: parts.to_vec(), steps, kept, drift }
    }
    /// Reuse the day's thresholds and sorting buffer, leaving the places and their geometry unchanged.
    pub(super) fn adjust(&mut self, base: &Seen, rains: &[bool], order: &mut Vec<(f64, f64)>, factor: impl Fn(usize, usize) -> f64) {
        let len = self.share.len();
        for (y, &rain) in rains.iter().enumerate() {
            let start = y * len;
            let mut changed = false;
            for e in 0..len {
                let next = base.ratio[start + e] * factor(y, e);
                changed |= self.ratio[start + e].to_bits() != next.to_bits();
                self.ratio[start + e] = next;
            }
            if !rain || !changed {
                continue;
            }
            let by = &self.ratio[start..start + len];
            thresholds(by, &self.share, &self.parts, order, &mut self.steps[y * len * self.parts.len()..(y + 1) * len * self.parts.len()]);
        }
    }
    /// The places that contribute to the saturation thresholds, in their order.
    pub(super) fn places(&self) -> &[u32] {
        &self.cell[..self.share.len()]
    }

    /// The entries of active gas `y` in rising order (`Seen::new`).
    pub(super) fn steps(&self, y: usize) -> &[[f64; 3]] {
        let len = self.share.len() * self.parts.len();
        &self.steps[y * len..(y + 1) * len]
    }
    /// The share of the node's sky its cloud of active gas `y` covers at its saturation ratio `r`: over each place the
    /// share of its air that is saturated (`saturated`, from the ratio its moistest part saturates at), by its share.
    pub(super) fn clouded(&self, y: usize, r: f64, r0: f64) -> f64 {
        let len = self.share.len();
        let all: f64 = self.share.iter().sum();
        (0..len).map(|e| self.share[e] * saturated(r / self.ratio[y * len + e], r0)).sum::<f64>() / all.max(f64::MIN_POSITIVE)
    }
    /// Where what it rains of active gas `y` at its saturation ratio `r` lands, each entry with its share of it: what
    /// condenses over each place (each part of the air over it, by its share, holds over its saturation what the node
    /// holds over the part's ratio) lands there by the share `kept` of it, and the rest drifts with the wind before it
    /// falls, over its entries by their share of the drift (`drift`, Smith and Barstad 2004): `each(entry, share)` for
    /// each entry that gets any, in order. Whether any condenses.
    pub(super) fn landing(&self, y: usize, r: f64, excess: &mut Vec<f64>, mut each: impl FnMut(usize, f64)) -> bool {
        let len = self.share.len();
        let over = |e: usize| {
            self.share[e] * self.parts.iter().map(|&u| (r - self.ratio[y * len + e] * u).max(0.0)).sum::<f64>() / self.parts.len() as f64
        };
        excess.clear();
        excess.extend((0..len).map(over));
        let all: f64 = excess.iter().copied().sum();
        if all <= 0.0 {
            return false;
        }
        let drift = (0..len).map(|e| (1.0 - self.kept[e]) * excess[e]).sum::<f64>() / all;
        let kept = |e: usize| if e < len { self.kept[e] * excess[e] / all } else { 0.0 };
        (0..self.cell.len()).map(|e| (e, kept(e) + drift * self.drift[e])).filter(|p| p.1 > 0.0).for_each(|(e, f)| each(e, f));
        true
    }
}

/// Sort one gas's thresholds and accumulate their shares in that order.
fn thresholds(by: &[f64], share: &[f64], parts: &[f64], order: &mut Vec<(f64, f64)>, steps: &mut [[f64; 3]]) {
    order.clear();
    order.extend(by.iter().zip(share).flat_map(|(&r, &a)| parts.iter().map(move |&u| (r * u, a / parts.len() as f64))));
    order.sort_unstable_by(|p, q| p.0.total_cmp(&q.0));
    let mut sum = [0.0; 2];
    for (step, &(r, a)) in steps.iter_mut().zip(order.iter()) {
        sum = [sum[0] + a, sum[1] + a * r];
        *step = [r, sum[0], sum[1]];
    }
}

#[cfg(test)]
mod tests {
    use super::{parts, saturated, Seen, MOIST_PARTS, REDUCED_MOIST_PARTS};

    /// Reused daily buffers give the same ratios, sorted thresholds and landing as a fresh table.
    #[test]
    fn reused_daily_thresholds_match_fresh_tables() {
        let shares = vec![0.2, 0.3, 0.5];
        let ratios = vec![0.8, 1.0, 1.2, 0.7, 1.1, 1.3];
        let rains = [true, false];
        let parts = [0.75, 0.9, 1.0];
        let kept = vec![0.7, 0.5, 0.9];
        let drift = vec![0.2, 0.3, 0.5];
        let base = Seen::new(vec![0, 1, 2], shares.clone(), ratios.clone(), (&rains, &parts), (kept.clone(), drift.clone()));
        let (mut reused, mut order) = (base.clone(), Vec::new());
        for factors in [[0.8, 1.0, 1.2], [0.8, 1.0, 1.2], [1.3, 0.9, 0.7], [1.0; 3]] {
            reused.adjust(&base, &rains, &mut order, |_, e| factors[e]);
            let updated = ratios.iter().enumerate().map(|(i, &r)| r * factors[i % 3]).collect();
            let fresh = Seen::new(vec![0, 1, 2], shares.clone(), updated, (&rains, &parts), (kept.clone(), drift.clone()));
            assert_eq!(reused.ratio, fresh.ratio);
            assert_eq!(reused.steps, fresh.steps);
            let (mut a, mut b) = (Vec::new(), Vec::new());
            assert_eq!(
                reused.landing(0, 1.0, &mut Vec::new(), |e, v| a.push((e, v))),
                fresh.landing(0, 1.0, &mut Vec::new(), |e, v| b.push((e, v)))
            );
            assert_eq!(a, b);
        }
    }

    /// Equal thresholds retain the same order and sums when the ratios do not change.
    #[test]
    fn unchanged_equal_thresholds_keep_their_order() {
        let base = Seen::new(vec![0, 1, 2], vec![0.2, 0.3, 0.5], vec![1.0; 3], (&[true], &[1.0, 1.0]), (vec![1.0; 3], vec![0.0; 3]));
        let mut adjusted = base.clone();
        let mut order = vec![(42.0, 42.0)];
        adjusted.adjust(&base, &[true], &mut order, |_, _| 1.0);
        assert_eq!(adjusted.steps, base.steps);
        assert_eq!(order, vec![(42.0, 42.0)]);
    }

    /// Opposite local slopes retain their separate saturation and landing shares in one vapour pool.
    #[test]
    fn local_thresholds_keep_rain_on_the_rising_side() {
        let seen = Seen::new(vec![0, 1], vec![0.5, 0.5], vec![1.0, 1.0], (&[true], &[1.0]), (vec![1.0; 2], vec![0.5; 2]));
        let mut local = seen.clone();
        local.adjust(&seen, &[true], &mut Vec::new(), |_, e| if e == 0 { 0.8 } else { 1.25 });
        let mut landed = Vec::new();
        assert!(local.landing(0, 1.0, &mut Vec::new(), |e, share| landed.push((e, share))));
        assert_eq!(landed, vec![(0, 1.0)]);
        assert_eq!(local.steps(0).len(), 2);
        assert!((local.steps(0)[0][0] - 0.8).abs() < 1e-12);
        assert!((local.steps(0)[1][0] - 1.25).abs() < 1e-12);
    }

    /// A node's rain lands whole: kept, it falls where it condenses; drifted, by the node's air over each place, so a
    /// place where nothing condenses gets its share too.
    #[test]
    fn a_nodes_rain_lands_where_it_condenses_and_drifts_by_its_air() {
        let (share, ratio, r) = (vec![0.2, 0.3, 0.5], vec![0.8, 0.9, 1.2], 1.0);
        let over = [0.2 * 0.2, 0.3 * 0.1, 0.0];
        for kept in [1.0, 0.0, 0.4] {
            let all: f64 = share.iter().sum();
            let seen = Seen::new(
                vec![0, 1, 2],
                share.clone(),
                ratio.clone(),
                (&[true], &[1.0]),
                (vec![kept; 3], share.iter().map(|a| a / all).collect()),
            );
            let mut land = Vec::new();
            seen.landing(0, r, &mut Vec::new(), |e, f| land.push((e, f)));
            let got = |e: usize| land.iter().find(|p| p.0 == e).map_or(0.0, |p| p.1);
            assert!((land.iter().map(|p| p.1).sum::<f64>() - 1.0).abs() < 1e-12, "kept {kept}: {land:?}");
            for e in 0..3 {
                let want = kept * over[e] / (over[0] + over[1]) + (1.0 - kept) * share[e];
                assert!((got(e) - want).abs() < 1e-12, "kept {kept}, place {e}: {} against {want}", got(e));
            }
        }
    }

    /// The cloud's share of the sky is none until the moistest air saturates, all at saturation, and grows between; the
    /// parts of the air saturate in the order of that share, one in each equal piece of it.
    #[test]
    fn the_cloud_covers_none_below_the_least_ratio_and_all_at_saturation() {
        let r0 = 0.7;
        assert_eq!((saturated(0.5, r0), saturated(r0, r0), saturated(1.0, r0), saturated(1.3, r0)), (0.0, 0.0, 1.0, 1.0));
        let b: Vec<f64> = (1..30).map(|i| saturated(r0 + (1.0 - r0) * i as f64 / 30.0, r0)).collect();
        assert!(b.windows(2).all(|p| p[1] > p[0]) && b[0] > 0.0 && b[28] < 1.0, "{b:?}");
        for count in [MOIST_PARTS, REDUCED_MOIST_PARTS] {
            for (k, &uk) in parts(r0, count).iter().enumerate() {
                let midpoint = (k as f64 + 0.5) / count as f64;
                assert!(r0 < uk && uk < 1.0 && (saturated(uk, r0) - midpoint).abs() < 1e-12, "part {k} at {uk}");
            }
        }
    }
}
