//! TRIAL BRANCH ONLY: a side log of every meal row of the trial body, month by month, for the question why its members
//! starve. Written where the folder `STARVE_DIR` is set, one file a seed and variant.
use super::food::LABEL;
use pcore::World;
use std::fs::File;
use std::io::{BufWriter, Write};

pub struct Starve {
    out: Option<BufWriter<File>>,
    month: u64,
}

impl Starve {
    pub fn open(seed: u64, variant: &str) -> Starve {
        let looked_at = seed <= 2 && ["measured_wide", "people"].contains(&variant);
        let out = std::env::var("STARVE_DIR").ok().filter(|_| looked_at).map(|dir| {
            let file = File::create(format!("{dir}/starve_{seed}_{variant}.csv")).expect("the side log");
            let mut out = BufWriter::new(file);
            writeln!(
                out,
                "month,cell,young,members,ground_t,due,digested,reserve,unpaid,spent,age,taken,sought,prey,plants,reach_plants,reach_prey,work,feeding,births,matured"
            )
            .expect("the side log");
            out
        });
        Starve { out, month: 0 }
    }

    /// The rows of the month `w` has just run, counted from the placing.
    pub fn month(&mut self, w: &World) {
        let month = self.month;
        self.month += 1;
        let Some(out) = &mut self.out else { return };
        for r in w.counts.taker_meals.iter().filter(|r| r.root == LABEL) {
            let t = w.t_ground(r.cell as usize);
            let dead = |c: u8| r.deaths[c as usize];
            writeln!(
                out,
                "{month},{},{},{},{t},{},{},{},{},{},{},{},{},{},{},{},{},{},{},{},{}",
                r.cell,
                r.young as u8,
                r.members,
                r.due,
                r.digested,
                r.reserve,
                r.unpaid,
                dead(pcore::life::SPENT),
                dead(pcore::life::AGE),
                dead(pcore::life::TAKEN),
                r.sought,
                r.prey,
                r.plants,
                r.reachable_plants,
                r.reachable_prey,
                r.work,
                r.feeding,
                r.births,
                r.matured,
            )
            .expect("the side log");
        }
    }
}
