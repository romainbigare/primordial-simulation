//! One eater alone on a cell (laws.md 3b): the scheme's eater with no one to share the layers with. It does at the
//! stocks as they are what an eater of the scheme does there: what it reaches (`Reach`), the layers that pay and the
//! walls its gut splits (`Menu::rate_by_gut`). What it works in is kept from call to call: a call needs no new room.

use super::diet::{Menu, Rate, Rooms};
use super::{eater, Fodder, Gut, Reach};
use crate::fauna::{Body, Use, GROUPS};
use crate::World;

/// The rooms of one eater alone, and what it reaches and ranks of the cell it was last set on.
#[derive(Default)]
pub(in crate::fauna) struct Alone {
    reach: Reach,
    menu: Menu,
    rooms: Rooms,
    rate: Rate,
}

impl Alone {
    /// Sets body `b`, of one member and at work, on a cell with the layers `fodder`, of each the share `left`, for a
    /// gut `gut`.
    pub(in crate::fauna) fn set(&mut self, w: &World, gut: &Gut, layers: (&[Fodder], &[f64]), b: &Body) {
        self.reach.fill(w, gut, layers, std::slice::from_ref(b));
        let x = eater(b, (&self.reach.share[0], &self.reach.kill[0]), Use::default());
        self.menu.fill(&x, &self.reach.forage());
    }

    /// What body `b`, as set, does a day on `area` m² if it could use `usable`, the prey all out; and the stock of each
    /// layer within its reach, kg.
    pub(in crate::fauna) fn day(&mut self, b: &Body, area: f64, usable: Use) -> (&Rate, &[f64]) {
        let x = eater(b, (&self.reach.share[0], &self.reach.kill[0]), usable);
        let forage = self.reach.forage();
        self.menu.rate_by_gut(&x, (&forage, area), (&self.reach.stock, &[1.0; GROUPS]), (&mut self.rooms, &mut self.rate));
        (&self.rate, &self.reach.stock)
    }
}
