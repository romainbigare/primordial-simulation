//! What becomes of the ponds when the samples are built anew: which pond of the samples before each new one came from
//! (`came_from`), what each cell's parts of the bodies hold (`held_by_pond`), whether each body stands full
//! (`spilling`), and the discharge carried onto the new ways after edits (`reroute`).

use crate::flow::{curve, scratch::Holding, Scratch};
use crate::space::{network::NONE, samples::Samples};
use crate::World;

/// What runs through each sample (`World::discharge`, a mean over about a year) carried onto the samples' ways as
/// built again after edits (`reshape`), so the channels run where the ground now sends them: what each sample adds of
/// its own (what runs through it less what runs into it down the ways of the samples `old`) runs down the ways of the
/// samples `new`, each before the one it runs to, as the runoff's pass sums it (`runoff::discharge`). A pond's samples
/// keep what reaches them. A pond that keeps its pass (it came from a pond of `old` with that pass, `came_from`) lets
/// over it what it did, which stays in what its pass adds of its own; every other pond passes on what comes into it
/// from its pass, as a mean over the years does (a body fills first, then spills, and then all that comes in runs
/// through) once its body is full (`full`, `spilling`): a hollow the edits made that its liquid does not fill, a crater
/// or a pit, or a valley dammed, takes all that comes into it till it fills, and the channels past its pass run dry;
/// and a pond of `old` that no pond keeps the pass of no longer lets anything over it: what came into it (what
/// reached its samples), at most what its pass adds of its own, is taken off that pass. So what a pond passes on is
/// counted once. `from`: the pond of `old` each pond of `new` came from (`came_from`).
pub(super) fn reroute(w: &mut World, (old, new): (&Samples, &Samples), (from, full): (&[u32], &[bool])) {
    w.forks.clear();
    let secondary = std::mem::take(&mut w.fork_means);
    let n = old.h.len();
    if w.discharge.len() != n || new.h.len() != n {
        return;
    }
    let passes = |s: &Samples, k: usize| s.pond[k] == NONE && s.to[k] != NONE;
    let mut q: Vec<f64> = w.discharge.iter().map(|&d| d as f64).collect();
    for k in (0..n).filter(|&k| passes(old, k)) {
        q[old.to[k] as usize] -= w.discharge[k] as f64;
    }
    // The primary subtraction charged the whole discharge to one neighbour. Correct it for
    // liquid that reached the other neighbour, before limiting the local supply to zero.
    for ((from, via), through) in secondary {
        let (from, via) = (from as usize, via as usize);
        if from < n && via < n && passes(old, from) {
            q[old.to[from] as usize] += through as f64;
            q[via] -= through as f64;
        }
    }
    q.iter_mut().for_each(|v| *v = v.max(0.0));
    // The ponds that keep their pass, of `new` and of `old` (the open low ground has none).
    let kept: Vec<bool> =
        new.ponds.iter().zip(from).map(|(p, &o)| p.pass != NONE && o != NONE && old.ponds[o as usize].pass == p.pass).collect();
    let mut kept_old = vec![false; old.ponds.len()];
    from.iter().zip(&kept).filter(|p| *p.1).for_each(|(&o, _)| kept_old[o as usize] = true);
    let mut came = vec![0.0; old.ponds.len()];
    (0..n).filter(|&k| old.pond[k] != NONE).for_each(|k| came[old.pond[k] as usize] += w.discharge[k] as f64);
    for (o, pond) in old.ponds.iter().enumerate().filter(|&(o, p)| p.pass != NONE && !kept_old[o]) {
        let at = pond.pass as usize;
        q[at] -= came[o].min(q[at]);
    }
    // What comes into each pond that does not keep its pass runs on from that pass. A pond's samples come before its
    // pass up the flood's order, as do those that run into them.
    let mut at_pass: std::collections::BTreeMap<usize, Vec<usize>> = Default::default();
    for (p, pond) in new.ponds.iter().enumerate().filter(|&(p, pond)| pond.pass != NONE && !kept[p]) {
        at_pass.entry(pond.pass as usize).or_default().push(p);
    }
    let mut into = vec![0.0; new.ponds.len()];
    for &k in new.order.iter().rev() {
        let k = k as usize;
        if let Some(ps) = at_pass.get(&k) {
            ps.iter().filter(|&&p| full[p]).for_each(|&p| q[k] += into[p]);
        }
        if new.pond[k] != NONE {
            into[new.pond[k] as usize] += q[k];
        } else if new.to[k] != NONE {
            q[new.to[k] as usize] += q[k];
        }
    }
    w.discharge = q.into_iter().map(|v| v as f32).collect();
}

/// Whether the body of each pond of the samples as built stands full to its pass (`body_levels`, `basin::spills`), by
/// the ponds' numbers; a pond of no body as full (all it gets runs on).
pub(super) fn spilling(w: &World, s: &Scratch) -> Vec<bool> {
    let mut full = vec![true; w.terrain_samples().ponds.len()];
    for (body, level) in s.bodies.list.iter().zip(body_levels(w, s)) {
        full[body.pond as usize] = crate::flow::basin::spills(level, body.level);
    }
    full
}

/// Each body's level: what its parts hold (the saved state) at one level over their samples (`level::level_over`), each
/// cell's at its ground found from its amounts (`World::ground_z`), no higher than its pass; so a loaded world finds
/// the same, as it reads no cache of the run.
pub(super) fn body_levels(w: &World, s: &Scratch) -> Vec<f64> {
    s.bodies
        .list
        .iter()
        .map(|body| {
            let parts: Vec<(&curve::Part, f64)> =
                body.cells.iter().zip(&body.part).map(|(&i, &q)| (&s.curves[i as usize].parts[q], w.ground_z(i as usize))).collect();
            let held: f64 = body.cells.iter().zip(&body.part).map(|(&i, &q)| s.state.held[i as usize].m3[q]).sum();
            crate::flow::level::level_over(&parts, held, None).min(body.level)
        })
        .collect()
}

/// What each cell's parts of the bodies hold after a build: a part of a new pond takes what the cell's part of the old
/// pond it came from held (`came_from`), and a part that came from none of the cell's parts holds none yet (a pond new
/// to the cell fills from what comes into it, not from the liquid of the parts beside it); a cell some of whose parts
/// before no part takes takes `curve::first_held_at`. `from` the pond each pond came from (`came_from`); `was` the ponds
/// of each cell's parts before, `held` what they held.
pub(super) fn held_by_pond(s: &Scratch, from: &[u32], (was, held): (&[Vec<u32>], Vec<Holding>)) -> Vec<Holding> {
    s.curves
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let matched: Option<Vec<f64>> = was.get(i).zip(held.get(i)).and_then(|(before, h)| {
                let at = |q: u32| before.iter().position(|&p| from[q as usize] == p);
                let places: Vec<Option<usize>> = c.ponds().iter().map(|p| at(p.pond)).collect();
                (0..before.len()).all(|q| places.contains(&Some(q))).then(|| places.iter().map(|q| q.map_or(0.0, |q| h.m3[q])).collect())
            });
            matched.map_or_else(|| curve::first_held_at(s, i), |m3| curve::held_by(c, m3))
        })
        .collect()
}

/// Of each pond of the samples `new`, the pond of the samples `old` that held most of its samples, where that pond is
/// the one that most of no other new pond came from (`NONE` for none): one to one.
pub(super) fn came_from(old: &Samples, new: &Samples) -> Vec<u32> {
    let mut counts: Vec<std::collections::BTreeMap<u32, u32>> = vec![Default::default(); new.ponds.len()];
    // (Counted by runs of samples of one pair of ponds, as the samples of a pond lie in rows.)
    let mut run: Option<((u32, u32), u32)> = None;
    let pairs = new.pond.iter().zip(&old.pond).filter(|p| *p.0 != NONE && *p.1 != NONE).map(|(&q, &p)| (q, p));
    for pair in pairs.map(Some).chain([None]) {
        match (run, pair) {
            (Some((at, m)), Some(p)) if at == p => run = Some((at, m + 1)),
            _ => {
                if let Some(((q, p), m)) = run {
                    *counts[q as usize].entry(p).or_default() += m;
                }
                run = pair.map(|p| (p, 1));
            }
        }
    }
    let best: Vec<u32> = counts.iter().map(|c| c.iter().max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0))).map_or(NONE, |p| *p.0)).collect();
    let mut taken = vec![0u32; old.ponds.len()];
    best.iter().filter(|&&p| p != NONE).for_each(|&p| taken[p as usize] += 1);
    best.iter().map(|&p| if p != NONE && taken[p as usize] == 1 { p } else { NONE }).collect()
}

/// Keep a secondary link through a scheduled build only while both arms still descend to
/// the same junction along the same samples. Return a retired arm's mean to the former
/// primary path up to (excluding) that junction. Nothing changes farther downstream.
pub(super) fn branches(w: &mut World, old: &Samples, new: &Samples) {
    let path = |first: u32| {
        std::iter::successors(Some(first), |&k| (k != NONE).then(|| old.to[k as usize]))
            .take(super::super::runoff::forks::REACH)
            .take_while(|&k| k != NONE)
            .map(|k| k as usize)
            .collect::<Vec<_>>()
    };
    w.fork_means.retain(|&(from, via), mean| {
        let k = from as usize;
        let main = path(old.to[k]);
        let side = path(via);
        let Some(&join) = side.iter().find(|a| main.contains(a)) else { return false };
        let same = |arm: &[usize]| {
            new.h[k] > new.h[arm[0]]
                && arm
                    .iter()
                    .take_while(|&&a| a != join)
                    .all(|&a| new.pond[a] == NONE && new.to[a] == old.to[a] && new.h[a] > new.h[old.to[a] as usize])
        };
        if new.to[k] == old.to[k] && new.pond[k] == NONE && new.pond[join] == NONE && same(&main) && same(&side) {
            return true;
        }
        for (arm, delta) in [(main, *mean), (side, -*mean)] {
            for a in arm.into_iter().take_while(|&a| a != join) {
                w.discharge[a] = (w.discharge[a] + delta).max(0.0);
            }
        }
        false
    });
    w.forks.retain(|f| w.fork_means.contains_key(&(f.from, f.via)));
}
