//! A slot's season in its month (laws.md 3): whether its leaves pay what they cost to keep, its upkeep, and the
//! leaves it sheds, in a season it would cost more to keep them through than to build them anew and in its own shade
//! (`pay`). Each reads the slot's crown in the canopy (`Slot::layer`), whatever slots share it.

use super::budget::SHED;
use super::grow::{Books, Slot};
use super::upkeep::{keep_per_kg, upkeep};
use super::{Cover, Parts, FUEL, NP, SLOTS, SOFT, WALL};
use crate::life::{PHASE, SPENT};
use crate::{Counters, World};

/// Each slot of cover `c` in `order` over `dt` at `t` K, its fine roots leaving it 1 − `Slot::roots` of what a leaf gains: it is in
/// season while what its top leaves gain, less its fine roots, pays what a kg of leaf and the walls that feed it cost to
/// keep for the month (`keep_per_kg`) and the share `f` of a kg's building that this month's coldest night freezes
/// (`leaf_limit`), `f` times `rebuild`. Out of season it drops first, before it pays the month's upkeep, the leaves it
/// would cost more to keep through the months it expects without gain (`Cover::idle`) than to build anew, and those its
/// fuel could not keep through them (`shed`). Of the leaves left the share its leaves' frost limit freezes beyond what
/// its plants' limit takes of them with the plants in `upkeep` dies of the night (`PHASE`), shed as the others are,
/// each leaf once. It pays its upkeep (`upkeep`), what it lost counted in `counts`; in season
/// a layer whose one more kg would not pay its keep at the bottom of its layer (of its slot `s`) lies in its own shade
/// and is shed; its balance over about a year moves by what it stored (`stored`) less its upkeep. Its top and its depth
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
        let keep = keep_per_kg(w, c, p, x, (&s[x], dt));
        let net = (1.0 - s[x].roots).max(f64::MIN_POSITIVE);
        s[x].frozen = super::frozen(ph, melt, s[x].dna.frost, t);
        let (leaf, night) = (s[x].leaf, super::frozen(ph, melt, super::leaf_limit(ph, melt, &c.genes[x]), t));
        season[x] = s[x].gain * net * s[x].layer.exp() > keep + night * rebuild;
        if !season[x] {
            // What its fuel can pay: keeping a kg through the months it expects, this one at least.
            let fuel = c.mol[x][FUEL].max(0.0) * e[FUEL] / (s[x].living * keep * months.max(1.0)).max(f64::MIN_POSITIVE);
            let shed = shed(c, (ph, &mm), x, &s[x], (floor(keep, (keep, rebuild), Some(months)) / net, fuel));
            shed_to(ph, c, (x, rho), (b, counts), (p, &mm, e), (shed, SPENT));
            s[x] = after_shed(ph, c, (&mm, rho), x, s[x]);
        }
        // Of the leaves of the plants that survive: the share left of the leaves' frozen share after the plants' own.
        let bare = (night - s[x].frozen) / (1.0 - s[x].frozen).max(f64::MIN_POSITIVE);
        if bare > 0.0 {
            let shed = shed(c, (ph, &mm), x, &s[x], (0.0, 1.0 - bare));
            shed_to(ph, c, (x, rho), (b, counts), (p, &mm, e), (shed, PHASE));
            s[x] = after_shed(ph, c, (&mm, rho), x, s[x]);
        }
        s[x].fell = if leaf > 0.0 { 1.0 - s[x].leaf / leaf } else { 0.0 };
        let (lost, cost) = upkeep(w, c, p, x, &mut s[x], dt, b);
        counts.cover_lost.iter_mut().zip(lost).for_each(|(a, l)| *a += l);
        pays[x] = s[x].gain * net > keep;
        c.full[x] = !pays[x];
        if !pays[x] && season[x] {
            let shed = shed(c, (ph, &mm), x, &s[x], (floor(keep, (keep, rebuild), None) / net, 1.0));
            shed_to(ph, c, (x, rho), (b, counts), (p, &mm, e), (shed, SPENT));
        }
        // Its balance over about a year: what it stored less its upkeep, per kg.
        c.net[x] += (((stored[x] - cost) / s[x].built) as f32 - c.net[x]) / year;
    }
    (pays, season)
}

/// What slot `x` of cover `c` shed, `shed` mol of each part of its soft tissue (`life::SOFT`) and of the walls of its
/// leaves (`Cover::leaf_walls`), is counted as lost to `cause` (`SPENT` or `PHASE`). Where its plants stand no taller than `surface_m` (its walls of density `rho`) the dead leaves stay
/// standing on them, cured, among the cover's own (`Cover::cured`), as the dead leaves of herbs stay on their stems
/// through a dry season; the leaves of taller plants fall at once to its remains, booked (`SHED`).
fn shed_to(
    ph: &crate::Physics,
    c: &mut Cover,
    (x, rho): (usize, f64),
    (b, counts): (&mut Books, &mut Counters),
    (p, mm, e): (&Parts, &[f64; NP], &[f64; NP]),
    (shed, cause): ([f64; NP], u8),
) {
    counts.cover_lost[cause as usize] += SOFT.iter().chain(&[WALL]).map(|&q| shed[q] * mm[q]).sum::<f64>();
    let stands = c.height(ph, mm, rho, x) <= ph.surface_m;
    for q in SOFT.into_iter().chain([WALL]) {
        if stands {
            c.cured[q] += shed[q];
        } else {
            b.dead[p.sub[q]] += shed[q];
            b.budget[SHED] -= shed[q] * e[q];
        }
    }
}

/// What slot `x` of cover `c` is after it shed some of its living cover: its built and living cover, capture area, what
/// of that absorbs and its conducting walls (`stand::sapwood`) by what it holds now, its walls of density `rho`.
fn after_shed(ph: &crate::Physics, c: &Cover, (mm, rho): (&[f64; NP], f64), x: usize, s: Slot) -> Slot {
    let k = if s.living > 0.0 { c.living(mm, x) / s.living } else { 0.0 };
    let (leaf, height) = (s.leaf * k, c.lift(ph, mm, rho, x));
    Slot {
        built: c.built(mm, x),
        living: c.living(mm, x),
        leaf,
        abs: s.abs * k,
        sapwood: super::stand::sapwood(ph, (leaf, height), c.walls(ph, mm, x), rho),
        ..s
    }
}

/// The least a layer of a slot's leaves must gain a month, J per kg of living cover, to be kept (Kikuzawa 1991): a leaf
/// is kept while what it loses until it pays again costs less than building it anew, `rebuild` J a kg
/// (`Parts::living_cost`). In season (`months` None: its top leaves pay) a layer that does not pay lies in its own
/// canopy's shade and pays no more, so it must pay its month's upkeep, `per_kg` J a kg. Out of season none of its
/// leaves pay until the season comes back, after the months it expects without gain (`Cover::idle`), over which a kg
/// costs `keep` J a month to keep: it keeps those whose loss over them is less than `rebuild`.
fn floor(per_kg: f64, (keep, rebuild): (f64, f64), months: Option<f64>) -> f64 {
    match months {
        None => per_kg,
        Some(m) => keep - rebuild / m.max(f64::MIN_POSITIVE),
    }
}

/// Slot `x` of cover `c`, whose lowest leaves do not pay for themselves (`Cover::full`), sheds the living cover of the
/// layers of its canopy that gain less than `floor` J a kg (`floor`), as a canopy drops its leaves below its
/// compensation point (Monsi and Saeki 1953; Hirose 2005) and drops them all for a season it would cost more to keep
/// them through than to build them anew (Kikuzawa 1991): its light falls as e^-z with the capture area z above a leaf
/// in its layer (`Slot::layer`, whatever slots hold it, each leaf as deep in it as any), so what one more kg would gain
/// at depth z is its gain at its bottom (`Slot::gain`) times e^(y - z), y the layer's whole depth, and the share of its
/// leaves deeper than where that falls to `floor` goes; of the rest it keeps no more than the share `most` (out of
/// season, those its fuel can keep through the months it expects: what it cannot pay for it drops as leaves rather than
/// die of it as whole plants). A slot that gains nothing keeps all its leaves or none by `floor`, as its layers are
/// alike. Returns the mol shed of each part of its soft tissue (`life::SOFT`: its body matter and what that holds, to
/// its remains) and of the walls of its leaves, as many as its leaves hold of them; its stems, its fuel and its plants
/// stay.
fn shed(c: &mut Cover, (ph, mm): (&crate::Physics, &[f64; NP]), x: usize, s: &Slot, (floor, most): (f64, f64)) -> [f64; NP] {
    let y = s.layer;
    if y <= 0.0 || (floor <= 0.0 && most >= 1.0) {
        return [0.0; NP];
    }
    let paid = match floor {
        f if f <= 0.0 => 1.0,
        _ if s.gain <= 0.0 => 0.0,
        f => ((y + (s.gain / f).ln()) / y).clamp(0.0, 1.0),
    };
    let keep = paid.min(most);
    let mut m = [0.0; NP];
    m[WALL] = c.leaf_walls(ph, mm, x) * (1.0 - keep);
    c.mol[x][WALL] -= m[WALL];
    for q in SOFT {
        m[q] = c.mol[x][q].max(0.0) * (1.0 - keep);
        c.mol[x][q] -= m[q];
    }
    m
}
