//! What the members of one eater of the scheme do at some stocks of the layers (laws.md 3b): the diet that pays, the take
//! of each layer and the share of the day they eat, on the diet by all the energy and, where that alone leaves body matter
//! lacking, on the diet by body matter (`Use::day`). What does not change in the month is made once per
//! eater (`Menu`): the layers it reaches, and how they rank; only the stocks, the prey that are out and the walls a full
//! gut splits change from call to call.

use super::scheme::{EaterRef, Forage};
use super::visible;
use crate::fauna::gut::{digested_per_kg, open_share};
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
    /// What a member digests of a kg with a gut that splits all the walls it takes (d = 1)
    value: Value,
}

/// What a member digests of a kg of a layer, J: in all, and of that its body matter.
#[derive(Clone, Copy)]
struct Value {
    energy: f64,
    matter: f64,
}

/// The places of items among them, ranked by profit in one quantity: with the walls counted in full (`best`) and as last
/// ranked for a full gut (`full_gut`, the order the next such ranking starts from).
#[derive(Default)]
struct Ranked {
    best: Vec<usize>,
    full_gut: Vec<usize>,
}

/// The layers of one eater through the month: its items in the order of the layers, and their places ranked by all the
/// energy they give and by the body matter they give. Filled anew for another eater or cell (`fill`).
#[derive(Default)]
pub(super) struct Menu {
    items: Vec<Item>,
    all: Ranked,
    matter: Ranked,
}

/// What an eater's members do at some stocks of the scheme: the fall a day of each layer's stock (k), its searching
/// time, s a day per member, the walls its members take a s, mol a member (all at the share of the day it eats, `scheme`),
/// and the share of its working time its members are out (`out`: that share of the day it eats).
#[derive(Clone, Default)]
pub(in crate::fauna) struct Rate {
    pub(in crate::fauna) fall: Vec<f64>,
    pub(in crate::fauna) searching: f64,
    pub(in crate::fauna) walls: f64,
    pub(in crate::fauna) out: f64,
    /// The energy a member digests a day, J, and of that the body matter
    pub(in crate::fauna) digested: f64,
    pub(in crate::fauna) matter: f64,
}

/// The rooms `Menu::rate` works in, one set for the whole scheme, a number per item: what a s of search meets of it, kg,
/// what a member digests of a kg, whether a diet takes it, and of each of the two diets of a day the take of it a member
/// makes on it a whole day per kg of its stock.
#[derive(Default)]
pub(super) struct Rooms {
    meet: Vec<f64>,
    value: Vec<Value>,
    on: Vec<bool>,
    each: [Vec<f64>; 2],
}

/// A whole working day on one diet: the time it takes over the time it searches (Holling's disk law), and what a member
/// digests in it, J, the body matter of that, J, and the walls it takes, mol.
#[derive(Clone, Copy, Default)]
struct Day {
    slow: f64,
    digested: f64,
    matter: f64,
    walls: f64,
}

/// What a member digests of a kg of layer `l`, its gut splitting the share `d` of the walls (`digested_per_kg`).
fn item_value(layers: &Forage, l: usize, d: f64) -> Value {
    let (walls, gut) = (layers.walls[l], (layers.chewed, layers.opened));
    let energy = digested_per_kg((layers.energy[l], walls), layers.per_wall, gut, d);
    Value { energy, matter: layers.matter[l] * open_share(walls, gut, d) }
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

impl Ranked {
    /// Ranks the items that give any of the quantity `of` by profit in it.
    fn fill(&mut self, items: &[Item], of: impl Fn(Value) -> f64) {
        self.best.clear();
        self.best.extend((0..items.len()).filter(|&k| of(items[k].value) > 0.0));
        rank(&mut self.best, |k| profit(of(items[k].value), items[k].handle));
        self.full_gut.clone_from(&self.best);
    }

    /// The items the eater takes of this ranking at what it meets (`meet`, kg a s of search), into `on`: the prey model's
    /// zero-one rule (MacArthur and Pianka 1966; Charnov 1976; Stephens and Krebs 1986). An item is met `meet` kg a s and
    /// takes `handle` s a kg to break and gives `of` its `value` J a kg (gross: the heat of digesting it,
    /// `Physics::feeding_heat`, is the same share of every layer's, so it changes no ranking), its walls as far as the gut
    /// splits them (`d`, 1 where all). Items are ranked by their profit, that over handling time, and taken from the best
    /// down while an item's profit is more than the rate of those taken before it, Σ meet value / (1 + Σ meet handle) J a s
    /// (Holling's disk law): an item that pays less than that costs more of the time than it brings. An item that gives
    /// nothing is not taken; one that is not met adds nothing to the rate, and is taken as it is found.
    fn choose(&mut self, items: &[Item], (value, of, d): (&[Value], impl Fn(Value) -> f64, f64), meet: &[f64], on: &mut Vec<bool>) {
        let order = if d == 1.0 {
            &self.best
        } else {
            rank(&mut self.full_gut, |k| profit(of(value[k]), items[k].handle));
            &self.full_gut
        };
        on.clear();
        on.resize(items.len(), false);
        let (mut gain, mut time) = (0.0, 1.0);
        for &k in order {
            let gives = of(value[k]);
            if gives <= 0.0 {
                continue;
            }
            if profit(gives, items[k].handle) <= gain / time {
                break;
            }
            (on[k], gain, time) = (true, gain + meet[k] * gives, time + meet[k] * items[k].handle);
        }
    }
}

impl Menu {
    /// Makes this the menu of eater `x` of the `layers`.
    pub(super) fn fill(&mut self, x: &EaterRef, layers: &Forage) {
        self.items.clear();
        let reached = (0..layers.stock.len()).filter(|&l| x.reach[l] > 0.0 && layers.stock[l] > 0.0);
        self.items.extend(reached.map(|l| Item {
            layer: l,
            prey: layers.prey[l],
            found: layers.prey[l].map_or(x.search, |_| x.hunt * visible(layers.screen[l], x.sight)),
            reach: x.reach[l],
            handle: layers.breaking[l] / x.chew.max(1e-300) + x.kill[l],
            value: item_value(layers, l, 1.0),
        }));
        self.all.fill(&self.items, |v| v.energy);
        self.matter.fill(&self.items, |v| v.matter);
    }

    /// What the members of eater `x`, whose menu this is, do on the ground at stocks `at` of the `layers`, the prey out
    /// as `out` says (`rate`), into `into`: first with its walls counted in full, and where its members would then take
    /// more walls than its gut splits, again with that share of them.
    pub(super) fn rate_by_gut(
        &mut self,
        x: &EaterRef,
        ground: (&Forage, f64),
        (at, out): (&[f64], &[f64]),
        (rooms, into): (&mut Rooms, &mut Rate),
    ) {
        self.rate(x, ground, (at, 1.0, out), (rooms, into));
        if into.walls > x.gut {
            self.rate(x, ground, (at, x.gut / into.walls, out), (rooms, into));
        }
    }

    /// What the members of eater `x`, whose menu this is, do on `area` m² at stocks `at` of the `layers`, its gut
    /// splitting the share `d` of the walls and each prey eater out the share `out` of its working time, into `into`. They
    /// eat on the diet by all the energy, and where that alone leaves body matter lacking, part of the day on the diet by
    /// body matter (`Use::day`).
    fn rate(
        &mut self,
        x: &EaterRef,
        (layers, area): (&Forage, f64),
        (at, d, out): (&[f64], f64, &[f64]),
        (rooms, into): (&mut Rooms, &mut Rate),
    ) {
        let found = |it: &Item| it.prey.map_or(it.found, |e| it.found * out[e]);
        rooms.meet.clear();
        rooms.meet.extend(self.items.iter().map(|it| found(it) * it.reach * at[it.layer] / area));
        rooms.value.clear();
        rooms.value.extend(self.items.iter().map(|it| if d == 1.0 { it.value } else { item_value(layers, it.layer, d) }));
        self.all.choose(&self.items, (&rooms.value, |v| v.energy, d), &rooms.meet, &mut rooms.on);
        let first = self.day(x, (layers, area), (at, out), rooms, 0);
        let diet = |day: Day| (day.digested - day.matter, day.matter);
        let (mut t1, met) = x.usable.alone(diet(first), 1.0);
        let (mut second, mut t2) = (Day::default(), 0.0);
        if !met {
            self.matter.choose(&self.items, (&rooms.value, |v| v.matter, d), &rooms.meet, &mut rooms.on);
            second = self.day(x, (layers, area), (at, out), rooms, 1);
            // (No time is spent on looking for what no layer here holds.)
            let other = if second.matter > 0.0 { diet(second) } else { (0.0, 0.0) };
            [t1, t2] = x.usable.day([diet(first), other], 1.0);
        }
        into.fall.clear();
        into.fall.resize(layers.stock.len(), 0.0);
        self.items.iter().zip(&rooms.each[0]).for_each(|(it, k)| into.fall[it.layer] = x.n * k * t1);
        if t2 > 0.0 {
            self.items.iter().zip(&rooms.each[1]).for_each(|(it, k)| into.fall[it.layer] += x.n * k * t2);
        }
        let searching = |day: Day, t: f64| if t > 0.0 { t * x.busy / day.slow } else { 0.0 };
        into.searching = searching(first, t1) + searching(second, t2);
        into.out = t1 + t2;
        into.walls = (t1 * first.walls + t2 * second.walls) / DAY;
        into.digested = t1 * first.digested + t2 * second.digested;
        into.matter = t1 * first.matter + t2 * second.matter;
    }

    /// A whole day of eater `x` on the diet of the items `rooms.on`, its take per kg of each item's stock into the
    /// `rooms.each` of the diet `diet`.
    fn day(&self, x: &EaterRef, (layers, area): (&Forage, f64), (at, out): (&[f64], &[f64]), rooms: &mut Rooms, diet: usize) -> Day {
        let Rooms { meet, value, on, each } = rooms;
        let found = |it: &Item| it.prey.map_or(it.found, |e| it.found * out[e]);
        let slow = 1.0 + self.items.iter().enumerate().filter(|&(k, _)| on[k]).map(|(k, it)| meet[k] * it.handle).sum::<f64>();
        let each = &mut each[diet];
        each.clear();
        each.extend(self.items.iter().zip(on).map(|(it, &mut on)| if on { x.busy * found(it) * it.reach / area / slow } else { 0.0 }));
        // (In one pass, each sum from the start `Iterator::sum` takes, so that it keeps its bits.)
        let (mut digested, mut matter, mut walls) = (-0.0, -0.0, -0.0);
        for (k, it) in self.items.iter().enumerate() {
            let kg = each[k] * at[it.layer];
            digested += kg * value[k].energy;
            matter += kg * value[k].matter;
            walls += kg * layers.walls[it.layer];
        }
        Day { slow, digested, matter, walls }
    }
}
