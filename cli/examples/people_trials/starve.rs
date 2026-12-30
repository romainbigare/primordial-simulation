//! TRIAL BRANCH ONLY: a side log of every meal row of the trial body, month by month, for the question why its members
//! starve: what each group reached where it stood and near by. Written where the folder `STARVE_DIR` is set, one file a
//! seed and variant.
use super::food::{Genes, LABEL};
use pcore::fauna::trial::in_reach;
use pcore::fauna::{mm, FS};
use pcore::life::Parts;
use pcore::World;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufWriter, Write};

/// How far a group could walk to food it knows of, squares (8 km of squares 2 km wide).
const NEAR: f64 = 4.0;

/// What a member of one age group of a cell had in reach as the month started, J: in its cell, and by cell in those
/// near by.
struct InReach {
    own: f64,
    near: Vec<(usize, f64)>,
}

pub struct Starve {
    out: Option<BufWriter<File>>,
    month: u64,
    /// As the month starts: the ground of each cell, and the reach of each age group (cell, young) that holds members
    bounds: Vec<[f64; 4]>,
    reach: BTreeMap<(usize, bool), InReach>,
}

impl Starve {
    pub fn open(seed: u64, variant: &str) -> Starve {
        let out = std::env::var("STARVE_DIR").ok().filter(|_| variant == "people").map(|dir| {
            let file = File::create(format!("{dir}/starve_{seed}_{variant}.csv")).expect("the side log");
            let mut out = BufWriter::new(file);
            writeln!(out, "month,cell,young,members,in_cell,due,digested,spent,births,matured,own,near").expect("the side log");
            out
        });
        Starve { out, month: 0, bounds: Vec::new(), reach: BTreeMap::new() }
    }

    /// Note what is in reach, in the month `w` is about to run, of each group of the trial body at its own mean mass.
    pub fn before(&mut self, w: &World) {
        if self.out.is_none() {
            return;
        }
        let Some(p) = Parts::of(&w.chem) else { return };
        let mm = mm(&w.chem, &p);
        self.bounds = (0..w.mesh.cells().n()).map(|i| w.map.bounds(i)).collect();
        self.reach.clear();
        for i in 0..self.bounds.len() {
            let f = &w.life.cell_at(i).fauna;
            for young in [false, true] {
                let (mut kg, mut n, mut genes): (f64, f64, Option<Genes>) = (0.0, 0.0, None);
                for x in f.held().filter(|&x| f.root[x] == LABEL) {
                    let g = x + FS * usize::from(young);
                    (kg, n, genes) = (kg + f.living_of(&mm, g), n + f.n[g], Some(f.genes[x]));
                }
                if let Some(genes) = genes.filter(|_| n > 0.0) {
                    self.reach.insert((i, young), self.look(w, (i, genes), kg / n));
                }
            }
        }
    }

    /// The reach of a member of `genes` and `mass` kg in cell `i` and in the cells within `NEAR` of it.
    fn look(&self, w: &World, (i, genes): (usize, Genes), mass: f64) -> InReach {
        let centre = |b: &[f64; 4]| [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0];
        let here = centre(&self.bounds[i]);
        let close = |&j: &usize| {
            let p = centre(&self.bounds[j]);
            j != i && (p[0] - here[0]).hypot(p[1] - here[1]) <= NEAR
        };
        let mut cells: Vec<usize> = (0..self.bounds.len()).filter(close).collect();
        cells.push(i);
        let mut near: Vec<(usize, f64)> = cells.iter().copied().zip(in_reach(w, (genes, LABEL), mass, &cells)).collect();
        let own = near.pop().map_or(0.0, |c| c.1);
        InReach { own, near }
    }

    /// The rows of the month `w` has just run, counted from the placing.
    pub fn month(&mut self, w: &World) {
        let month = self.month;
        self.month += 1;
        let Some(out) = &mut self.out else { return };
        let rows: Vec<_> = w.counts.taker_meals.iter().filter(|r| r.root == LABEL).collect();
        let mut members = vec![0.0; w.mesh.cells().n()];
        rows.iter().for_each(|r| members[r.cell as usize] += r.members);
        for r in rows {
            let i = r.cell as usize;
            // What a member had where it stood and at best near by, J; -1 where none was noted or the cells were cut anew.
            let (mut own, mut near) = (-1.0, -1.0);
            let same = self.bounds.len() == members.len() && self.bounds[i] == w.map.bounds(i);
            if let Some(seen) = self.reach.get(&(i, r.young)).filter(|_| same) {
                own = seen.own / members[i].max(1e-300);
                near = seen.near.iter().map(|&(j, joules)| joules / (r.members + members[j]).max(1e-300)).fold(0.0, f64::max);
            }
            let spent = r.deaths[pcore::life::SPENT as usize];
            writeln!(
                out,
                "{month},{i},{},{},{},{},{},{spent},{},{},{own},{near}",
                u8::from(r.young),
                r.members,
                members[i],
                r.due,
                r.digested,
                r.births,
                r.matured
            )
            .expect("the side log");
        }
    }
}
