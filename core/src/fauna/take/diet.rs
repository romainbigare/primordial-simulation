//! What the members of one eater of the scheme do at some stocks of the layers (laws.md 3b): the diet that pays, the take
//! of each layer and the share of the day they eat. What does not change in the month is made once per eater (`Menu`):
//! the layers it reaches, and how they rank; only the stocks, the prey that are out and the walls a full gut splits
//! change from call to call.

use super::scheme::{EaterRef, Forage};
use super::visible;
use crate::fauna::gut::digested_per_kg;
use crate::units::DAY;

/// A layer an eater reaches that holds stock, as far as it stays the same through the month.
struct Item {
    /// The layer's place among the layers
    layer: usize,
    /// The eater its members are, of a layer that is prey
    prey: Option<usize>,
    /// The ground a member finds it on, m²/s: `Eater::search`, or of prey `Eater::hunt` as far as the cover lets it see
    /// (`visible`), before the share of the time the prey are out
    found: f64,
    /// The share of its reachable stock the eater reaches
    reach: f64,
    /// The time a kg takes to break, and of prey to chase and subdue, s
    handle: f64,
    /// The energy a member digests of a kg with a gut that splits all the walls it takes (d = 1), J
    energy: f64,
}

/// The layers of one eater through the month: its items in the order of the layers, and their places among the items
/// ranked by profit (`rank`), with the walls counted in full (`best`) and as last ranked for a full gut (`full_gut`, the
/// order the next such ranking starts from).
pub(super) struct Menu {
    items: Vec<Item>,
    best: Vec<usize>,
    full_gut: Vec<usize>,
}

/// What an eater's members do at some stocks of the scheme: the fall a day of each layer's stock (k), its searching
/// time, s a day per member, the walls its members take a s, mol a member (all at the share of the day it eats, `scheme`),
/// and the share of its working time its members are out (`out`: that share of the day it eats).
#[derive(Clone, Default)]
pub(super) struct Rate {
    pub(super) fall: Vec<f64>,
    pub(super) searching: f64,
    pub(super) walls: f64,
    pub(super) out: f64,
}

/// The rooms `Menu::rate` works in, one set for the whole scheme, a number per item: what a s of search meets of it, kg,
/// what a member digests of a kg, J, whether the diet takes it, and the take of it a member makes a day per kg of its stock.
#[derive(Default)]
pub(super) struct Rooms {
    meet: Vec<f64>,
    energy: Vec<f64>,
    on: Vec<bool>,
    each: Vec<f64>,
}

/// The energy a member digests of a kg of layer `l`, J, its gut splitting the share `d` of the walls (`digested_per_kg`).
fn item_energy(layers: &Forage, l: usize, d: f64, processing: f64) -> f64 {
    let chewed = 1.0 - (1.0 - layers.chewed) / (1.0 + processing);
    digested_per_kg((layers.energy[l], layers.walls[l]), layers.per_wall, (chewed, layers.opened), d)
}

/// The profit of an item of energy `energy` J a kg and handling time `handle` s a kg, J a s.
fn profit(energy: f64, handle: f64) -> f64 {
    energy / handle.max(1e-300)
}

/// Sorts `order`, places among the items, by falling `profit`, items of equal profit by their place, whatever order it is
/// in: an insertion sort, quick for a list nearly in order.
fn rank(order: &mut [usize], profit: impl Fn(usize) -> f64) {
    for i in 1..order.len() {
        let (item, p) = (order[i], profit(order[i]));
        let mut j = i;
        while j > 0 {
            let q = profit(order[j - 1]);
            if q > p || (q == p && order[j - 1] < item) {
                break;
            }
            order[j] = order[j - 1];
            j -= 1;
        }
        order[j] = item;
    }
}

impl Menu {
    /// The menu of eater `x` of the `layers`.
    pub(super) fn new(x: &EaterRef, layers: &Forage) -> Menu {
        let items: Vec<Item> = (0..layers.stock.len())
            .filter(|&l| x.reach[l] > 0.0 && layers.stock[l] > 0.0)
            .map(|l| Item {
                layer: l,
                prey: layers.prey[l],
                found: layers.prey[l].map_or(x.search, |_| x.hunt * visible(layers.screen[l], x.sight) / x.party[l].max(1.0)),
                reach: x.reach[l],
                handle: layers.breaking[l] / x.chew.max(1e-300) * if layers.walls[l] > 0.0 { 1.0 + x.processing } else { 1.0 } + x.kill[l],
                energy: item_energy(layers, l, 1.0, x.processing),
            })
            .collect();
        let mut best: Vec<usize> = (0..items.len()).filter(|&k| items[k].energy > 0.0).collect();
        rank(&mut best, |k| profit(items[k].energy, items[k].handle));
        let full_gut = best.clone();
        Menu { items, best, full_gut }
    }

    /// What the members of eater `x`, whose menu this is, do on `area` m² at stocks `at` of the `layers`, its gut
    /// splitting the share `d` of the walls and each prey eater out the share `out` of its working time, into `into`.
    pub(super) fn rate(
        &mut self,
        x: &EaterRef,
        (layers, area): (&Forage, f64),
        (at, d, out): (&[f64], f64, &[f64]),
        (rooms, into): (&mut Rooms, &mut Rate),
    ) {
        into.fall.clear();
        into.fall.resize(layers.stock.len(), 0.0);
        let found = |it: &Item| it.prey.map_or(it.found, |e| it.found * out[e]);
        rooms.meet.clear();
        rooms.meet.extend(self.items.iter().map(|it| found(it) * it.reach * at[it.layer] / area));
        self.choose(layers, d, x.processing, rooms);
        let Rooms { meet, energy, on, each } = rooms;
        let slow = 1.0 + self.items.iter().enumerate().filter(|&(k, _)| on[k]).map(|(k, it)| meet[k] * it.handle).sum::<f64>();
        each.clear();
        each.extend(self.items.iter().zip(on).map(|(it, &mut on)| if on { x.busy * found(it) * it.reach / area / slow } else { 0.0 }));
        let digested: f64 = self.items.iter().enumerate().map(|(k, it)| each[k] * at[it.layer] * energy[k]).sum();
        let full = if digested > x.most { x.most / digested } else { 1.0 };
        into.walls = full * self.items.iter().enumerate().map(|(k, it)| each[k] * at[it.layer] * layers.walls[it.layer]).sum::<f64>() / DAY;
        self.items.iter().zip(each.iter()).for_each(|(it, k)| into.fall[it.layer] = x.n * k * full);
        (into.searching, into.out) = (full * x.busy / slow, full);
    }

    /// The items the eater takes at what it meets (`rooms.meet`): the prey model's zero-one rule (MacArthur and Pianka
    /// 1966; Charnov 1976; Stephens and Krebs 1986). An item is met `meet` kg a s of search and takes `handle` s a kg to
    /// break and holds `energy` J a kg that its member digests (gross: the heat of digesting it, `Physics::feeding_heat`, is
    /// the same share of every layer's, so it changes no ranking), its walls as far as the gut splits them (`d`). Items are
    /// ranked by their profit, energy over handling time, and taken from the best down while an item's profit is more than
    /// the rate of those taken before it, Σ meet energy / (1 + Σ meet handle) J a s (Holling's disk law): an item that pays
    /// less than that costs more of the time than it brings. An item that holds nothing to digest is not taken; one that is
    /// not met adds nothing to the rate, and is taken as it is found.
    fn choose(&mut self, layers: &Forage, d: f64, processing: f64, rooms: &mut Rooms) {
        let Rooms { meet, energy, on, .. } = rooms;
        energy.clear();
        let order = if d == 1.0 {
            energy.extend(self.items.iter().map(|f| f.energy));
            &self.best
        } else {
            energy.extend(self.items.iter().map(|f| item_energy(layers, f.layer, d, processing)));
            rank(&mut self.full_gut, |k| profit(energy[k], self.items[k].handle));
            &self.full_gut
        };
        on.clear();
        on.resize(self.items.len(), false);
        let (mut gain, mut time) = (0.0, 1.0);
        for &k in order {
            if energy[k] <= 0.0 {
                continue;
            }
            if profit(energy[k], self.items[k].handle) <= gain / time {
                break;
            }
            (on[k], gain, time) = (true, gain + meet[k] * energy[k], time + meet[k] * self.items[k].handle);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fauna::take::Eater;

    #[test]
    fn processing_opens_contents_at_a_handling_cost() {
        let layers = Forage {
            prey: &[None],
            screen: &[0.0],
            stock: &[10.0],
            breaking: &[4.0],
            energy: &[100.0],
            walls: &[1.0],
            per_wall: 0.0,
            chewed: 0.2,
            opened: 0.5,
        };
        let base = Eater {
            n: 1.0,
            search: 1.0,
            hunt: 0.0,
            sight: 0.0,
            busy: 10.0,
            chew: 2.0,
            gut: 0.0,
            processing: 0.0,
            most: 1e9,
            reach: &[1.0][..],
            kill: &[0.0][..],
            party: &[1.0][..],
        };
        let mut more = base;
        more.processing = 1.0;
        let normal = Menu::new(&base, &layers);
        let processed = Menu::new(&more, &layers);
        assert_eq!(normal.items[0].handle, 2.0);
        assert_eq!(processed.items[0].handle, 4.0);
        assert!((item_energy(&layers, 0, 0.0, 0.0) - 20.0).abs() < 1e-12);
        assert!((item_energy(&layers, 0, 0.0, 1.0) - 60.0).abs() < 1e-12);
    }
}
