//! PROBE (branch only): the water of each land cell in a year, from a snapshot: `thirsty SNAPSHOT OUTDIR`.
use pcore::World;
use std::collections::BTreeMap;
use tape::Kept;
use worldgen::schedule::Schedule;

fn main() {
    pcore::par::adopt_thread();
    let args: Vec<String> = std::env::args().collect();
    let (path, out) = (&args[1], &args[2]);
    let (mut w, _): (World, (Schedule, Kept)) = tape::load_snapshot(path).unwrap();
    pcore::flow::state(&mut w, true);
    std::fs::create_dir_all(out).unwrap();
    let vm = w.chem.molar_volume(0, pcore::chem::Phase::Liquid);
    let year = w.cfg.calendar().year as f64;
    let n = w.mesh.cells().n();
    let area: Vec<f64> = w.mesh.cells().area().to_vec();
    println!("gas masses: {:?}", w.chem.subs.iter().map(|s| s.molar_mass).collect::<Vec<_>>());
    pcore::cover::PROBE_ON.store(true, std::sync::atomic::Ordering::Relaxed);
    let key = pcore::cover::Parts::of(&w.chem).unwrap().liquid;
    pcore::flow::PROBE_KEY.store(key, std::sync::atomic::Ordering::Relaxed);
    pcore::flow::PROBE_ET_ON.store(true, std::sync::atomic::Ordering::Relaxed);
    let mut months = String::from("cell\tm\tt\tliq_mm\tw\tfilled\tloose\tporosity\tfield\twilt\ttransp_mm\tco2_mol\tdrawn_mm\tstored_kj\tupkeep_kj\tkg\tthirst\tflows\n");
    let mut per_cell: BTreeMap<usize, Vec<f64>> = BTreeMap::new();
    for m in 0..w.cfg.months_per_year {
        pcore::step(&mut w);
        let recs = std::mem::take(&mut *pcore::cover::PROBE_LOG.lock().unwrap());
        for r in recs {
            let i = r.cell;
            let a = area[i];
            let land = pcore::contract::land(&w, i).max(1e-9);
            let to_mm = vm / land * 1000.0;
            let up: f64 = r.flow[1..8].iter().sum();
            let line = format!(
                "{i}\t{m}\t{:.1}\t{:.2}\t{:.4}\t{:.4}\t{:.3}\t{:.4}\t{:.4}\t{:.4}\t{:.3}\t{:.5}\t{:.3}\t{:.3}\t{:.3}\t{:.5}\t{:.4}\n",
                r.t, r.liquid * to_mm, r.w, r.filled, r.loose, r.pores[0], r.pores[1], r.pores[2],
                r.lc[1] * to_mm, r.lc[2] / land, r.lc[3] * to_mm, r.flow[0] / land / 1e3, up / land / 1e3, r.kg / land, r.thirst
            );
            months += line.trim_end_matches('\n');
            months += "\t";
            months += &r.flow.iter().map(|f| format!("{:.2}", f / land / 1e3)).collect::<Vec<_>>().join(",");
            months += "\n";
            let _ = (&mut per_cell, a);
        }
    }
    std::fs::write(format!("{out}/months.tsv"), months).unwrap();
    let c = tape::Ctx::new(&w);
    let et = pcore::flow::PROBE_ET.lock().unwrap().clone();
    let sink = pcore::flow::PROBE_SINK.lock().unwrap().clone();
    let mut cells = String::from("cell\tland_m2\tarea_m2\train_mm\tevap_mm\toff_mm\tcover_kg\twood_kg\tsoil_mm\tfilm_mm\tsink_mm\n");
    for i in 0..n {
        let land = pcore::contract::land(&w, i);
        if land <= 0.0 {
            continue;
        }
        let to_mm = vm * year * 1000.0;
        cells += &format!(
            "{i}\t{:.1}\t{:.1}\t{:.2}\t{:.2}\t{:.2}\t{:.5}\t{:.5}\t{:.2}\t{:.2}\t{:.2}\n",
            land, area[i], w.rain[i] as f64 * to_mm, w.evap[i] as f64 * to_mm, w.off_land[i] as f64 * vm * year * 1000.0 / area[i],
            tape::per_land(c.plants[i], c.land[i]), tape::per_land(c.wood[i], c.land[i]),
            et.get(i).map_or(0.0, |e| e[0]) * vm * 1000.0 / area[i], et.get(i).map_or(0.0, |e| e[1]) * vm * 1000.0 / area[i],
            sink.get(i).map_or(0.0, |e| *e) * vm * 1000.0 / area[i]
        );
    }
    std::fs::write(format!("{out}/cells.tsv"), cells).unwrap();
}
