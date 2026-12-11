//! The moves of the pass and what each cell holds as it goes.

use crate::flow::{basin::gain, liquid::book, parts::Leaves, Scratch};
use crate::{
    space::network::NONE,
    store::{Class, LinkFlux},
    World,
};

/// The moves of the pass, each from a node of the class `class[0]` to one of `class[1]` (a cell to another, or the
/// boundary for outside to a cell): what crosses, a row of `kinds` (mol) then the heat (J).
pub(super) struct Crossings {
    pub(super) a: Vec<u32>,
    pub(super) b: Vec<u32>,
    pub(super) rows: Vec<f64>,
    pub(super) width: usize,
    pub(super) class: [Class; 2],
}

impl Crossings {
    pub(super) fn push(&mut self, from: u32, to: u32, row: impl Iterator<Item = (usize, f64)>, heat: f64) {
        let at = self.rows.len();
        self.rows.resize(at + self.width, 0.0);
        row.for_each(|(c, m)| self.rows[at + c] += m);
        self.rows[at + self.width - 1] = heat;
        self.a.push(from);
        self.b.push(to);
    }
    /// Its moves as columns: the mol of each kind over the links (`[c * links + l]`), then the heat.
    pub(super) fn columns(&self) -> Vec<f64> {
        let links = self.a.len();
        let mut col = vec![0.0; self.width * links];
        for (l, row) in self.rows.chunks_exact(self.width).enumerate() {
            row.iter().enumerate().for_each(|(c, &x)| col[c * links + l] = x);
        }
        col
    }
}

/// The moves `moves` of the kinds `kinds` booked through the store together, as one set of link fluxes
/// (`liquid::book`): a cell may give in one what it gets in another (a cell at the open edge gives over its level what
/// came in from the boundary), so each cell's sum is booked at once, never a part of it that would ask it for more than
/// it holds.
pub(super) fn book_all(w: &mut World, s: &mut Scratch, kinds: &[usize], moves: &[&Crossings]) {
    let ks: Vec<u16> = kinds.iter().map(|&k| k as u16).collect();
    let cols: Vec<Vec<f64>> = moves.iter().map(|x| x.columns()).collect();
    let fluxes: Vec<LinkFlux> = moves
        .iter()
        .zip(&cols)
        .filter(|(x, _)| !x.a.is_empty())
        .map(|(x, col)| {
            let at = (x.width - 1) * x.a.len();
            LinkFlux { class: x.class, a: &x.a, b: &x.b, ks: &ks, mol: &col[..at], heat: &col[at..] }
        })
        .collect();
    book(w, s, &fluxes, Leaves::Liquid);
}

/// What the liquid standing in ground node `i` gains by `row` mol of the liquids `liq` that come to it (`basin::gain`), m³.
pub(super) fn gains(s: &Scratch, liq: &[usize], i: usize, row: &[f64]) -> f64 {
    row.iter().zip(liq).map(|(m, &k)| m * gain(s, k, i)).sum()
}

/// Loose solids of the substances `sol` moved between ground nodes, each a link from a cell to another with its row
/// (mol of each, then the heat, J), booked through the store as the load is (`book_all`, its potential energy by the
/// height it leaves, `potential::apply`).
pub(in crate::flow) fn book_solids(w: &mut World, s: &mut Scratch, sol: &[usize], rows: &[(u32, u32, Vec<f64>)]) {
    let width = sol.len() + 1;
    let mut x = Crossings { a: Vec::new(), b: Vec::new(), rows: Vec::new(), width, class: [Class::Ground; 2] };
    for (from, to, row) in rows {
        x.push(*from, *to, row[..width - 1].iter().copied().enumerate(), row[width - 1]);
    }
    book_all(w, s, sol, &[&x]);
}

/// What each cell holds that may move as the pass goes (`basin::movable`: rows of the liquids then the heat; and the
/// volume, m³), what each cell's part of each body holds of it (`State::held`), m³, and what the pass sends into the samples'
/// ways: mol and kg at each sample (none where it does not follow them, `surface`).
pub(super) struct Held {
    pub(super) q: Vec<f64>,
    pub(super) vol: Vec<f64>,
    pub(super) width: usize,
    pub(super) part: Vec<Vec<f64>>,
    pub(super) into: Vec<[f64; 2]>,
}

impl Held {
    /// Cell `cell` gets `row` (the liquids' mol, then the heat; negative where it gives) and `vol` m³ of liquid, `part` of
    /// it its part of a body (`NONE` for none): what it holds, and what its part holds.
    pub(super) fn add(&mut self, (cell, part): (usize, u32), row: impl Iterator<Item = f64>, vol: f64) {
        row.enumerate().for_each(|(r, m)| self.q[cell * self.width + r] += m);
        self.vol[cell] += vol;
        if part != NONE {
            self.part[cell][part as usize] += vol;
        }
    }

    /// `[mol, kg]` sent into the ways at sample `k` (`into`), where the pass follows what runs (none over no time).
    pub(super) fn runs(&mut self, k: usize, [mol, kg]: [f64; 2]) {
        if let Some(into) = self.into.get_mut(k) {
            (into[0], into[1]) = (into[0] + mol, into[1] + kg);
        }
    }
}
