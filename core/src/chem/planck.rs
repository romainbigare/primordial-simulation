//! The power of a body's heat radiation in each band of it (`Chemistry::heat_spans`), by Planck's law, as a table by
//! temperature (`table`), read by `Chemistry::heat_power` and `Chemistry::heat_shares`.

use super::HEAT_BANDS;
use crate::units::C2;
use std::f64::consts::PI;

/// The table holds whole K from 0 to this; a body warmer takes the shares at it.
pub(super) const TABLE_K: usize = 2000;
/// Terms of the series of `below`: past 40 they change nothing a double holds where a span's edge is not far beyond
/// the peak.
const TERMS: usize = 40;

/// What a band holds at a temperature: its power per σ, K⁴ (its share of the body's radiation times T⁴), and the
/// slope of that with T, K³.
pub(super) type Power = [f64; 2];

/// The cubic of a band's power between two whole K, in the K past the lower one: its coefficients, lowest first.
pub(super) type Cubic = [f64; 4];

/// The share of a black body's radiation at `t` K at wavelengths below `um` µm: (15/π⁴) Σ e^(−nx)/n (x³ + 3x²/n +
/// 6x/n² + 6/n³), x = `C2` / (λ t) (the series of Planck's law, as in Siegel and Howell's tables): 0 below no
/// wavelength, 1 below all.
fn below(um: f64, t: f64) -> f64 {
    let x = C2 / (um * 1e-6 * t.max(f64::MIN_POSITIVE));
    let share: f64 = (1..=TERMS)
        .map(|n| {
            let n = n as f64;
            (-n * x).exp() / n * (x * x * x + 3.0 * x * x / n + 6.0 * x / (n * n) + 6.0 / (n * n * n))
        })
        .sum::<f64>()
        * 15.0
        / PI.powi(4);
    share.clamp(0.0, 1.0)
}

/// The slope of `below` with `t`, per K: the series' terms fall by x³ e^(−nx) with x, whose sum is Planck's x³ / (e^x − 1),
/// and x falls as x / t with t.
fn below_slope(um: f64, t: f64) -> f64 {
    let x = C2 / (um * 1e-6 * t);
    15.0 / PI.powi(4) * x.powi(4) / (t * x.exp_m1())
}

/// The power of each band at each whole K from 0 to `TABLE_K`: each span's share (`below` its top less `below` its
/// bottom, the last band the rest, so they sum to 1 exactly; at 0 K all in the last band) times T⁴, with its slope.
fn nodes(spans: &[[f64; 2]; HEAT_BANDS - 1]) -> Vec<[Power; HEAT_BANDS]> {
    (0..=TABLE_K)
        .map(|k| {
            let t = k as f64;
            // Per band its share and the slope of that with T.
            let mut s = [[0.0; 2]; HEAT_BANDS];
            if t > 0.0 {
                for (b, sp) in spans.iter().enumerate() {
                    let share = below(sp[1], t) - below(sp[0], t);
                    s[b] = if share > 0.0 { [share, below_slope(sp[1], t) - below_slope(sp[0], t)] } else { [0.0; 2] };
                }
            }
            let rest = s[..HEAT_BANDS - 1].iter().fold([1.0, 0.0], |[x, dx], [y, dy]| [x - y, dx - dy]);
            s[HEAT_BANDS - 1] = rest;
            s.map(|[share, slope]| [share * t.powi(4), 4.0 * share * t.powi(3) + t.powi(4) * slope])
        })
        .collect()
}

/// The cubic of each band between each whole K from 0 to `TABLE_K` (`Cubic`, Hermite: through the band's power and its
/// slope at the two whole K, `nodes`), so a read is one entry. The last entry is the power at `TABLE_K` alone.
pub(super) fn table(spans: &[[f64; 2]; HEAT_BANDS - 1]) -> Vec<[Cubic; HEAT_BANDS]> {
    let nodes = nodes(spans);
    let between = |[p0, m0]: Power, [p1, m1]: Power| {
        let rise = p1 - p0;
        [p0, m0, 3.0 * rise - 2.0 * m0 - m1, m0 + m1 - 2.0 * rise]
    };
    let mut out: Vec<[Cubic; HEAT_BANDS]> = nodes.windows(2).map(|e| std::array::from_fn(|b| between(e[0][b], e[1][b]))).collect();
    out.push(nodes[TABLE_K].map(|[p, _]| [p, 0.0, 0.0, 0.0]));
    out
}

/// The power of band `b` at `t` K (`Power`) from `table`: the cubic of the whole K `t` lies in, which follows Planck's
/// law to a few parts in 1e9. A body warmer than the table's top keeps the share of its top.
#[inline]
pub(super) fn power(table: &[[Cubic; HEAT_BANDS]], t: f64, b: usize) -> Power {
    let t = t.max(0.0);
    if t >= TABLE_K as f64 {
        let share = table[TABLE_K][b][0] / (TABLE_K as f64).powi(4);
        return [share * t.powi(4), 4.0 * share * t.powi(3)];
    }
    let [c0, c1, c2, c3] = table[t as usize][b];
    let f = t.fract();
    [c0 + f * (c1 + f * (c2 + f * c3)), c1 + f * (2.0 * c2 + 3.0 * f * c3)]
}

#[cfg(test)]
mod tests {
    use super::{below, power, table, HEAT_BANDS, TABLE_K};

    /// Two bands (µm) and the rest, as a chemistry's spans.
    const SPANS: [[f64; 2]; HEAT_BANDS - 1] = [[8.0, 12.5], [12.5, 18.0]];

    /// Between its whole K the table's cubic follows Planck's law (`below`, found at the temperature itself) to a few
    /// parts in 1e8 of a band's power at the temperatures a world meets, its slope to a few parts in 1e6, the bands add
    /// to T⁴ and a body past the table's top keeps its shares.
    #[test]
    fn the_table_follows_planck_between_its_whole_kelvin() {
        let table = table(&SPANS);
        let exact = |t: f64, b: usize| {
            let share = |b: usize| (below(SPANS[b][1], t) - below(SPANS[b][0], t)).max(0.0);
            (if b < HEAT_BANDS - 1 { share(b) } else { 1.0 - share(0) - share(1) }) * t.powi(4)
        };
        for t in (0..300).map(|i| 150.0 + 0.371 * i as f64) {
            let mut all = 0.0;
            for b in 0..HEAT_BANDS {
                let [p, dp] = power(&table, t, b);
                let slope = (exact(t + 1e-3, b) - exact(t - 1e-3, b)) / 2e-3;
                assert!((p - exact(t, b)).abs() < 3e-8 * exact(t, b), "{t} K band {b}: {p} against {}", exact(t, b));
                assert!((dp - slope).abs() < 3e-6 * slope.abs(), "{t} K band {b}: slope {dp} against {slope}");
                all += p;
            }
            assert!((all - t.powi(4)).abs() < 1e-9 * t.powi(4), "{t} K: the bands add to {all}");
        }
        let top = TABLE_K as f64;
        for b in 0..HEAT_BANDS {
            let share = power(&table, top, b)[0] / top.powi(4);
            assert!((power(&table, 2.0 * top, b)[0] - share * (2.0 * top).powi(4)).abs() < 1e-9 * share * (2.0 * top).powi(4));
        }
    }
}
