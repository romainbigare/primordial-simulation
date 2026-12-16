//! Probe (to delete before the merge): the numbers of the tree kinds of three squares of a snapshot, from the core's table, for the crown's closure as the page makes it
//! (web/src/kind_row.ts `standingCrowns`). `SNAP=<snapshot.bin.gz> cargo test --profile fast -p view --test leaf_probe -- --ignored --nocapture`.

use worldgen::schedule::Schedule;

/// The words of a kind's row before its groups (view/src/stands.rs `KindWord`).
const NAMES: [&str; 22] = ["root", "kg", "stem", "perM2", "height", "width", "cover", "crown", "wood", "leaf", "pigment", "moist", "frost", "fuel", "act", "frozen", "seed", "rooted", "need", "walls", "slot", "patch"];
/// The wood crown's width, in stem widths (web/src/kind_row.ts `CROWN_PER_STEM`).
const CROWN_PER_STEM: f64 = 20.0;

#[test]
#[ignore]
fn leaf_probe() {
    let from = std::env::var("SNAP").expect("SNAP");
    let (w, _): (pcore::World, (Schedule, tape::Kept)) = tape::load_snapshot(&from).expect("load");
    println!("month {} of {} (year {:.3})", w.month() % w.cfg.months_per_year as u64, w.cfg.months_per_year, w.month() as f64 / w.cfg.months_per_year as f64);
    let table = view::Table::new(&w);
    let (_, t) = table.frame(&w);
    let squares: Vec<usize> = std::env::var("SQ").unwrap_or_else(|_| "539,571,572,444,443,445,412,476".into()).split(',').map(|x| x.parse().unwrap()).collect();
    for sq in squares {
        let row = t.cell(table.squares()[sq]);
        let kinds = &row[view::ROW..view::ROW + t.kinds * view::KIND_ROW];
        println!("square {sq}");
        for k in kinds.chunks(view::KIND_ROW) {
            if k[0] < 0.0 || k[1] <= 0.0 {
                continue;
            }
            let v = |n: &str| k[NAMES.iter().position(|x| *x == n).unwrap()] as f64;
            let (rooted, cover, per, stem, width) = (v("rooted").max(1e-3), v("cover"), v("perM2"), v("stem"), v("width"));
            let leaf = -rooted * (1.0 - cover / rooted).max(1e-6).ln();
            let room = (rooted / (std::f64::consts::FRAC_PI_4 * per.max(1e-12))).sqrt();
            let wood = width.max((CROWN_PER_STEM * stem).min(room));
            let wood_cover = (std::f64::consts::FRAC_PI_4 * per * wood * wood).min(rooted);
            let closed = 1.0 - (-leaf / wood_cover.max(1e-9)).exp();
            println!(
                "  kind {:>3} kg/m2 {:.3} walls {:.2} h {:.2} m stem {:.4} m per m2 {:.4} width {:.2} m cover {:.3} crown(core) {:.3} rooted {:.3} | leaf area/ground {:.3} wood width {:.2} m wood cover {:.3} closed(page) {:.3}",
                v("root"), v("kg"), v("walls"), v("height"), stem, per, width, cover, v("crown"), rooted, leaf / rooted, wood, wood_cover, closed
            );
        }
    }
}
