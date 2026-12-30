//! What a month's plans share (laws.md 3b), each found when first asked and kept for the month, as `contract::Ways`
//! keeps its ways: of a cell, the land cells within a day's walk of it; of a kind (its genes and starting kind) and a
//! cell, what a grown body of that kind gets there of the stocks as the month finds them. A record judges a place for a
//! grown body of its kind, whatever its own members weigh.

use crate::contract;
use crate::fauna::{self, Body, Gut, Members, NF, NG};
use crate::life::{Parts, Situated};
use crate::World;
use std::sync::OnceLock;

/// What a grown body of a kind finds in a cell: itself there, and what a second of its work there gets (`fauna::lone`).
pub(super) struct There {
    pub(super) body: Body,
    pub(super) gets: fauna::Lone,
}

struct Kind {
    genes: [f32; NG],
    root: u32,
    found: Vec<OnceLock<There>>,
    top: (f64, f64),
}

/// The tables of a month: the farthest a day's walk of any record goes, m, and by cell and kind what is found.
pub(super) struct Tables {
    limit: f64,
    ways: Vec<OnceLock<Vec<(u32, f64)>>>,
    kinds: Vec<Kind>,
}

impl Tables {
    /// No table found yet, for days' walks of at most `limit` m and the kinds of `records`.
    pub(super) fn new<'a>(w: &World, limit: f64, records: impl Iterator<Item = &'a Situated>) -> Tables {
        let n = w.mesh.cells().n();
        let mut kinds: Vec<Kind> = Vec::new();
        for g in records {
            if !kinds.iter().any(|k| k.genes == g.genes && k.root == g.root) {
                let found = (0..n).map(|_| OnceLock::new()).collect();
                kinds.push(Kind { genes: g.genes, root: g.root, found, top: (0.0, 0.0) });
            }
        }
        Tables { limit, ways: (0..n).map(|_| OnceLock::new()).collect(), kinds }
    }

    /// The place among the kinds of the kind of record `g`.
    pub(super) fn kind(&self, g: &Situated) -> usize {
        self.kinds.iter().position(|k| k.genes == g.genes && k.root == g.root).expect("the kind of a record of the month")
    }

    /// The land cells within a day's walk of cell `i` with their ways, m (`contract::ways_within`).
    pub(super) fn ways(&self, w: &World, i: usize) -> &[(u32, f64)] {
        self.ways[i].get_or_init(|| {
            let mut ways = contract::ways_within(w, i, self.limit);
            ways.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
            ways
        })
    }

    /// The most a second of work gets any kind in any of the cells `seen`, J, and its fastest walk there, m/s.
    pub(super) fn bound(&mut self, w: &World, p: &Parts, seen: &[u32]) {
        for k in 0..self.kinds.len() {
            let here = crate::par::map_n(seen.len(), crate::par::UNCOUNTED, |j| {
                let there = self.there(w, p, k, seen[j] as usize);
                (there.gets.e, there.body.speed)
            });
            self.kinds[k].top = here.into_iter().fold((0.0, 0.0), |a, b| (a.0.max(b.0), a.1.max(b.1)));
        }
    }

    /// (`bound`) of kind `k`.
    pub(super) fn top(&self, k: usize) -> (f64, f64) {
        self.kinds[k].top
    }

    /// What a grown body of kind `k` finds in cell `c`.
    pub(super) fn there(&self, w: &World, p: &Parts, k: usize, c: usize) -> &There {
        let kind = &self.kinds[k];
        kind.found[c].get_or_init(|| {
            let (body, gut) = (grown(w, p, (&kind.genes, kind.root), c), Gut::of(&w.chem, p, &w.cfg.phys));
            There { body, gets: fauna::lone(w, c, &gut, &body, &[]) }
        })
    }
}

/// A grown body of the kind of genes `genes` and starting kind `root`, of its own adult mass, on the ground of cell `c`.
pub(super) fn grown(w: &World, p: &Parts, (genes, root): (&[f32; NG], u32), c: usize) -> Body {
    let (mm, gut): ([f64; NF], Gut) = (fauna::mm(&w.chem, p), Gut::of(&w.chem, p, &w.cfg.phys));
    let kind = fauna::Kind { genes: *genes, root, rates: fauna::Rates::situated(&w.cfg.phys) };
    let one = Members::made(1.0, (fauna::adult(genes), 0.0), &mm);
    fauna::body(w, p, &kind, (&one, &mm), contract::place(w, c).t, (gut.per_wall(), 0.0, 0.0))
}
