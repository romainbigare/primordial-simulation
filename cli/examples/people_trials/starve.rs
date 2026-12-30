//! TRIAL BRANCH ONLY: a side log of every meal row of the trial body, month by month, for the question why its members
//! starve: what each group reached where it stood and near by. Written where the folder `STARVE_DIR` is set, one file a
//! seed and variant.
use super::food::{trial_body, weaned_body, LABEL};
use pcore::fauna::trial::in_reach;
use pcore::World;
use std::fs::File;
use std::io::{BufWriter, Write};

/// How far a group could walk to food it knows of, squares (8 km of squares 2 km wide).
const NEAR: f64 = 4.0;

pub struct Starve {
    out: Option<BufWriter<File>>,
    month: u64,
    /// As the month starts: the ground of each cell, and what an adult and a weaned young reach there, J
    bounds: Vec<[f64; 4]>,
    reach: [Vec<f64>; 2],
}

impl Starve {
    pub fn open(seed: u64, variant: &str) -> Starve {
        let out = std::env::var("STARVE_DIR").ok().filter(|_| variant == "people").map(|dir| {
            let file = File::create(format!("{dir}/starve_{seed}_{variant}.csv")).expect("the side log");
            let mut out = BufWriter::new(file);
            writeln!(out, "month,cell,young,members,in_cell,due,digested,spent,births,matured,own,near").expect("the side log");
            out
        });
        Starve { out, month: 0, bounds: Vec::new(), reach: Default::default() }
    }

    /// Note what is in reach in the month `w` is about to run.
    pub fn before(&mut self, w: &World) {
        if self.out.is_some() {
            self.bounds = (0..w.mesh.cells().n()).map(|i| w.map.bounds(i)).collect();
            self.reach = [trial_body(), weaned_body()].map(|genes| in_reach(w, (genes, LABEL)));
        }
    }

    /// The rows of the month `w` has just run, counted from the placing.
    pub fn month(&mut self, w: &World) {
        let month = self.month;
        self.month += 1;
        let Some(out) = &mut self.out else { return };
        let rows: Vec<_> = w.counts.taker_meals.iter().filter(|r| r.root == LABEL).collect();
        let mut members = vec![0.0; w.mesh.cells().n()];
        rows.iter().for_each(|r| members[r.cell as usize] += r.members);
        let centre = |b: &[f64; 4]| [(b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0];
        for r in rows {
            let (i, age) = (r.cell as usize, r.young as usize);
            // What a member had where it stood and at best near by, J; -1 where the cells were cut anew.
            let (mut own, mut near) = (-1.0, -1.0);
            if self.bounds.len() == members.len() && self.bounds[i] == w.map.bounds(i) {
                let here = centre(&self.bounds[i]);
                own = self.reach[age][i] / members[i].max(1e-300);
                let close = |j: &usize| {
                    let p = centre(&self.bounds[*j]);
                    *j != i && (p[0] - here[0]).hypot(p[1] - here[1]) <= NEAR
                };
                near =
                    (0..members.len()).filter(close).map(|j| self.reach[age][j] / (r.members + members[j]).max(1e-300)).fold(0.0, f64::max);
            }
            let spent = r.deaths[pcore::life::SPENT as usize];
            writeln!(
                out,
                "{month},{i},{age},{},{},{},{},{spent},{},{},{own},{near}",
                r.members, members[i], r.due, r.digested, r.births, r.matured
            )
            .expect("the side log");
        }
    }
}
