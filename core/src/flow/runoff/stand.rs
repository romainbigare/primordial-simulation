//! The bodies of standing liquid brought each to one level.

use super::*;

/// A body's part in a cell as its level reads it: the part, its cell's mean surface, m, the area its liquid covers
/// now, m², and what the pores of the ground it comes to cover lack, m, and what the cell's own pores give them first,
/// m³ (`parts::pores_first`).
pub(super) type Ground<'a> = (&'a Part, f64, f64, [f64; 2]);

/// The area of cell `i`'s part `q` of a body its liquid covers now, m²: of a cell of parts, the share of the ground
/// under its liquid as its last solve left it (`parts::Parts::wet`, which `moves::strip` moves from), by what each of its
/// parts covers at what stands now; of a node that is one, what the part covers at what stands now.
pub(super) fn covered(s: &Scratch, i: usize, q: usize) -> f64 {
    let c = &s.curves[i];
    let now: Vec<f64> = c.parts.iter().zip(s.fill(i).shares(standing(s, i))).map(|(p, v)| p.under(p.level(v))).collect();
    let all: f64 = now.iter().sum();
    match under_liquid(s, i) {
        Some(wet) if all > 0.0 => wet * c.area() * now[q] / all,
        Some(wet) => wet * c.area() / now.len() as f64,
        None => now[q],
    }
}

/// The level of a body whose parts `parts` hold `vol` m³, looked for about `near`, m, no higher than `pass`; what the pores of the ground each
/// part newly covers take of it, m³, as they fill first (`parts::pores_first`); and whether it stands over its pass.
/// What its samples hold under a level and what those pores take both grow with the level: the level is where they
/// take `vol` (`level::level_with`); where it stands at a height of samples whose pores take more than is left, what is
/// left goes to those pores, by what each takes there.
pub(super) fn body_level(parts: &[Ground], vol: f64, (near, pass): (Option<f64>, f64)) -> (f64, Vec<f64>, bool) {
    let over: Vec<(&Part, f64)> = parts.iter().map(|g| (g.0, g.1)).collect();
    let soaks = |q: usize, under: f64| soaks(&parts[q], under);
    let soak = |x: f64| over.iter().enumerate().map(|(q, &(p, z))| soaks(q, p.under(x - z))).collect::<Vec<f64>>();
    match level_with(&over, vol, near, soaks) {
        Level::At(x) | Level::Step(x, _) if x > pass => (pass, soak(pass), true),
        Level::At(x) => (x, soak(x), false),
        Level::Step(lo, hi) => {
            let (below, above) = (soak(lo), soak(hi));
            let stands: f64 = over.iter().map(|&(p, z)| p.volume(lo - z)).sum();
            let (left, step) = (vol - stands - below.iter().sum::<f64>(), above.iter().zip(&below).map(|(a, b)| a - b).sum::<f64>());
            let taken =
                below.iter().zip(&above).map(|(b, a)| b + if step > 0.0 { (a - b) * (left / step).clamp(0.0, 1.0) } else { 0.0 }).collect();
            (lo, taken, false)
        }
    }
}

/// What the pores of the ground part `g` newly covers take where its liquid covers `under` m², m³: what they lack over
/// what the cell's own pores give them first (`parts::pores_first`).
pub(super) fn soaks(g: &Ground, under: f64) -> f64 {
    let (_, _, now, [dry, own]) = *g;
    ((under - now).max(0.0) * dry - own).max(0.0)
}

/// The bodies in order (`Bodies::list`), each brought to one level: what its parts hold (`Held::part`) stands at one
/// level over their samples, no higher than its pass, the pores of the ground it newly covers filling first
/// (`body_level`); each cell whose part holds more than its samples hold under that level gives the share of its liquid
/// over it, mixed, to those that hold less (`share_out`), and what is over the pass leaves for the cell and the part
/// its pass's way reaches, mixed, and into the samples' ways at the pass. Each part then holds what its samples hold
/// under its body's level. Where the map's edges are open (`open`), the part of the open low ground at the edge stands
/// at the planet's level: what it lacks comes in (`come_in`) and what stands over it leaves for the boundary for
/// outside, as over a pass (`edge`). Returns each body's level, m, and the volume that came in at the edges, m³.
pub(super) fn stand(
    s: &Scratch,
    b: &Bodies,
    h: &mut Held,
    (x, edge): (&mut Crossings, &mut Crossings),
    (liq, mm, open): (&[usize], &[f64], bool),
) -> (Vec<f64>, f64) {
    let width = h.width;
    let (mut levels, mut came) = (Vec::with_capacity(b.list.len()), 0.0);
    for (k, body) in b.list.iter().enumerate() {
        let cells = &body.cells;
        let ground = |(&i, &q): (&u32, &usize)| {
            let (i, p) = (i as usize, &s.curves[i as usize].parts[q]);
            (p, s.z[i], covered(s, i, q), pores_first(s, i))
        };
        let parts: Vec<Ground> = cells.iter().zip(&body.part).map(ground).collect();
        let held_open = open && body.pass == NONE && !body.edge.is_empty();
        if held_open {
            came += come_in(body, &parts, h, edge);
        }
        let held: Vec<f64> = cells.iter().flat_map(|&i| h.q[i as usize * width..(i as usize + 1) * width].iter().copied()).collect();
        let vol: Vec<f64> = cells.iter().map(|&i| h.vol[i as usize]).collect();
        let pass = if held_open { STAND_M } else { body.level };
        let holds = cells.iter().zip(&body.part).map(|(&i, &q)| h.part[i as usize][q]).sum();
        let (top, soak, over) = body_level(&parts, holds, (s.basin.level.get(k).copied(), pass));
        levels.push(top);
        let own: Vec<f64> = parts.iter().map(|&(p, z, ..)| p.volume(top - z)).collect();
        // Each cell wants what it holds apart from its part, what its part holds under the level, and what the pores of
        // the ground it newly covers take. What it holds apart from its part is at least what its other parts hold: where
        // this part holds nearly all its liquid, the difference would round away what another holds, and the cell would
        // be left holding less than its parts.
        let apart = |c: usize| {
            let (i, q) = (cells[c] as usize, body.part[c]);
            let others: f64 = h.part[i].iter().enumerate().filter(|&(r, _)| r != q).map(|(_, v)| v).sum();
            (vol[c] - h.part[i][q]).max(others)
        };
        let want: Vec<f64> = (0..cells.len()).map(|c| apart(c) + own[c] + soak[c]).collect();
        let (hub, change, left) = share_out(cells, (&held, &vol), &want, (width, over), |c, row| gains(s, liq, cells[c] as usize, row));
        for (c, &i) in cells.iter().enumerate() {
            let i = i as usize;
            (0..width).for_each(|r| h.q[i * width + r] += change[c * width + r]);
            (h.vol[i], h.part[i][body.part[c]]) = (want[c], own[c]);
            if c != hub {
                x.push(
                    cells[hub],
                    i as u32,
                    change[c * width..(c + 1) * width - 1].iter().copied().enumerate(),
                    change[(c + 1) * width - 1],
                );
            }
        }
        if held_open && over && left.iter().any(|&m| m > 0.0) {
            // (The hub's change, which `share_out` gives, holds what leaves over the planet's level.)
            edge.push(Boundary::Outside as u32, cells[hub], left[..width - 1].iter().map(|m| -m).enumerate(), -left[width - 1]);
            came -= vol.iter().sum::<f64>() - want.iter().sum::<f64>();
        } else if over && left.iter().any(|&m| m > 0.0) {
            // (The hub's change, which `share_out` gives, holds what leaves over the pass.)
            let to = body.next.cell as usize;
            let gone = gains(s, liq, to, &left[..width - 1]);
            x.push(cells[hub], to as u32, left[..width - 1].iter().copied().enumerate(), left[width - 1]);
            (0..width).for_each(|r| h.q[to * width + r] += left[r]);
            h.vol[to] += gone;
            if body.next.part != NONE {
                h.part[to][body.next.part as usize] += gone;
            }
            h.runs(
                body.pass as usize,
                [left[..width - 1].iter().sum::<f64>(), left[..width - 1].iter().zip(mm).map(|(m, k)| m * k).sum::<f64>()],
            );
        }
    }
    (levels, came)
}
