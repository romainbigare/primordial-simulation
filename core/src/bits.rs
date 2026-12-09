//! A set of substances as bits, with no limit on their number: the first 64 in one word, the rest in more words.

/// Bits per word.
const WORD: usize = u64::BITS as usize;

/// A set of substances, one bit each. A set of up to 64 substances holds no heap memory. Sets that are compared or held
/// together come from `empty` with the same count (`Default` is the empty set of at most 64).
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Bits {
    first: u64,
    more: Vec<u64>,
}

impl Bits {
    /// The empty set of a chemistry of `ns` substances.
    pub fn empty(ns: usize) -> Bits {
        Bits { first: 0, more: vec![0; ns.div_ceil(WORD).saturating_sub(1)] }
    }

    /// The words of a set of `ns` substances after its first: how many numbers `export` writes.
    pub fn extra_words(ns: usize) -> usize {
        ns.div_ceil(WORD).saturating_sub(1)
    }

    /// Substance `k` joins the set.
    #[inline]
    pub fn set(&mut self, k: usize) {
        match k / WORD {
            0 => self.first |= 1 << k,
            w => self.more[w - 1] |= 1 << (k % WORD),
        }
    }

    /// Is substance `k` in the set?
    #[inline]
    pub fn has(&self, k: usize) -> bool {
        let word = match k / WORD {
            0 => self.first,
            w => self.more[w - 1],
        };
        word >> (k % WORD) & 1 == 1
    }

    /// Is some substance of this set not in `other`?
    #[inline]
    pub fn lacks_any_of(&self, other: &Bits) -> bool {
        self.first & !other.first != 0 || self.more.iter().zip(&other.more).any(|(a, b)| a & !b != 0)
    }

    /// The set as a first word and the others written as the bits of numbers (a row of numbers that holds them).
    pub fn export(&self, out: &mut [f64]) -> f64 {
        out.iter_mut().zip(&self.more).for_each(|(o, &w)| *o = f64::from_bits(w));
        f64::from_bits(self.first)
    }

    /// The set `export` wrote, `extra` being the numbers after the first.
    pub fn import(first: f64, extra: &[f64]) -> Bits {
        Bits { first: first.to_bits(), more: extra.iter().map(|w| w.to_bits()).collect() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_set_holds_more_than_a_word() {
        let mut a = Bits::empty(130);
        [0, 63, 64, 129].iter().for_each(|&k| a.set(k));
        assert!([0, 63, 64, 129].iter().all(|&k| a.has(k)) && !a.has(1) && !a.has(65));
        let mut b = Bits::empty(130);
        b.set(0);
        assert!(a.lacks_any_of(&b) && !b.lacks_any_of(&a));
        let mut row = vec![0.0; Bits::extra_words(130)];
        let first = a.export(&mut row);
        assert_eq!(Bits::import(first, &row), a);
    }
}
