//! The end of a record's month (laws.md 3b): the dead are no longer held, and what is left of its one pot makes its
//! young grow and its adults bear.

use super::month::{Lived, One};
use crate::fauna::{self, Growth, Members};
use crate::life::{kin, Books, Parts, Situated, Young, CARE_RANGE};
use crate::rng::Rng;
use crate::World;

/// The dead are no longer held: what a body with no members holds goes to the remains, and the young that died leave the
/// list (their months of birth in `lost`), with their bodies, fuel gains and `ones`.
pub(super) fn bury(p: &Parts, g: &mut Situated, (ones, gained): (&mut Vec<One>, &mut Vec<f64>), out: &mut Lived, b: &mut Books<0>) {
    let sub = fauna::sub(p);
    if g.adults.n <= 0.0 {
        g.adults.empty(|q, m| b.dead[sub[q]] += m);
    }
    for k in (0..g.young.len()).rev() {
        if g.young[k].held.n <= 0.0 {
            g.young[k].held.empty(|q, m| b.dead[sub[q]] += m);
            out.lost.push(g.young.remove(k).born);
            ones.remove(k + 1);
            gained.remove(k + 1);
        }
    }
}

/// The record grows from one pot (`Growth`): each body puts aside of its surplus, the young grow by what the pot gives
/// each, those grown join the adults or, by the chance `Physics::leave_share`, leave; the adults build their unborn and
/// bear; what is left fills the stores of all by the same part.
pub(super) fn grow(
    w: &World,
    growth: &Growth,
    g: &mut Situated,
    (ones, gained, spared): (&[One], &[f64], f64),
    liquid: &mut f64,
    (out, r, b): (&mut Lived, &mut Rng, &mut Books<0>),
) {
    let mut pot = growth.pot(spared);
    growth.put_aside(&mut g.adults, gained[0], &mut pot);
    g.young.iter_mut().zip(&gained[1..]).for_each(|(y, &gained)| growth.put_aside(&mut y.held, gained, &mut pot));
    let mut wanted: f64 = g.young.iter().zip(&ones[1..]).map(|(y, one)| growth.wants(&y.held, &one.body)).sum();
    for (y, one) in g.young.iter_mut().zip(&ones[1..]) {
        let Some(before) = growth.raise(&mut y.held, &one.body, &mut wanted, &mut pot, b) else { continue };
        let grown = growth.mature(&mut y.held, before, r);
        if grown.n <= 0.0 {
            continue;
        }
        out.grown.push(y.born);
        if r.f64() < w.cfg.phys.leave_share {
            let (from, root, genes, at) = (g.id, g.root, g.genes, g.at);
            let care = kin::mutate(&g.care, &CARE_RANGE, w.cfg.phys.mut_size, r);
            out.left.push(Situated { from, root, genes, care, at, adults: grown, ..Situated::default() });
        } else {
            g.adults.add(&grown);
        }
    }
    g.young.retain(|y| y.held.n > 0.0);
    let mut newborns = growth.bear(&mut g.adults, (&ones[0].body, 1.0), &mut pot, b);
    out.born = newborns.n as u32;
    let born = w.month();
    for _ in 0..out.born {
        g.young.push(Young { held: newborns.take(1.0), born });
    }
    let mut all: Vec<&mut Members> = std::iter::once(&mut g.adults).chain(g.young.iter_mut().map(|y| &mut y.held)).collect();
    growth.put_back(&mut [&mut all[..]], pot, liquid, r, b);
}
