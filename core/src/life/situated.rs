//! Situated bodies (laws.md 3b): a record of members that stand at one place and pay from one pot. Its adults are held
//! as a slot holds a group, their sums, each with the mean; each young has its own body and its month of birth. All are
//! at one body temperature, so the record holds one heat, and all have one set of genes. It remembers places
//! (`memory`).

use super::memory::Place;
use crate::chem::Chemistry;
use crate::fauna::{Kind, Members, Rates, KEEP, NF, NG};
use crate::params::Physics;
use serde::{Deserialize, Serialize};

/// A young of a record: one member with what it holds, and the month it was born in.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Young {
    pub held: Members,
    pub born: u64,
}

/// The places of a record's care (`Situated::care`): what every young at its place weighs to it as it shares what it
/// took, its own adults 1 (c), and what another record's adult there weighs (d).
pub const CARE_YOUNG: usize = 0;
pub const CARE_OTHER: usize = 1;
/// Mutation step (times `Physics::mut_size`) and range of each (`life::kin::mutate`).
pub const CARE_RANGE: [(f32, f32, f32); 2] = [(0.05, 0.0, 2.0), (0.05, 0.0, 1.0)];

/// A month a record lived with an adult: where it stood, which month it was, and what it left an adult over all it
/// burned, J (as `Place::worth`).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct LastMonth {
    pub at: [f64; 2],
    pub month: u64,
    pub worth: f64,
}

/// A record of situated bodies.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Situated {
    /// Its number, under 2^53, never used twice (0: not yet given, `name`)
    pub id: u64,
    /// The number of the record it left (0: none)
    pub from: u64,
    /// The number of the record that began its line; another's than its own only where it has just grown up in it
    pub line: u64,
    /// The starting kind it descends from (a label, as `Fauna::root`)
    pub root: u32,
    pub genes: [f32; NG],
    /// Its care (`CARE_YOUNG`, `CARE_OTHER`)
    pub care: [f32; 2],
    pub adults: Members,
    /// In order of birth
    pub young: Vec<Young>,
    /// The heat of all its members, J
    pub heat: f64,
    /// Its place on the map, in squares
    pub at: [f64; 2],
    /// The places it remembers
    pub places: Vec<Place>,
    /// The last month it lived with an adult (`body::place`); none before its first
    pub last: Option<LastMonth>,
    /// What it remembers lacking, in shares of a month's burning (`body::place`)
    pub lack: f64,
    /// What a month usually left an adult over all it burned, J, as `Place::worth` (`body::place`)
    pub usual: f64,
}

impl Situated {
    /// What its members are to the laws of a body.
    pub fn kind(&self, ph: &Physics) -> Kind {
        Kind { genes: self.genes, root: self.root, rates: Rates::situated(ph) }
    }
    /// Its adults and each of its young.
    fn held(&self) -> impl Iterator<Item = &Members> + '_ {
        std::iter::once(&self.adults).chain(self.young.iter().map(|y| &y.held))
    }
    /// Its members, a whole number.
    pub fn members(&self) -> f64 {
        self.held().map(|m| m.n).sum()
    }
    /// Its amounts of each part, mol.
    pub fn amounts(&self) -> [f64; NF] {
        self.held().fold([0.0; NF], |sum, m| std::array::from_fn(|q| sum[q] + m.mol[q]))
    }
    /// Its living mass, kg (parts' molar masses `mm`).
    pub fn living(&self, mm: &[f64; NF]) -> f64 {
        self.held().map(|m| m.living(mm)).sum()
    }
    /// Its heat capacity, J/K (its parts the substances `sub`).
    pub fn cap(&self, chem: &Chemistry, sub: &[usize; NF]) -> f64 {
        self.held().map(|m| m.cap(chem, sub)).sum()
    }
    /// The temperature its bodies keep on ground at `t` K (its `KEEP` gene where the ground is colder).
    pub fn tb(&self, t: f64) -> f64 {
        (self.genes[KEEP] as f64).max(t)
    }
    /// The heat it holds where all of it is at its body temperature on ground at `t` K, J.
    pub fn warmth(&self, chem: &Chemistry, sub: &[usize; NF], t: f64) -> f64 {
        self.cap(chem, sub) * self.tb(t)
    }
    /// It takes the number `id`; one that began no line yet begins its own.
    pub fn name(&mut self, id: u64) {
        self.id = id;
        if self.line == 0 {
            self.line = id;
        }
    }
    /// `adults` of its adults and the young at the places `young` of its list leave as a record of the same line, at the
    /// same place, its number not yet given: they take their exact share of what is held, and of the heat by the heat
    /// capacity they hold (parts the substances `sub`). Who leaves remembers what the record remembers.
    pub fn part(&mut self, chem: &Chemistry, sub: &[usize; NF], adults: u32, young: &[usize]) -> Situated {
        assert!(adults as f64 <= self.adults.n && young.iter().all(|&k| k < self.young.len()), "more leave than there are");
        let whole = self.cap(chem, sub);
        let adults = self.adults.take(adults as f64);
        let mut place = 0;
        let (gone, stay): (Vec<Young>, Vec<Young>) = std::mem::take(&mut self.young).into_iter().partition(|_| {
            place += 1;
            young.contains(&(place - 1))
        });
        self.young = stay;
        let mut left = Situated { id: 0, from: self.id, adults, young: gone, heat: 0.0, ..self.clone_bare() };
        left.heat = if whole > 0.0 { self.heat * left.cap(chem, sub) / whole } else { 0.0 };
        self.heat -= left.heat;
        left
    }
    /// The record with no members and no heat.
    fn clone_bare(&self) -> Situated {
        Situated { adults: Members::default(), young: Vec::new(), heat: 0.0, places: self.places.clone(), ..*self }
    }
    /// Two records are one (the caller says which may: `body::live`): amounts and heat add, the young stand in the
    /// order of their births (born in the same month, those of the lower number first). The one that began its line (its
    /// number is its line's) keeps its number, its line, its place, its care, what it lacked, what a month usually left it
    /// and its last month; of two that did, the one with adults. It remembers the places either did (the caller trims,
    /// `memory::trim`).
    pub fn join(a: Situated, b: Situated) -> Situated {
        let (mut low, mut high) = if a.id < b.id { (a, b) } else { (b, a) };
        let claim = |g: &Situated| (g.id == g.line, g.adults.n > 0.0);
        let high_keeps = claim(&high) > claim(&low);
        low.young.append(&mut high.young);
        low.young.sort_by_key(|y| y.born);
        let young = std::mem::take(&mut low.young);
        let mut adults = low.adults;
        adults.add(&high.adults);
        let heat = low.heat + high.heat;
        let mut places = std::mem::take(&mut low.places);
        places.append(&mut high.places);
        let keeper = if high_keeps { high } else { low };
        Situated { adults, young, heat, places, ..keeper }
    }
}
