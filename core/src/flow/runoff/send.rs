//! What runs off each cell, and where each cell sends it.

use super::*;

/// What runs off each cell, as a share of the liquid that may move in it: what came up from the store; the pores'
/// drainage to the channels, a share 1 - exp(-conductivity × slope × time / (porosity × `hill`), `soil::Pores`), which what stands over
/// them refills first (pores first; `drain::to_channels`; of a cell of parts its land's drain to its liquid,
/// `drain::land_drains`, and under a body its pores lie full); and what stands over its pores over what its parts of the bodies held at the last
/// pass (`State::held`; they keep the rest, each by what it held, in `Held::part`); the share of the liquids `liq` that
/// takes as much from what stands (`gains`).
pub(super) fn runs_off(
    w: &World,
    s: &Scratch,
    h: &mut Held,
    (liq, slope, runs): (&[usize], &[f64], &[f64]),
    (room, dt): (&[f64], f64),
) -> Vec<f64> {
    let (area, ph) = (w.mesh.cells().area(), w.cfg.phys);
    let mut off = vec![0.0; area.len()];
    for i in (0..area.len()).filter(|&i| h.vol[i] > 0.0) {
        let (pores, own) = (room[i], h.vol[i] - runs[i]);
        let (lp, stands) = (own.min(pores), (own - pores).max(0.0));
        let soil = w.pores(i);
        let free = if s.head[i] > s.z[i] { lp - soil.field * pores } else { 0.0 };
        let hill = if s.basin.is[i] || crate::flow::parts::has(s, i) { 0.0 } else { to_channels(&ph, soil, slope[i], dt, (free, lp)) };
        let held: f64 = s.state.held[i].m3.iter().sum();
        let kept = held.min((stands - hill).max(0.0));
        // What an edit laid stays standing where it lies over no time; over a month it runs off with the rest.
        let sheet = s.state.sheet.get(i).map_or(0.0, |&m3| (m3 * sheet_kept(w, dt)).min((stands - hill - kept).max(0.0)));
        h.part[i].iter_mut().zip(&s.state.held[i].m3).for_each(|(p, &was)| *p = if held > 0.0 { was * kept / held } else { 0.0 });
        let all = gains(s, liq, i, &h.q[i * h.width..(i + 1) * h.width - 1]);
        off[i] = (((stands - kept - sheet).max(hill) + runs[i]) / all.max(f64::MIN_POSITIVE)).min(1.0);
    }
    off
}

/// Each cell sends what runs off it (`runs_off`) down the samples' ways from each of its samples, by its share of the
/// cell's area (the channels that lose liquid to their stores sum what runs through them, `Seeps::add`), to the cells
/// and the bodies' parts the ways reach, with that share of its heat (`Bodies::ways`; what
/// reaches its own ground stays, its own part's where it reaches one). All leave as the pass starts; what stands in a
/// cell moves by what the liquids `liq` that come or go give or take of it (`gains`).
pub(super) fn send(
    w: &World,
    s: &Scratch,
    b: &Bodies,
    (h, x, seeps): (&mut Held, &mut Crossings, &mut Seeps),
    (liq, slope, runs, mm): (&[usize], &[f64], &[f64], &[f64]),
    (room, dt): (&[f64], f64),
) {
    let (n, width) = (w.mesh.cells().n(), h.width);
    let off = runs_off(w, s, h, (liq, slope, runs), (room, dt));
    // What each cell sends, mol and kg, as the pass starts, into the ways of its samples in no pond.
    let sent: Vec<[f64; 2]> = (0..n)
        .map(|i| {
            let row = &h.q[i * width..(i + 1) * width - 1];
            [off[i] * row.iter().sum::<f64>(), off[i] * row.iter().zip(mm).map(|(m, k)| m * k).sum::<f64>()]
        })
        .collect();
    for &k in &b.land {
        let (k, i) = (k as usize, b.cell_of[k as usize] as usize);
        if off[i] > 0.0 {
            h.runs(k, [sent[i][0] * b.share[k], sent[i][1] * b.share[k]]);
            seeps.add(k, &h.q[i * width..(i + 1) * width], off[i] * b.share[k]);
        }
    }
    // What each cell sends, its row and what it takes from what stands there, as the pass starts: what it then gets does
    // not leave with it.
    let leaving: Vec<(usize, Vec<f64>, f64)> = (0..n)
        .filter(|&i| off[i] > 0.0)
        .map(|i| {
            let row: Vec<f64> = h.q[i * width..(i + 1) * width].iter().map(|m| m * off[i]).collect();
            let v = gains(s, liq, i, &row[..width - 1]);
            (i, row, v)
        })
        .collect();
    for (i, row, v) in leaving {
        for &(r, part) in &b.ways[i] {
            let to = r.cell as usize;
            let comes = if to == i { v * part } else { gains(s, liq, to, &row[..width - 1]) * part };
            if to == i {
                if r.part != NONE {
                    h.part[to][r.part as usize] += comes;
                }
                continue;
            }
            x.push(i as u32, to as u32, row[..width - 1].iter().map(|m| m * part).enumerate(), row[width - 1] * part);
            h.add((i, NONE), row.iter().map(|m| -(m * part)), -(v * part));
            h.add((to, r.part), row.iter().map(|m| m * part), comes);
        }
    }
}
