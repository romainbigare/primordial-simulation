//! Where the trial body is placed: on the cells whose own laws feed it best over a year, apart from each other. A cell
//! is as good as what it gives the worse fed of an adult and a weaned young, which reaches less high.
use super::food::{Genes, LABEL};
use pcore::fauna::{adult, introduce, trial};
use pcore::World;
use worldgen::life::START_STORE;
use worldgen::testkit::copy;

/// The groups placed.
const SITES: usize = 4;
/// The adults of a group.
const GROUP: f64 = 25.0;
/// The least distance between the centres of two groups' cells, squares: an air block, about three of the month's
/// wanderings of a 60 kg hunter, so the groups do not start on each other's ground.
const MIN_APART: f64 = 4.0;

/// What one probe group got in a month, by the ground (west, north, east, south, squares) of the cell it ate in.
struct Fed {
    bounds: [f64; 4],
    digested: f64,
    due: f64,
}

/// The months probed.
#[derive(Default)]
pub struct Scan {
    months: Vec<Vec<Fed>>,
}

impl Scan {
    /// Probe the month that starts now: on a copy of `w`, one group of `body` on every land cell with room, run one
    /// month, read what each digested and needed. The copy is thrown away; `w` stays as it is.
    pub fn month(&mut self, w: &World, body: Genes) {
        let before = tape::fingerprint(w);
        let mut probe = copy(w);
        pcore::month_start(&mut probe);
        for (i, land) in pcore::contract::lands(&probe).into_iter().enumerate() {
            if land > 0.0 {
                group(&mut probe, i, body, START_STORE);
            }
        }
        pcore::step(&mut probe);
        let mut sums = vec![(0.0, 0.0); probe.mesh.cells().n()];
        for row in probe.counts.taker_meals.iter().filter(|row| row.root == LABEL) {
            let sum = &mut sums[row.cell as usize];
            (sum.0, sum.1) = (sum.0 + row.digested, sum.1 + row.due);
        }
        let fed = sums.into_iter().enumerate().filter(|(_, s)| s.1 > 0.0);
        self.months.push(fed.map(|(i, (digested, due))| Fed { bounds: probe.map.bounds(i), digested, due }).collect());
        assert_eq!(tape::fingerprint(w), before, "a probe changed the world");
    }

    /// Digested over due through all months probed at the point `p` (squares): the ground there is the same whatever
    /// the cells are cut into. None where some month fed no probe there (liquid, or no room).
    fn score(&self, p: [f64; 2]) -> Option<f64> {
        let holds = |b: &[f64; 4]| p[0] >= b[0] && p[0] < b[2] && p[1] >= b[1] && p[1] < b[3];
        let mut sum = (0.0, 0.0);
        for month in &self.months {
            let fed = month.iter().find(|f| holds(&f.bounds))?;
            (sum.0, sum.1) = (sum.0 + fed.digested, sum.1 + fed.due);
        }
        (sum.1 > 0.0).then(|| sum.0 / sum.1)
    }
}

/// Place a group of `body` in cell `i`, each member's store holding `stored` of its mass; false where it has no empty
/// slot.
fn group(w: &mut World, i: usize, body: Genes, stored: f64) -> bool {
    introduce(w, i, (body, LABEL), (GROUP, stored * adult(&body)))
}

/// Place the groups of `body` on the best-fed land cells of `w`, each `MIN_APART` from those before it; a cell with no
/// room gives way to the next best. They arrive healthy, their stores full.
pub fn place(w: &mut World, scans: &[Scan; 2], body: Genes, variant: &str) {
    let lands = pcore::contract::lands(w);
    let centre = |w: &World, i: usize| {
        let [west, north, east, south] = w.map.bounds(i);
        [(west + east) / 2.0, (north + south) / 2.0]
    };
    let score = |i: usize| {
        let p = centre(w, i);
        Some(scans[0].score(p)?.min(scans[1].score(p)?))
    };
    let mut ranked: Vec<(f64, usize)> = (0..lands.len()).filter(|&i| lands[i] > 0.0).filter_map(|i| score(i).map(|s| (s, i))).collect();
    ranked.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    eprintln!("{} {variant}: {} land cells ranked over {} months", w.seed, ranked.len(), scans[0].months.len());
    let mut chosen: Vec<[f64; 2]> = Vec::new();
    for (score, i) in ranked {
        if chosen.len() == SITES {
            break;
        }
        let p = centre(w, i);
        if chosen.iter().any(|q| (p[0] - q[0]).hypot(p[1] - q[1]) < MIN_APART) {
            continue;
        }
        if !group(w, i, body, trial::store_most(&w.cfg.phys, LABEL)) {
            eprintln!("{} {variant}: cell {i} at {p:?} (score {score:.3}) has no empty slot; the next best is taken", w.seed);
            continue;
        }
        chosen.push(p);
        eprintln!("{} {variant}: site {} cell {i} at {p:?}, score {score:.3}, placed {GROUP} adults", w.seed, chosen.len());
    }
    eprintln!("{} {variant}: placed {} members on {} sites", w.seed, GROUP * chosen.len() as f64, chosen.len());
}
