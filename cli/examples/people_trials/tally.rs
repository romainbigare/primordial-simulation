//! What a year of the trial world holds: what the people ate, bore and died of, month by month, and who lives at its end.
use pcore::fauna::{adult, STRENGTH};
use pcore::life::{Parts, DEATHS};
use pcore::World;
use std::collections::HashSet;
use worldgen::life::{FOUNDER_ROOT, TAKER_KINDS};

/// The causes of death in the order of the core's constants (`life::LACK` to `life::CRUSHED`).
const CAUSES: [&str; DEATHS] = ["lack", "phase", "spent", "taken", "broken", "age", "drowned", "flame", "crushed"];
/// Plant-eaters of an adult over this mass, kg, are the large prey a hunting people could empty the land of.
const LARGE_KG: f64 = 3.0;

/// A year of the people: all their records together.
pub struct Year {
    /// The month of birth from which a young is born to the people, not one they came with
    placed: u64,
    /// Members as each month of the year ended, summed, and as its first month began
    member_months: f64,
    first: Option<f64>,
    plants: f64,
    prey: f64,
    digested: f64,
    due: f64,
    born: f64,
    /// Of the young born to the people: those that grew up and those that died young
    born_grown: f64,
    born_died: f64,
    adult_deaths: [f64; DEATHS],
    young_deaths: [f64; DEATHS],
    /// Young living as each month ended, summed
    young_months: f64,
    /// Kg given among records (`body::Gift`), and of that to records with no adult
    gifts: f64,
    gifts_alone: f64,
    /// The records with no adult as the month under way began
    alone: HashSet<u64>,
    /// Summed over the months: those records and their members; of them the members that died and the young that grew
    /// up
    alone_records: f64,
    alone_members: f64,
    alone_deaths: f64,
    alone_grown: f64,
    /// The young that grew up; of them those that went to a line of their own and those one with their line again
    grown_up: f64,
    went: f64,
    stayed: f64,
    /// Of those with a month alone: who died in it, and whose line was gone though they stayed
    away_died: f64,
    line_gone: f64,
    /// The records whose month alone is under way
    away: HashSet<u64>,
}

impl Year {
    pub fn new(placed: u64) -> Year {
        Year {
            placed,
            member_months: 0.0,
            first: None,
            plants: 0.0,
            prey: 0.0,
            digested: 0.0,
            due: 0.0,
            born: 0.0,
            born_grown: 0.0,
            born_died: 0.0,
            adult_deaths: [0.0; DEATHS],
            young_deaths: [0.0; DEATHS],
            young_months: 0.0,
            gifts: 0.0,
            gifts_alone: 0.0,
            alone: HashSet::new(),
            alone_records: 0.0,
            alone_members: 0.0,
            alone_deaths: 0.0,
            alone_grown: 0.0,
            grown_up: 0.0,
            went: 0.0,
            stayed: 0.0,
            away_died: 0.0,
            line_gone: 0.0,
            away: HashSet::new(),
        }
    }

    /// Note who has no adult in `w`, about to run a month.
    pub fn before(&mut self, w: &World) {
        let all = || (0..w.mesh.cells().n()).flat_map(|i| &w.life.cell_at(i).situated);
        self.away = all().filter(|g| g.id != g.line).map(|g| g.id).collect();
        self.alone.clear();
        for g in (0..w.mesh.cells().n()).flat_map(|i| &w.life.cell_at(i).situated).filter(|g| g.adults.n <= 0.0) {
            self.alone.insert(g.id);
            self.alone_records += 1.0;
            self.alone_members += g.members();
        }
    }

    /// Add the month `w` has just run.
    pub fn month(&mut self, w: &World) {
        let meals = &w.counts.record_meals;
        self.first.get_or_insert_with(|| meals.iter().map(|m| m.members).sum());
        for meal in meals {
            self.plants += meal.cover_kg;
            self.prey += meal.prey_kg;
            self.digested += meal.digested;
            self.due += meal.due;
            self.born += meal.born as f64;
            if self.alone.contains(&meal.id) {
                self.alone_deaths += meal.died.iter().sum::<f64>();
                self.alone_grown += meal.grown.len() as f64;
            }
            self.born_grown += meal.grown.iter().filter(|&&born| born >= self.placed).count() as f64;
            let mut young = [0.0; DEATHS];
            for (born, died) in &meal.young_died {
                young.iter_mut().zip(died).for_each(|(a, b)| *a += b);
                if *born >= self.placed {
                    self.born_died += died.iter().sum::<f64>();
                }
            }
            self.young_deaths.iter_mut().zip(young).for_each(|(a, b)| *a += b);
            self.adult_deaths.iter_mut().zip(meal.died).zip(young).for_each(|((a, all), young)| *a += all - young);
        }
        // Harms from outside the records' month (a flame) leave no meal.
        for (cause, lost) in &w.counts.record_slain {
            self.adult_deaths[*cause as usize] += lost.adults as f64;
            self.young_deaths[*cause as usize] += lost.young.len() as f64;
            self.born_died += lost.young.iter().filter(|&&born| born >= self.placed).count() as f64;
        }
        for gift in &w.counts.record_gifts {
            self.gifts += gift.kg;
            self.gifts_alone += if self.alone.contains(&gift.to) { gift.kg } else { 0.0 };
        }
        self.grown_up += meals.iter().map(|m| m.grown.len() as f64).sum::<f64>();
        let now = (0..w.mesh.cells().n()).flat_map(|i| &w.life.cell_at(i).situated);
        let now: std::collections::HashMap<u64, u64> = now.map(|g| (g.id, g.line)).collect();
        for &id in &self.away {
            let walked = w.life.plans().iter().any(|p| p.id == id && p.to.is_some());
            let died = meals.iter().any(|m| m.id == id && m.died.iter().sum::<f64>() >= 1.0);
            match (now.get(&id), walked) {
                (Some(_), true) => self.went += 1.0,
                (Some(_), false) => self.line_gone += 1.0,
                (None, _) if died => self.away_died += 1.0,
                (None, _) => self.stayed += 1.0,
            }
        }
        let living = Living::of(w);
        self.member_months += living.members();
        self.young_months += living.young;
    }

    /// The year's rows (measure, value, unit), with who lives in `w` at its end.
    pub fn rows(&self, w: &World) -> Vec<(String, f64, &'static str)> {
        let living = Living::of(w);
        let mut rows: Vec<(String, f64, &'static str)> = [
            ("adults", living.adults, "members"),
            ("young", living.young, "members"),
            ("records", living.records, "records"),
            ("cells", living.cells, "cells"),
            ("members_at_start", self.first.unwrap_or(0.0), "members"),
            ("mean_members", self.member_months / w.cfg.months_per_year as f64, "members"),
            ("plants", self.plants, "kg"),
            ("prey", self.prey, "kg"),
            ("digested", self.digested, "J"),
            ("due", self.due, "J"),
            ("births", self.born, "members"),
            ("born_grown", self.born_grown, "members"),
            ("born_died", self.born_died, "members"),
            ("large_plant_eaters", large_plant_eaters(w), "members"),
            ("mean_young", self.young_months / w.cfg.months_per_year as f64, "members"),
            ("gifts", self.gifts, "kg"),
            ("gifts_alone", self.gifts_alone, "kg"),
            ("alone_records", self.alone_records / w.cfg.months_per_year as f64, "records"),
            ("alone_members", self.alone_members / w.cfg.months_per_year as f64, "members"),
            ("alone_deaths", self.alone_deaths, "members"),
            ("alone_grown", self.alone_grown, "members"),
        ]
        .map(|(name, value, unit)| (name.to_string(), value, unit))
        .into();
        rows.extend(sizes(w));
        rows.extend(stored(w));
        for (name, n) in [("grown_up", self.grown_up), ("went", self.went), ("stayed", self.stayed)] {
            rows.push((name.to_string(), n, "members"));
        }
        rows.push(("away_died".into(), self.away_died, "members"));
        rows.push(("line_gone".into(), self.line_gone, "members"));

        for (age, deaths) in [("adult", self.adult_deaths), ("young", self.young_deaths)] {
            rows.extend(CAUSES.iter().zip(deaths).map(|(cause, n)| (format!("deaths_{age}_{cause}"), n, "members")));
        }
        let sums = pcore::fauna::sums(w);
        rows.extend((0..TAKER_KINDS.len()).map(|k| (format!("kind{k}"), sums.get(k).map_or(0.0, |s| s[0]), "members")));
        rows
    }
}

/// What the people remember lacking, the mean over their records, and the kg lying in all holdings.
fn stored(w: &World) -> Vec<(String, f64, &'static str)> {
    let cells = || (0..w.mesh.cells().n()).map(|i| w.life.cell_at(i));
    let lack: Vec<f64> = cells().flat_map(|c| &c.situated).filter(|g| g.root == FOUNDER_ROOT).map(|g| g.lack).collect();
    let mm = Parts::of(&w.chem).expect("life's parts").mm(&w.chem);
    let kg: f64 = cells().flat_map(|c| &c.holdings).map(|h| h.kg(&mm)).sum();
    vec![("lack_mean".into(), lack.iter().sum::<f64>() / (lack.len() as f64).max(1.0), "share"), ("held_kg".into(), kg, "kg")]
}

/// The members and the adults of a record, and the records at a place, in the mean and at most.
fn sizes(w: &World) -> Vec<(String, f64, &'static str)> {
    let mut rows = Vec::new();
    let mut records = [Vec::new(), Vec::new()];
    let mut places = std::collections::BTreeMap::new();
    for i in 0..w.mesh.cells().n() {
        for g in w.life.cell_at(i).situated.iter().filter(|g| g.root == FOUNDER_ROOT) {
            records[0].push(g.members());
            records[1].push(g.adults.n);
            *places.entry(g.at.map(f64::to_bits)).or_insert(0.0) += 1.0;
        }
    }
    let [members, adults] = records;
    for (name, of) in [("record_members", members), ("record_adults", adults), ("place_records", places.into_values().collect())] {
        let mean = of.iter().sum::<f64>() / (of.len() as f64).max(1.0);
        rows.push((format!("{name}_mean"), mean, "members"));
        rows.push((format!("{name}_max"), of.into_iter().fold(0.0, f64::max), "members"));
    }
    rows
}

/// The people living in a world now.
#[derive(Default)]
struct Living {
    adults: f64,
    young: f64,
    records: f64,
    cells: f64,
}

impl Living {
    fn of(w: &World) -> Living {
        let mut all = Living::default();
        for i in 0..w.mesh.cells().n() {
            let records = w.life.cell_at(i).situated.iter().filter(|g| g.root == FOUNDER_ROOT);
            let before = all.records;
            for g in records {
                all.adults += g.adults.n;
                all.young += g.young.len() as f64;
                all.records += 1.0;
            }
            all.cells += (all.records > before) as u8 as f64;
        }
        all
    }

    fn members(&self) -> f64 {
        self.adults + self.young
    }
}

fn large_plant_eaters(w: &World) -> f64 {
    let mut all = 0.0;
    for i in 0..w.mesh.cells().n() {
        let f = &w.life.cell_at(i).fauna;
        for x in f.held() {
            if TAKER_KINDS[f.root[x] as usize].genes[STRENGTH] <= 0.0 && adult(&f.genes[x]) > LARGE_KG {
                all += f.members(x);
            }
        }
    }
    all
}
