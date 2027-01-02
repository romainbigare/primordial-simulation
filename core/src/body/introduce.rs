//! A record placed in the world from outside (an edit, laws.md 5), booked from the outside node.

use crate::contract;
use crate::fauna::{self, Members, NF, NG};
use crate::life::{Parts, Situated, Young};
use crate::World;

/// One body as it comes: its living mass, kg, and the fuel it stores, kg.
#[derive(Clone, Copy, Debug)]
pub struct Each {
    pub kg: f64,
    pub store: f64,
}

/// Who comes: the place on the map, in squares; the genes, the care and the starting kind; so many adults, each as
/// `adult`; and the young, each with its month of birth.
#[derive(Clone, Copy, Debug)]
pub struct Newcomers<'a> {
    pub at: [f64; 2],
    pub genes: [f32; NG],
    pub care: [f32; 2],
    pub root: u32,
    pub adults: (u32, Each),
    pub young: &'a [(Each, u64)],
}

/// Place a record of `who` on the cell under `who.at`, at its body's temperature (its `KEEP` gene, or its ground's where
/// that is warmer): an edit booked from the outside node (`contract::placed`). Returns its number; none where the
/// chemistry has no life, the place is off the map or nobody comes.
pub fn introduce(w: &mut World, who: &Newcomers) -> Option<u64> {
    let p = Parts::of(&w.chem)?;
    let adults = who.adults.0;
    let inside = |v: f64, most: usize| v >= 0.0 && v < most as f64;
    let (across, down) = (w.map.w, w.map.h);
    if adults == 0 && who.young.is_empty() || !inside(who.at[0], across) || !inside(who.at[1], down) {
        return None;
    }
    let (sub, mm) = (fauna::sub(&p), fauna::mm(&w.chem, &p));
    let (i, id) = (w.cell_under(who.at), w.life.number());
    let mut g = record(who, &mm);
    g.name(id);
    g.heat = g.warmth(&w.chem, &sub, contract::place(w, i).t);
    let (mol, heat) = (g.amounts(), g.heat);
    w.life.cells[i].situated.push(g);
    contract::placed(w, i, (0..NF).map(|q| (sub[q], mol[q])), heat);
    Some(id)
}

/// The record `who` comes as, with no number and no heat yet and no memory, its parts of molar masses `mm`.
pub(super) fn record(who: &Newcomers, mm: &[f64; NF]) -> Situated {
    let (adults, each) = who.adults;
    let made = |n: f64, each: Each| if n > 0.0 { Members::made(n, (each.kg, each.store), mm) } else { Members::default() };
    let mut young: Vec<Young> = who.young.iter().map(|&(each, born)| Young { held: made(1.0, each), born }).collect();
    young.sort_by_key(|y| y.born);
    Situated {
        root: who.root,
        genes: who.genes,
        care: who.care,
        at: who.at,
        adults: made(adults as f64, each),
        young,
        ..Situated::default()
    }
}
