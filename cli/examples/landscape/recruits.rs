//! Seed mass joining living cover or dying as sprouts at the actual point of establishment.
use pcore::{cover, World};
use serde_json::{json, Value};
use worldgen::schedule::Schedule;

/// Integrate the monthly books, including cells with no seed. The area denominator sums
/// each month's land, so a seasonally inundated cell is not treated as continuously available.
pub fn run(w: &mut World, plan: &Schedule, months: usize) -> Value {
    let start = w.month();
    let mut cells = vec![cover::Seedlings::default(); w.mesh.cells().n()];
    let mut admitted = vec![0_usize; cells.len()];
    let mut area = vec![0.0; cells.len()];
    let mut ledger = Vec::with_capacity(months);
    w.take_counters();
    for _ in 0..months {
        let _ = plan.place(w);
        pcore::step(w);
        let mut all = cover::Seedlings::default();
        for (i, cell) in cells.iter_mut().enumerate() {
            let amount = w.life.cover(i).lying.seedlings;
            area[i] += cover::ground(w, i);
            admitted[i] += usize::from(amount.established > 0.0);
            cell.established += amount.established;
            cell.failed += amount.failed;
            all.established += amount.established;
            all.failed += amount.failed;
        }
        let global = w.take_counters().seeds;
        ledger.push(json!({"month_end":w.month(), "established_kg":global[cover::ESTABLISHED], "failed_kg":global[cover::FAILED],
            "cell_sum_minus_established_kg":all.established-global[cover::ESTABLISHED],
            "cell_sum_minus_failed_kg":all.failed-global[cover::FAILED],
            "balance_kg":global[cover::SPROUTED]-all.established-all.failed}));
    }
    let sites: Vec<_> = cells
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let total = c.established + c.failed;
            json!({"cell":i, "established_kg":c.established, "failed_kg":c.failed, "months_established":admitted[i],
            "land_m2_months":area[i], "established_kg_m2_month":(area[i]>0.0).then(||c.established/area[i]),
            "established_share":(total>0.0).then(||c.established/total)})
        })
        .collect();
    json!({"seed":w.seed,"start_month":start,"months":months,"ledger":ledger,"cells":sites})
}
