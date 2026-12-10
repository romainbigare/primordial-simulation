//! An amount for each substance of a chemistry, with no limit on their number: up to `INLINE` substances lie in the
//! value itself, so the loops of a world of about that many substances allocate nothing.

use std::ops::{Deref, DerefMut};

/// The substances an amounts list holds without the heap (a world has about 25).
const INLINE: usize = 32;

/// An amount for each substance, mol or as the law that holds it says.
#[derive(Clone, Debug)]
pub struct Mols {
    len: usize,
    inline: [f64; INLINE],
    spill: Vec<f64>,
}

impl Mols {
    /// Nothing of each of `ns` substances.
    pub fn zero(ns: usize) -> Mols {
        Mols { len: ns, inline: [0.0; INLINE], spill: if ns > INLINE { vec![0.0; ns] } else { Vec::new() } }
    }

    /// `of(k)` for each substance `k` of `ns`.
    pub fn from_fn(ns: usize, mut of: impl FnMut(usize) -> f64) -> Mols {
        let mut m = Mols::zero(ns);
        m.iter_mut().enumerate().for_each(|(k, a)| *a = of(k));
        m
    }
}

impl Deref for Mols {
    type Target = [f64];
    #[inline]
    fn deref(&self) -> &[f64] {
        if self.len > INLINE {
            &self.spill
        } else {
            &self.inline[..self.len]
        }
    }
}

impl DerefMut for Mols {
    #[inline]
    fn deref_mut(&mut self) -> &mut [f64] {
        if self.len > INLINE {
            &mut self.spill
        } else {
            &mut self.inline[..self.len]
        }
    }
}

impl<'a> IntoIterator for &'a Mols {
    type Item = &'a f64;
    type IntoIter = std::slice::Iter<'a, f64>;
    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_holds_any_count() {
        for ns in [0, 5, INLINE, INLINE + 1, 200] {
            let mut m = Mols::from_fn(ns, |k| k as f64);
            m.iter_mut().for_each(|a| *a += 1.0);
            assert_eq!(m.len(), ns);
            assert!(m.iter().enumerate().all(|(k, &a)| a == k as f64 + 1.0));
        }
    }
}
