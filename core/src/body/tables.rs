//! What a month's plans share (laws.md 3b), each found when first asked and kept for the month, as `contract::Ways`
//! keeps its ways: of a cell, the land cells within a day's walk of it; of a kind (its genes and starting kind) and a
//! cell, the cells a walk from there may look at and what a grown body of that kind gets there of the stocks as the month
//! finds them. A record judges a place for a grown body of its kind, whatever its own members weigh.

use super::outing::diet;
use super::second::unpaid;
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
    walks: Vec<OnceLock<Vec<usize>>>,
    places: Vec<OnceLock<Vec<(u32, f64)>>>,
    top: Top,
}

/// The most a second of work gets a kind in any cell, J: in all on the diet by all the energy, and on the diet by body
/// matter its body matter and in all; and its fastest walk, m/s.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct Top {
    pub(super) all: f64,
    pub(super) matter: f64,
    pub(super) matter_all: f64,
    pub(super) speed: f64,
}

impl Top {
    /// The most with what is found where a second of work gets `gets` and one walks at `speed`.
    pub(super) fn with(self, gets: &fauna::Lone, speed: f64) -> Top {
        Top {
            all: self.all.max(gets.all.fuel + gets.all.matter),
            matter: self.matter.max(gets.matter.matter),
            matter_all: self.matter_all.max(gets.matter.fuel + gets.matter.matter),
            speed: self.speed.max(speed),
        }
    }
}

/// The tables of a month: the gut of life and the molar masses of what a member holds, the farthest a day's walk of any
/// record goes, m, and by cell and kind what is found.
pub(super) struct Tables {
    pub(super) gut: Gut,
    pub(super) mm: [f64; NF],
    limit: f64,
    ways: Vec<OnceLock<Vec<(u32, f64)>>>,
    kinds: Vec<Kind>,
}

impl Tables {
    /// No table found yet, for the kinds of `records`, life of parts `p`; the days' walks are set by `walk_at_most`.
    pub(super) fn new<'a>(w: &World, p: &Parts, records: impl Iterator<Item = &'a Situated>) -> Tables {
        let n = w.mesh.cells().n();
        let mut kinds: Vec<Kind> = Vec::new();
        for g in records {
            if !kinds.iter().any(|k| k.genes == g.genes && k.root == g.root) {
                let (found, walks) = ((0..n).map(|_| OnceLock::new()).collect(), (0..n).map(|_| OnceLock::new()).collect());
                let places = (0..n).map(|_| OnceLock::new()).collect();
                kinds.push(Kind { genes: g.genes, root: g.root, found, walks, places, top: Top::default() });
            }
        }
        let (gut, mm) = (Gut::of(&w.chem, p, &w.cfg.phys), fauna::mm(&w.chem, p));
        Tables { gut, mm, limit: 0.0, ways: (0..n).map(|_| OnceLock::new()).collect(), kinds }
    }

    /// The farthest a day's walk of any record goes, m, before any way is asked for.
    pub(super) fn walk_at_most(&mut self, limit: f64) {
        self.limit = limit;
    }

    /// The place among the kinds of the kind of record `g`.
    pub(super) fn kind(&self, g: &Situated) -> usize {
        self.kinds.iter().position(|k| k.genes == g.genes && k.root == g.root).expect("the kind of a record of the month")
    }

    /// The land cells within a day's walk of cell `i` with their ways, m (`contract::ways_within`).
    pub(super) fn ways(&self, w: &World, i: usize) -> &[(u32, f64)] {
        self.ways[i].get_or_init(|| contract::ways_within(w, i, self.limit))
    }

    /// The cells a walk of a month from cell `i` of one of kind `k` may look at (`fauna::within`).
    pub(super) fn walks(&self, w: &World, k: usize, i: usize) -> &[usize] {
        self.kinds[k].walks[i].get_or_init(|| fauna::within(w, i, &self.kinds[k].genes))
    }

    /// Of the cells within a day's walk of cell `i` (`ways`), those that can ever be a second place of a day from there for
    /// one of kind `k`: where a whole working day of the diet by body matter pays the walk (`second::unpaid`).
    pub(super) fn places(&self, w: &World, p: &Parts, k: usize, i: usize) -> &[(u32, f64)] {
        self.kinds[k].places[i].get_or_init(|| {
            let pays = |&&(c, metres): &&(u32, f64)| {
                let there = self.there(w, p, k, c as usize);
                !unpaid(&there.body, metres, diet(&there.gets.matter), there.body.busy)
            };
            self.ways(w, i).iter().filter(pays).copied().collect()
        })
    }

    /// The most (`Top`) of each kind over the cells `seen`.
    pub(super) fn bound(&mut self, w: &World, p: &Parts, seen: &[u32]) {
        for k in 0..self.kinds.len() {
            let here = crate::par::map_n(seen.len(), crate::par::UNCOUNTED, |j| {
                let there = self.there(w, p, k, seen[j] as usize);
                Top::default().with(&there.gets, there.body.speed)
            });
            let most = |a: Top, b: Top| Top {
                all: a.all.max(b.all),
                matter: a.matter.max(b.matter),
                matter_all: a.matter_all.max(b.matter_all),
                speed: a.speed.max(b.speed),
            };
            self.kinds[k].top = here.into_iter().fold(Top::default(), most);
        }
    }

    /// (`bound`) of kind `k`.
    pub(super) fn top(&self, k: usize) -> Top {
        self.kinds[k].top
    }

    /// What a grown body of kind `k` finds in cell `c`.
    pub(super) fn there(&self, w: &World, p: &Parts, k: usize, c: usize) -> &There {
        let kind = &self.kinds[k];
        kind.found[c].get_or_init(|| {
            let body = self.grown(w, p, (&kind.genes, kind.root), c);
            There { body, gets: fauna::lone(w, c, &self.gut, &body, &[]) }
        })
    }

    /// A grown body of the kind of genes `genes` and starting kind `root`, of its own adult mass, on the ground of cell `c`.
    pub(super) fn grown(&self, w: &World, p: &Parts, (genes, root): (&[f32; NG], u32), c: usize) -> Body {
        let kind = fauna::Kind { genes: *genes, root, rates: fauna::Rates::situated(&w.cfg.phys) };
        let one = Members::made(1.0, (fauna::adult(genes), 0.0), &self.mm);
        fauna::body(w, p, &kind, (&one, &self.mm), contract::place(w, c).t, (self.gut.per_wall(), 0.0, 0.0))
    }
}
