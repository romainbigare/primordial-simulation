//! Compare physical fields of two snapshots; timings and recorder data are excluded.
use pcore::store::Class;
use pcore::World;
use serde_json::{json, Value};
use worldgen::schedule::Schedule;

fn read(path: &str) -> World {
    let (w, _): (World, (Schedule, tape::Kept)) = tape::load_snapshot(path).expect("snapshot");
    w
}
fn numbers(a: &[f64], b: &[f64]) -> Value {
    let mut changed = 0usize;
    let mut first = None;
    let mut max_abs = 0.0f64;
    let mut max_scaled = 0.0f64;
    for (i, (&x, &y)) in a.iter().zip(b).enumerate() {
        if x.to_bits() != y.to_bits() {
            changed += 1;
            if first.is_none() {
                first = Some(json!({"index":i,"a":x,"b":y}));
            }
            if x.is_finite() && y.is_finite() {
                let d = (x - y).abs();
                max_abs = max_abs.max(d);
                max_scaled = max_scaled.max(d / x.abs().max(y.abs()).max(1.0));
            }
        }
    }
    json!({"len_a":a.len(),"len_b":b.len(),"changed":changed,"first":first,"max_abs":max_abs,"max_scaled":max_scaled})
}
fn main() {
    let a: Vec<_> = std::env::args().collect();
    if a.len() == 5 && a[1] == "advance" {
        let (mut w, (plan, kept)): (World, (Schedule, tape::Kept)) = tape::load_snapshot(&a[2]).expect("snapshot");
        let months: usize = a[4].parse().expect("months");
        for _ in 0..months {
            plan.place(&mut w);
            pcore::step(&mut w);
        }
        let mut bytes = Vec::new();
        tape::snapshot_bytes(&w, &(plan, kept), &mut bytes).and_then(|_| tape::write_snapshot(&bytes, &a[3])).expect("write");
        return;
    }
    assert_eq!(a.len(), 3, "parity A B | parity advance SOURCE DEST MONTHS");
    let (x, y) = (read(&a[1]), read(&a[2]));
    let sx = x.terrain_samples();
    let sy = y.terrain_samples();
    let classes = [Class::Ground, Class::Air, Class::Deep, Class::Bed, Class::Aside, Class::Boundary];
    let stores:Vec<_>=classes.iter().map(|&c|json!({"class":format!("{c:?}"),"amounts":numbers(x.store.amounts(c),y.store.amounts(c)),"heat":numbers(x.store.heat(c),y.store.heat(c))})).collect();
    let mut mol_a = Vec::new();
    let mut mol_b = Vec::new();
    let mut counts_a = Vec::new();
    let mut counts_b = Vec::new();
    let mut fauna_a = Vec::new();
    let mut fauna_b = Vec::new();
    let mut fauna_mol_a = Vec::new();
    let mut fauna_mol_b = Vec::new();
    let mut fauna_labels = 0usize;
    let mut labels = 0usize;
    let mut cover_cells = 0usize;
    let mut fauna_cells = 0usize;
    let mut record_cells = 0usize;
    let mut holding_cells = 0usize;
    let n = x.mesh.cells().n().min(y.mesh.cells().n());
    for i in 0..n {
        let (a, b) = (x.life.cover(i), y.life.cover(i));
        cover_cells += usize::from(serde_json::to_value(a).unwrap() != serde_json::to_value(b).unwrap());
        labels += a.root.iter().zip(&b.root).filter(|(a, b)| a != b).count();
        mol_a.extend(a.mol.iter().flatten().copied());
        mol_b.extend(b.mol.iter().flatten().copied());
        counts_a.extend(a.plants.iter().flatten().copied());
        counts_b.extend(b.plants.iter().flatten().copied());
        let (fa, fb) = (&x.life.cell_at(i).fauna, &y.life.cell_at(i).fauna);
        fauna_cells += usize::from(serde_json::to_value(fa).unwrap() != serde_json::to_value(fb).unwrap());
        record_cells += usize::from(x.life.cell_at(i).situated != y.life.cell_at(i).situated);
        holding_cells += usize::from(x.life.cell_at(i).holdings != y.life.cell_at(i).holdings);
        fauna_a.extend(fa.groups.iter().map(|g| g.n));
        fauna_b.extend(fb.groups.iter().map(|g| g.n));
        fauna_mol_a.extend(fa.groups.iter().flat_map(|g| g.mol));
        fauna_mol_b.extend(fb.groups.iter().flat_map(|g| g.mol));
        fauna_labels += fa.root.iter().zip(&fb.root).filter(|(a, b)| a != b).count();
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&json!({"a":a[1],"b":a[2],"time_a":x.time,"time_b":y.time,
        "config_equal":serde_json::to_value(&x.cfg).unwrap()==serde_json::to_value(&y.cfg).unwrap(),
        "map_equal":serde_json::to_value(&x.map).unwrap()==serde_json::to_value(&y.map).unwrap(),
        "terrain_equal":serde_json::to_value(&x.terrain).unwrap()==serde_json::to_value(&y.terrain).unwrap(),
        "sample_height":numbers(&sx.h,&sy.h),
        "sample_to_different":sx.to.iter().zip(&sy.to).filter(|(a,b)|a!=b).count(),
        "chem_equal":serde_json::to_value(&x.chem).unwrap()==serde_json::to_value(&y.chem).unwrap(),
        "cells":[x.mesh.cells().n(),y.mesh.cells().n()],"stores":stores,
        "cover_mol":numbers(&mol_a,&mol_b),"plant_counts":numbers(&counts_a,&counts_b),"different_root_slots":labels,"cover_cells_different":cover_cells,"fauna_cells_different":fauna_cells,"record_cells_different":record_cells,"holding_cells_different":holding_cells,
        "relief_equal":serde_json::to_value(&x.relief).unwrap()==serde_json::to_value(&y.relief).unwrap(),
        "fauna_counts":numbers(&fauna_a,&fauna_b),"fauna_mol":numbers(&fauna_mol_a,&fauna_mol_b),"fauna_root_slots":fauna_labels,
        "ground_height":numbers(&(0..n).map(|i|x.ground_z(i)).collect::<Vec<_>>(),&(0..n).map(|i|y.ground_z(i)).collect::<Vec<_>>())}))
        .unwrap()
    );
}
