//! Which new cell comes from which old one, and the only two ways a number held per cell goes over a cut: a state is
//! copied to each part, an amount is shared by weights so that the parts add up to the whole.

use crate::space::square::Square;
use crate::space::Mesh;

/// The cells of a cut: of each new cell the old one it lies in, and of each old one its parts, in order.
pub(crate) struct CutCells {
    pub parent: Vec<usize>,
    pub parts: Vec<Vec<usize>>,
}

impl CutCells {
    /// The cut of the cells of `map`, each of which lies inside one cell of `old`.
    pub(crate) fn of(old: &Mesh, map: &Square) -> CutCells {
        let unit = |l: &crate::space::tree::Leaf| [l.x + l.side() / 2, l.y + l.side() / 2];
        let parent: Vec<usize> = map.leaves().iter().map(|l| old.tree().cell_at(unit(l))).collect();
        let mut parts = vec![Vec::new(); old.cells().n()];
        parent.iter().enumerate().for_each(|(c, &p)| parts[p].push(c));
        CutCells { parent, parts }
    }

    /// The new cells.
    pub(crate) fn n(&self) -> usize {
        self.parent.len()
    }

    /// The part of old cell `i` with the most of the weight `w` (a new cell's each), the first of equals: what stands
    /// for the whole where a place is not known, and what takes the rest of a shared amount.
    pub(crate) fn heir(&self, i: usize, w: &[f64]) -> usize {
        self.parts[i].iter().copied().fold(self.parts[i][0], |best, c| if w[c] > w[best] { c } else { best })
    }

    /// The amount `v` of old cell `i` shared among its parts by their weights `w`, given to `put`: each part its share
    /// and the heir what is left, so they add up to `v`. A cell that stays whole keeps `v` to the last bit; where no
    /// part has any weight, the heir takes all.
    pub(crate) fn share_of(&self, i: usize, v: f64, w: &[f64], mut put: impl FnMut(usize, f64)) {
        let parts = &self.parts[i];
        let (heir, all) = (self.heir(i, w), parts.iter().map(|&c| w[c]).sum::<f64>());
        let mut left = v;
        for &c in parts.iter().filter(|&&c| c != heir) {
            let x = if all > 0.0 { v * (w[c] / all) } else { 0.0 };
            left -= x;
            put(c, x);
        }
        put(heir, left);
    }

    /// The amounts `old`, one per old cell, shared by the weights `w` (`share_of`); none stays none.
    pub(crate) fn share<T: Copy + Into<f64> + FromF64>(&self, old: &[T], w: &[f64]) -> Vec<T> {
        if old.is_empty() {
            return Vec::new();
        }
        let mut new = vec![T::from_f64(0.0); self.n()];
        old.iter().enumerate().for_each(|(i, &v)| self.share_of(i, v.into(), w, |c, x| new[c] = T::from_f64(x)));
        new
    }

    /// The states `old`, `per` of them a cell, each part's those of its old cell; none stays none.
    pub(crate) fn copy<T: Clone>(&self, old: &[T], per: usize) -> Vec<T> {
        if old.is_empty() {
            return Vec::new();
        }
        self.parent.iter().flat_map(|&i| old[i * per..(i + 1) * per].iter().cloned()).collect()
    }
}

/// A number an amount is held in.
pub(crate) trait FromF64 {
    fn from_f64(x: f64) -> Self;
}

impl FromF64 for f64 {
    fn from_f64(x: f64) -> f64 {
        x
    }
}

impl FromF64 for f32 {
    fn from_f64(x: f64) -> f32 {
        x as f32
    }
}
