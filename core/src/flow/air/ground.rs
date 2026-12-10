//! What the ground under each air node gives it over a step (`Ground`): its cells' one law summed per node, and the
//! air's day under it (`Ground::gives`).

use super::rain::Wet;
use super::soak::Soak;
use super::step::Active;

/// Instructions of a multiply-add of `Ground::gives_of`, its products unrolled (`par::pays`).
const GIVE_WORK: usize = 7;
/// Instructions of a multiply-add of `Ground::gives_any`, its products in a loop (`par::pays`).
const GIVE_ANY_WORK: usize = 17;

/// What the ground under each air node gives it over a step, as its cells' one law (`cells::Response::ground`): per
/// node and output (what its air gains, J, then what evaporates of each active gas, mol, `[j * (1 + nx) + o]`) its
/// value at the air of the step's start (`t0`, K, per node; `x0`, mol, `[y * na + j]` per active gas), and per node
/// its cells' slopes with the air of each node they see, entries `at[j]..at[j + 1]`, node `near[e]`, slope of output
/// `o` with that node's temperature (`v` 0) or gas `y` (`v` 1 + y) at `slope[e * (1 + nx)² + o * (1 + nx) + v]`; and
/// where it rains (`Wet`).
pub(super) struct Ground {
    nx: usize,
    pub(super) base: Vec<f64>,
    pub(super) at: Vec<usize>,
    pub(super) near: Vec<u32>,
    pub(super) slope: Vec<f64>,
    t0: Vec<f64>,
    x0: Vec<f64>,
    pub(super) wet: Wet,
    pub(super) soaks: Vec<Soak>,
}

impl Ground {
    pub(super) fn new(na: usize, nx: usize, (t0, x0): (Vec<f64>, Vec<f64>), wet: Wet) -> Ground {
        Ground { nx, base: vec![0.0; na * (1 + nx)], at: vec![0], near: Vec::new(), slope: Vec::new(), t0, x0, wet, soaks: Vec::new() }
    }
    /// Where its rain falls.
    pub(super) fn wet(&self) -> &Wet {
        &self.wet
    }
    /// How far the air `t` (per node, K) and `x` (per gas of the air and node, `[gi * na + j]`, mol) of `act` is from the
    /// air of the step's start, per node its temperature then each active gas (`[q * (1 + nx) + v]`, as `gives` reads it).
    pub(super) fn moved(&self, act: &[Active], (t, x): (&[f64], &[f64])) -> Vec<f64> {
        let (outs, na) = (1 + self.nx, t.len());
        let mut d = vec![0.0; na * outs];
        for (q, dq) in d.chunks_exact_mut(outs).enumerate() {
            dq[0] = t[q] - self.t0[q];
            act.iter().enumerate().for_each(|(y, ac)| dq[1 + y] = x[ac.gi * na + q] - self.x0[y * na + q]);
        }
        d
    }
    /// What each node gets over the whole step under the air that is `d` from the step's start (`moved`), into `got`
    /// (`[j * (1 + nx) + o]`): per node, on the pool where it pays.
    pub(super) fn gives(&self, d: &[f64], got: &mut [f64]) {
        match 1 + self.nx {
            1 => self.gives_of::<1>(d, got),
            2 => self.gives_of::<2>(d, got),
            3 => self.gives_of::<3>(d, got),
            4 => self.gives_of::<4>(d, got),
            n => self.gives_any(n, d, got),
        }
    }
    /// What the other threads could take of `gives` (`par::shareable`), at `cost` instructions a multiply-add of `n`
    /// outputs per node.
    fn shareable(&self, n: usize, cost: usize) -> usize {
        crate::par::shareable(self.at.windows(2).map(|e| (e[1] - e[0]) * n * n * cost))
    }
    /// `gives` for `N` outputs per node (`1 + nx`): each node's slopes with each node it sees, and that node's air, are
    /// arrays of a size fixed at compile time, so the sums unroll (a third of the instructions of `gives_any`).
    fn gives_of<const N: usize>(&self, d: &[f64], got: &mut [f64]) {
        crate::par::rows(
            got,
            N,
            self.shareable(N, GIVE_WORK),
            || (),
            |_, j, row| {
                row.copy_from_slice(&self.base[j * N..j * N + N]);
                let (near, slope) = (&self.near[self.at[j]..self.at[j + 1]], &self.slope[self.at[j] * N * N..self.at[j + 1] * N * N]);
                for (&q, by) in near.iter().zip(slope.chunks_exact(N * N)) {
                    let dq: &[f64; N] = d[q as usize * N..q as usize * N + N].try_into().expect("N numbers");
                    for (g, s) in row.iter_mut().zip(by.chunks_exact(N)) {
                        let s: &[f64; N] = s.try_into().expect("N numbers");
                        *g += s[0] * dq[0] + (1..N).map(|v| s[v] * dq[v]).sum::<f64>();
                    }
                }
            },
        );
    }
    /// `gives` for `n` outputs per node, any count, the sums in the same order.
    fn gives_any(&self, n: usize, d: &[f64], got: &mut [f64]) {
        crate::par::rows(
            got,
            n,
            self.shareable(n, GIVE_ANY_WORK),
            || (),
            |_, j, row| {
                row.copy_from_slice(&self.base[j * n..j * n + n]);
                for e in self.at[j]..self.at[j + 1] {
                    let (q, r) = (self.near[e] as usize * n, e * n * n);
                    for (g, o) in row.iter_mut().zip(0..n) {
                        let r = r + o * n;
                        *g += self.slope[r] * d[q] + (1..n).map(|v| self.slope[r + v] * d[q + v]).sum::<f64>();
                    }
                }
            },
        );
    }
}

/// What each node's ground gives it over the step under the air `t`, K, and `x` (`Ground::gives`): per node its heat,
/// then each active gas, `[j * (1 + nx) + o]`.
pub(super) fn given(ground: &Ground, act: &[Active], (t, x): (&[f64], &[f64])) -> Vec<f64> {
    let (mut got, d) = (vec![0.0; t.len() * (1 + act.len())], ground.moved(act, (t, x)));
    ground.gives(&d, &mut got);
    got
}
