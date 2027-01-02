//! What a record remembers of places (laws.md 3b): of each, what a month lived there truly brought and what lay there
//! of the holding when that month ended. An old memory is doubted: its worth goes towards what a month usually
//! left the record (`Situated::usual`).

use super::holding::SORTS;
use serde::{Deserialize, Serialize};

/// The most places a record remembers.
pub const PLACES: usize = 8;

/// A place remembered: where it is on the map, in squares; the month it is of; what a month there brought over what the
/// record burnt in it (1: it lived on it); who lived on that cell as the month began, the adults of the record that
/// lived the month (`own`) and those of all its other records (`others`); and what lay there of the holding as the month
/// ended, of each sort: kg, what an adult digests of a kg, J (fuel, body matter), and the seconds it chews a kg.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub at: [f64; 2],
    pub month: u64,
    pub worth: f64,
    pub own: f64,
    pub others: f64,
    pub kg: [f64; SORTS],
    pub diet: [(f64, f64); SORTS],
    pub chew: [f64; SORTS],
}

/// What a memory of month `month` still counts for in month `now`: half for each `half` months of its age.
pub fn trust(now: u64, month: u64, half: f64) -> f64 {
    (-(now.saturating_sub(month) as f64) / half).exp2()
}

/// What the memories `places` count for in month `now`, one each: what a month usually left the record, `usual`, and of
/// each what it brought over that as far as it is still trusted (`trust`, half-life `half` months).
pub fn doubted(places: &[Place], usual: f64, now: u64, half: f64) -> impl Iterator<Item = f64> + '_ {
    places.iter().map(move |p| usual + (p.worth - usual) * trust(now, p.month, half))
}

/// One memory of each cell (`cell` of a place): the later one, of two of one month the first.
pub fn one_a_cell(places: &mut Vec<Place>, cell: impl Fn([f64; 2]) -> usize) {
    let mut k = 0;
    while k < places.len() {
        let c = cell(places[k].at);
        match (0..k).find(|&j| cell(places[j].at) == c) {
            Some(j) => {
                let later = places.remove(k);
                if later.month > places[j].month {
                    places[j] = later;
                }
            }
            None => k += 1,
        }
    }
}

/// One memory of each cell (`one_a_cell`), and no more than `PLACES`: the one worth least after doubt (towards `usual`)
/// is forgotten (of two alike the older, then the first), never the one of the cell `here` the record stands on.
pub fn trim(places: &mut Vec<Place>, cell: impl Fn([f64; 2]) -> usize, here: usize, usual: f64, (now, half): (u64, f64)) {
    one_a_cell(places, &cell);
    while places.len() > PLACES {
        let worths = doubted(places, usual, now, half).enumerate().filter(|x| cell(places[x.0].at) != here);
        let least = worths.min_by(|a, b| a.1.total_cmp(&b.1).then(places[a.0].month.cmp(&places[b.0].month)));
        let Some((k, _)) = least else { break };
        places.remove(k);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn place(cell: usize, month: u64, worth: f64) -> Place {
        Place { at: [cell as f64, 0.0], month, worth, ..Place::default() }
    }

    fn cell(at: [f64; 2]) -> usize {
        at[0] as usize
    }

    /// With age a memory's worth goes to what a month usually left, by half in each half-life.
    #[test]
    fn doubt_goes_to_what_is_usual() {
        let known = [place(0, 100, 2.0), place(1, 76, 0.0)];
        let worths: Vec<f64> = doubted(&known, -1.0, 100, 24.0).collect();
        assert_eq!(worths, [2.0, -0.5]);
        assert!(doubted(&known, -1.0, 100_000, 24.0).all(|w| (w + 1.0).abs() < 1e-9));
    }

    /// Of a cell one memory stays, the later; past the limit the one worth least goes, never that of the cell stood on.
    #[test]
    fn a_memory_holds_one_entry_a_cell_and_no_more_than_its_places() {
        let mut places: Vec<Place> = (0..PLACES).map(|c| place(c, 10, 1.0 + c as f64)).collect();
        places.push(place(3, 11, 0.5));
        trim(&mut places, cell, 0, 0.0, (11, 24.0));
        assert_eq!((places.len(), places[3].worth), (PLACES, 0.5), "the later entry of a cell takes its place");
        places.push(place(20, 11, 2.5));
        trim(&mut places, cell, 0, 0.0, (11, 24.0));
        assert!(places.len() == PLACES && places.iter().all(|p| cell(p.at) != 3), "the worst goes: {places:?}");
        places.push(place(21, 11, 9.0));
        places[0].worth = 0.0;
        trim(&mut places, cell, 0, 0.0, (11, 24.0));
        assert!(places.iter().any(|p| cell(p.at) == 0), "what it stands on stays");
    }

    /// Which memory is worth least is by its doubt: an old good one where months usually leave little, and not it where
    /// they usually leave much.
    #[test]
    fn what_is_usual_says_which_old_memory_is_forgotten() {
        for (usual, forgotten) in [(0.0, 20), (10.0, 21)] {
            let mut places: Vec<Place> = (1..PLACES).map(|c| place(c, 100, 5.0)).collect();
            places.extend([place(20, 76, 9.0), place(21, 100, 4.8)]);
            trim(&mut places, cell, 0, usual, (100, 24.0));
            assert!(places.len() == PLACES && places.iter().all(|p| cell(p.at) != forgotten), "{usual}: {places:?}");
        }
    }
}
