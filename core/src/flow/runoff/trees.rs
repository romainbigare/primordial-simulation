//! The key samples of the load (`Carriage`) by the trees their ways make: what is laid or carried in one tree changes
//! nothing in another, so blocks of whole trees are followed side by side (`load::carry`).

use super::NONE;

/// Fewest key samples of a block of trees, but for the last: some 50 µs of the load's pass.
const BLOCK_KEYS: usize = 512;

/// Blocks of whole trees (`Trees::of`): the key samples block by block, each block's in their order (`keys`); each key
/// sample's place in that list (`at`); where each block starts in it, and its end last (`starts`). A key sample whose
/// load crosses to another cell has a row there: `rows` counts those before each place of the list, and all last.
#[derive(Clone, Debug, Default)]
pub(super) struct Trees {
    pub(super) keys: Vec<u32>,
    pub(super) at: Vec<u32>,
    pub(super) starts: Vec<usize>,
    pub(super) rows: Vec<u32>,
}

impl Trees {
    /// The blocks of the key samples whose next key samples are `next` (`NONE` for an end), each after all those whose ways
    /// lead to it, and whose loads take the links `link` (`NONE` for none).
    pub(super) fn of(next: &[u32], link: &[u32]) -> Trees {
        let n = next.len();
        // Of each key sample the end of its way, and of each end how many ways lead to it.
        let mut end: Vec<u32> = (0..n as u32).collect();
        let mut size = vec![0usize; n];
        for q in (0..n).rev() {
            if next[q] != NONE {
                debug_assert!(next[q] as usize > q, "a key sample before one whose way leads to it");
                end[q] = end[next[q] as usize];
            }
            size[end[q] as usize] += 1;
        }
        // The trees in the order of their ends, a new block once the last holds `BLOCK_KEYS`: of each end its block.
        let (mut starts, mut held, mut all) = (vec![0], 0, 0);
        let mut block = vec![0u32; n];
        for (e, &keys) in size.iter().enumerate().filter(|x| *x.1 > 0) {
            if held >= BLOCK_KEYS {
                starts.push(all);
                held = 0;
            }
            block[e] = starts.len() as u32 - 1;
            (held, all) = (held + keys, all + keys);
        }
        let (mut fill, mut keys, mut at) = (starts.clone(), vec![0u32; n], vec![0u32; n]);
        for q in 0..n {
            let to = &mut fill[block[end[q] as usize] as usize];
            (keys[*to], at[q]) = (q as u32, *to as u32);
            *to += 1;
        }
        starts.push(n);
        let mut rows = vec![0; n + 1];
        keys.iter().enumerate().for_each(|(x, &q)| rows[x + 1] = rows[x] + u32::from(link[q as usize] != NONE));
        Trees { keys, at, starts, rows }
    }
}

#[cfg(test)]
mod tests {
    use super::{Trees, BLOCK_KEYS, NONE};

    /// Every key sample is in one block with all its way down, each block's in their order, and each block but the last
    /// holds `BLOCK_KEYS` at least.
    #[test]
    fn a_block_holds_whole_trees() {
        let n = 5000usize;
        // Ways that merge: each runs to a later key sample, some end.
        let next: Vec<u32> = (0..n).map(|q| if q % 7 == 0 || q + 90 >= n { NONE } else { (q + 1 + q * 31 % 89) as u32 }).collect();
        let link: Vec<u32> = (0..n).map(|q| if q % 3 == 0 { q as u32 } else { NONE }).collect();
        let t = Trees::of(&next, &link);
        let block_of = |q: usize| t.starts.partition_point(|&s| s <= t.at[q] as usize) - 1;
        assert!(t.keys.iter().enumerate().all(|(x, &q)| t.at[q as usize] as usize == x), "one place each");
        assert!((0..n).filter(|&q| next[q] != NONE).all(|q| block_of(q) == block_of(next[q] as usize)), "a way leaves its block");
        for (b, w) in t.starts.windows(2).enumerate() {
            assert!(t.keys[w[0]..w[1]].windows(2).all(|p| p[0] < p[1]), "block {b} out of order");
            assert!(w[1] == n || w[1] - w[0] >= BLOCK_KEYS, "block {b} of {}", w[1] - w[0]);
        }
        assert_eq!(t.rows[n] as usize, n.div_ceil(3), "a row for each link taken");
    }
}
