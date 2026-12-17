//! The test card (`worldgen::testkit::card`): its world passes the checks, and the cells' table a shell draws from holds
//! what each square was set to.

use worldgen::testkit::{self, Flame, COLD_K, FROM, SEASON_SQUARES, SQUARES, WARM_K};

/// Of a kind's numbers in a square's row (view/src/stands.rs `row`): its starting kind, its built cover and its large
/// plants' height; of a cell's row (`Table::frame`), its ground's temperature and its ice.
const ROOT: usize = 0;
const BUILT: usize = 1;
const HEIGHT: usize = 4;
const T: usize = 1;
const ICE: usize = 3;
/// How near a stand's large plants stand to the height set, as a share of it.
const TALL_WITHIN: f64 = 0.01;

/// The card passes the checks of the settings; each square's kinds in the table are its stands, of their starting
/// kinds, the large plants as tall as set; a bare square holds none; a cold square's ground is as cold as set, and a
/// snowy or iced one holds ice; a flooded one has samples in the floods' aftermath; a square a flame burnt or burns holds its
/// burn in the tape's counts; and streams run on the terrain's samples.
#[test]
fn the_card_holds_what_was_set() {
    let w = testkit::card();
    w.cfg.validate().expect("the card's settings pass");
    let table = view::Table::new(&w);
    let (_, t) = table.frame(&w);
    for (r, row) in SQUARES.iter().enumerate() {
        for (c, sq) in row.iter().enumerate() {
            let s = (FROM.1 + r) * w.map.w + FROM.0 + c;
            let row = t.cell(table.squares()[s]);
            let (cell, kinds) = (&row[..view::ROW], &row[view::ROW..view::ROW + t.kinds * view::KIND_ROW]);
            let held: Vec<&[f32]> = kinds.chunks(view::KIND_ROW).filter(|k| k[ROOT] >= 0.0 && k[BUILT] > 0.0).collect();
            assert_eq!(held.len(), sq.stands.len(), "square {c} {r}: its stands");
            for st in sq.stands {
                let k = held.iter().find(|k| k[ROOT] as usize == st.row).unwrap_or_else(|| panic!("square {c} {r}: row {}", st.row));
                if let Some(tall) = st.tall {
                    assert!(
                        (k[HEIGHT] as f64 / tall - 1.0).abs() < TALL_WITHIN,
                        "square {c} {r}: row {} {} m, set {tall} m",
                        st.row,
                        k[HEIGHT]
                    );
                }
            }
            let t = if sq.cold { COLD_K } else { WARM_K };
            assert!((cell[T] as f64 - t).abs() < 0.5, "square {c} {r}: {} K, set {t} K", cell[T]);
            assert_eq!(cell[ICE] > 0.0, sq.snow || sq.ice, "square {c} {r}: ice {} m", cell[ICE]);
            let i = w.cell_of((FROM.0 + c, FROM.1 + r));
            let (burnt, flame) = (w.counts.burnt_last[i][0] > 0.0, w.counts.flame_month[i].share > 0.0);
            assert_eq!((burnt, flame), (sq.flame != Flame::None, sq.flame == Flame::Burning), "square {c} {r}: flame");
        }
    }
    assert!(!w.aftermath.flood.is_empty(), "a flood stands on the card");
    assert!(w.discharge.iter().any(|&q| q > 0.0), "streams run on the card");
}

/// The season card's first row, a stand of trees of thin leaves, one of both kinds and one of trees of thick leaves, is in full leaf in
/// July; played by the laws to January, the trees of thin leaves have shed theirs and the trees of thick leaves keep theirs.
#[test]
fn the_season_card_sheds_thin_leaves_and_keeps_thick_ones() {
    let mut w = testkit::season_card();
    let (thin, thick) = (SEASON_SQUARES[0][0].stands[0].row as u32, SEASON_SQUARES[0][2].stands[0].row as u32);
    let in_leaf = |w: &pcore::World, c: usize, root: u32| -> Vec<f32> {
        let cover = w.life.cover(w.cell_of((FROM.0 + c, FROM.1)));
        cover.held().filter(|&x| cover.root[x] == root).map(|x| cover.in_leaf[x]).collect()
    };
    assert!(in_leaf(&w, 0, thin).iter().chain(&in_leaf(&w, 2, thick)).all(|&l| l == 1.0), "full leaf in July");
    while w.month() < 12 {
        pcore::step(&mut w);
    }
    let (shed, kept) = (in_leaf(&w, 0, thin), in_leaf(&w, 2, thick));
    assert!(!shed.is_empty() && shed.iter().all(|&l| l < 0.1), "trees of thin leaves in January: {shed:?}");
    assert!(!kept.is_empty() && kept.iter().all(|&l| l > 0.9), "trees of thick leaves in January: {kept:?}");
}
