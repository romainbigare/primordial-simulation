//! A slot's season in its month (laws.md 3): whether its leaves pay what they cost to keep, its upkeep, and the
//! leaves it drops, in a season it would cost more to keep them through than to build them anew (`pay`), and the
//! living cover it sheds in its own shade. Each reads the slot's crown in the canopy (`Slot::layer`), whatever slots
//! share it.

use super::budget::SHED;
use super::grow::{Books, Slot};
use super::upkeep::{keep_per_kg, upkeep};
use super::{Cover, Parts, FUEL, NP, SLOTS, SOFT, WALL};
use crate::life::{PHASE, SPENT};
use crate::{Counters, World};

/// Each slot of cover `c` in `order` over `dt` at `t` K, its fine roots leaving it 1 − `Slot::roots` of what a leaf gains: it is in
/// season while what its top leaves gain, less its fine roots, pays what a kg of leaf and the walls that feed it cost to
/// keep for the month (`keep_per_kg`) and the share of the leaves' building that this month's coldest night freezes
/// (`leaf_limit`), that share of the leaves' rebuild. Out of season it drops first, before it pays the month's upkeep, its leaves
/// (`drop_leaves`) that would cost more to keep through the months it expects without gain (`Cover::idle`) than to
/// build anew, and those its fuel could not keep through them (`kept`); its rest stays. Of the leaves left, the share their frost
/// limit freezes beyond what its plants' limit takes of them with the plants (in `upkeep`) dies of the night (`PHASE`),
/// dropped as the others are, each leaf once. It pays its upkeep (`upkeep`),
/// what it lost counted in `counts`; in season
/// a layer whose one more kg would not pay its keep at the bottom of its layer (of its slot `s`) lies in its own shade
/// and is shed, with the living tissue of the branches that bear it (`remove`); its balance over about a year moves by what it stored (`stored`) less its upkeep. Its top and its depth
/// are its crown's in the canopy (`Slot::layer`), whatever slots share that crown, so a stand cut into slots keeps its
/// season and sheds as the whole. Its parts `p` hold `e` J a mol. Returns whether each pays and whether each is in season.
pub(super) fn pay(
    w: &World,
    c: &mut Cover,
    (p, e): (&Parts, &[f64; NP]),
    (s, stored): (&mut [Slot; SLOTS], &[f64; SLOTS]),
    order: &[usize],
    (t, dt): (f64, f64),
    (b, counts): (&mut Books, &mut Counters),
) -> ([bool; SLOTS], [bool; SLOTS]) {
    let (chem, ph) = (&w.chem, &w.cfg.phys);
    let (mm, rho) = (p.mm(chem), chem.subs[p.sub[WALL]].density[0]);
    let (year, rebuild) = (w.cfg.months_per_year as f32, p.living_cost(chem, ph));
    let melt = chem.subs[p.liquid].melt;
    // The months its kinds expect without gain: those of the last year its ground held nothing for roots (`Cover::idle`).
    let months = c.idle as f64 * w.cfg.months_per_year as f64;
    let (mut pays, mut season) = ([false; SLOTS], [false; SLOTS]);
    for &x in order {
        let (keep, rest) = keep_per_kg(w, c, p, x, (&s[x], dt));
        let net = (1.0 - s[x].roots).max(f64::MIN_POSITIVE);
        // The plants' frozen share (`upkeep` reads it), and the leaves' at their own limit (`leaf_limit`).
        s[x].frozen = super::frozen(ph, melt, s[x].dna.frost, t);
        let (leaf, night) = (s[x].leaf, super::frozen(ph, melt, super::leaf_limit(ph, melt, &c.genes[x]), t));
        let part = super::leaf_part(&c.genes[x]);
        season[x] = s[x].top_gain * net > keep + night * part * rebuild;
        if !season[x] {
            // Of a kg of living cover in full leaf, the leaves are the share `part`; dropping them saves what they cost to
            // keep, all but the basal upkeep of the rest, and costs a rebuild of their mass alone.
            let (leaf_keep, rest_keep) = (keep - rest * (1.0 - part), rest * (s[x].living - s[x].lit * part));
            // What its fuel can pay of the leaves' keep through the months it expects, after its rest's.
            let fuel = c.mol[x][FUEL].max(0.0) * e[FUEL] / months.max(1.0);
            let fuel = ((fuel - rest_keep) / (s[x].lit * leaf_keep).max(f64::MIN_POSITIVE)).clamp(0.0, 1.0);
            let floor = floor(leaf_keep, (leaf_keep, part * rebuild), Some(months)) / net;
            let drop = 1.0 - kept(&s[x], floor, fuel);
            let shed = drop_leaves(c, (ph, &mm), x, &s[x], drop);
            shed_to(ph, c, (x, rho), (b, counts), (p, &mm, e), (shed, SPENT));
            s[x] = after_shed(ph, c, (&mm, rho), x, s[x], 1.0 - drop);
        }
        // Of the leaves of the plants that stay: the share left of the leaves' frozen share after the plants' own.
        let bare = (night - s[x].frozen) / (1.0 - s[x].frozen).max(f64::MIN_POSITIVE);
        if bare > 0.0 {
            let shed = drop_leaves(c, (ph, &mm), x, &s[x], bare);
            shed_to(ph, c, (x, rho), (b, counts), (p, &mm, e), (shed, PHASE));
            s[x] = after_shed(ph, c, (&mm, rho), x, s[x], 1.0 - bare);
        }
        s[x].fell = if leaf > 0.0 { 1.0 - s[x].leaf / leaf } else { 0.0 };
        let (lost, cost) = upkeep(w, c, p, x, &mut s[x], dt, b);
        counts.cover_lost.iter_mut().zip(lost).for_each(|(a, l)| *a += l);
        pays[x] = s[x].gain * net > keep;
        c.full[x] = !pays[x];
        if !pays[x] && season[x] {
            let shed = remove(c, (ph, &mm), x, 1.0 - kept(&s[x], floor(keep, (keep, rebuild), None) / net, 1.0));
            shed_to(ph, c, (x, rho), (b, counts), (p, &mm, e), (shed, SPENT));
        }
        // Its balance over about a year: what it stored less its upkeep, per kg.
        c.net[x] += (((stored[x] - cost) / s[x].built) as f32 - c.net[x]) / year;
    }
    (pays, season)
}

/// What slot `x` of cover `c` shed, `shed` mol of each part of its soft tissue (`life::SOFT`) and of the walls of its
/// leaves (`Cover::leaf_walls`), is counted as lost to `cause` (`SPENT` or `PHASE`). Plants no taller than `surface_m`
/// (their walls of density `rho`) keep their share as cured leaves (`Cover::cured`), as herbs keep dead leaves on
/// their stems through a dry season. The leaves of taller plants fall at once to the remains, booked (`SHED`).
fn shed_to(
    ph: &crate::Physics,
    c: &mut Cover,
    (x, rho): (usize, f64),
    (b, counts): (&mut Books, &mut Counters),
    (p, mm, e): (&Parts, &[f64; NP], &[f64; NP]),
    (shed, cause): ([f64; NP], u8),
) {
    counts.cover_lost[cause as usize] += SOFT.iter().chain(&[WALL]).map(|&q| shed[q] * mm[q]).sum::<f64>();
    let short = c.sizes(ph, mm, x).surface_groups(ph, rho);
    let standing = short.iter().zip(&c.other_share[x]).map(|(group, share)| group * share).sum::<f64>().clamp(0.0, 1.0);
    for q in SOFT.into_iter().chain([WALL]) {
        let cured = shed[q] * standing;
        let ground = shed[q] - cured;
        c.cured[q] += cured;
        b.dead[p.sub[q]] += ground;
        b.budget[SHED] -= ground * e[q];
    }
}

/// What slot `x` of cover `c` is after it dropped leaves, `to` of its capture area left: its built and living cover by
/// what it holds now, its capture area, the living cover that stands for and what of that absorbs by `to`, and its
/// conducting walls (`stand::sapwood`), its walls of density `rho`.
fn after_shed(ph: &crate::Physics, c: &Cover, (mm, rho): (&[f64; NP], f64), x: usize, s: Slot, to: f64) -> Slot {
    let (leaf, height) = (s.leaf * to, c.lift(ph, mm, rho, x));
    Slot {
        built: c.built(mm, x),
        living: c.living(mm, x),
        leaf,
        lit: s.lit * to,
        sapwood: super::stand::sapwood(ph, (leaf, height), c.walls(ph, mm, x), rho),
        ..s
    }
}

/// The least a layer of a slot's leaves must gain a month, J per kg of the living cover they stand for, to be kept (Kikuzawa 1991): a leaf
/// is kept while what it loses until it pays again costs less than building it anew, `rebuild` J a kg
/// (`Parts::living_cost`). In season (`months` None: its top leaves pay) a layer that does not pay lies in its own
/// canopy's shade and pays no more, so it must pay its month's upkeep, `per_kg` J a kg. Out of season none of its
/// leaves pay until the season comes back, after the months it expects without gain (`Cover::idle`), over which a kg
/// costs `keep` J a month to keep: it keeps those whose loss over them is less than `rebuild` (out of season both are the leaves' share of a
/// kg of living cover, `Cover::leaf_mass`).
fn floor(per_kg: f64, (keep, rebuild): (f64, f64), months: Option<f64>) -> f64 {
    match months {
        None => per_kg,
        Some(m) => keep - rebuild / m.max(f64::MIN_POSITIVE),
    }
}

/// The share of the leaves of a slot `s` that it keeps, where a layer of its canopy must gain `floor` J a kg of living
/// cover to be kept (`floor`), as a canopy drops its leaves below its compensation point (Monsi and Saeki 1953; Hirose
/// 2005) and drops them all for a season it would cost more to keep them through than to build them anew (Kikuzawa
/// 1991): its light falls as e^-z with the capture area z above a leaf in its layer (`Slot::layer`, whatever slots hold
/// it, each leaf as deep in it as any), so what one more kg would gain at depth z is its gain at its bottom (`Slot::gain`)
/// times e^(y - z), y the layer's whole depth, and the share of its leaves deeper than where that falls to `floor` goes;
/// of the rest it keeps no more than `most`, the share its fuel can keep out of season. The light reaction measures
/// the gain at the top and base of the crown after the capacity limit. A compensation point between those levels
/// follows the incident light's decline through the layer (`Slot::layer`).
fn kept(s: &Slot, floor: f64, most: f64) -> f64 {
    let y = s.layer;
    if y <= 0.0 || (floor <= 0.0 && most >= 1.0) {
        return 1.0;
    }
    let paid = match floor {
        f if f <= 0.0 => 1.0,
        f if s.gain >= f => 1.0,
        f if s.top_gain < f => 0.0,
        f => ((s.top_potential / f).ln() / y).clamp(0.0, 1.0),
    };
    paid.min(most)
}

/// Slot `x` of cover `c` takes the share `j` of its living cover off: in its own shade (`Cover::full`) the layers that do not
/// pay and the living tissue of the branches that bear them, as a crown prunes itself, its leaves as full as they were
/// (`Cover::in_leaf`), where `drop_leaves` is a loss of leaves alone. Of each part of its soft tissue (`life::SOFT`:
/// its body matter and what that holds) and of the walls of its leaves, as many as its body matter holds of them
/// (`Cover::leaf_walls`). Returns the mol of each part; its stems, its fuel and its plants stay.
fn remove(c: &mut Cover, (ph, mm): (&crate::Physics, &[f64; NP]), x: usize, j: f64) -> [f64; NP] {
    let mut m = [0.0; NP];
    m[WALL] = c.leaf_walls(ph, mm, x) * j;
    c.mol[x][WALL] -= m[WALL];
    for q in SOFT {
        m[q] = c.mol[x][q].max(0.0) * j;
        c.mol[x][q] -= m[q];
    }
    m
}

/// Slot `x` of cover `c` drops the share `drop` of its leaves (`kept`): the living cover they are, with the walls of
/// them, goes (`remove`), and the share of full leaves it holds falls by it (`Cover::in_leaf`). Its rest, the living
/// stem tissue and the fine roots' living tissue, stays and pays its upkeep. Returns the mol shed of each part.
fn drop_leaves(c: &mut Cover, at: (&crate::Physics, &[f64; NP]), x: usize, s: &Slot, drop: f64) -> [f64; NP] {
    if drop <= 0.0 || s.living <= 0.0 {
        return [0.0; NP];
    }
    let share = drop * c.leaf_mass(at.1, x) / s.living;
    c.in_leaf[x] *= (1.0 - drop) as f32;
    remove(c, at, x, share)
}
