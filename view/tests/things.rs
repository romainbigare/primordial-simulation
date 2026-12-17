//! The things of a window (`view::things`): the genes it names, then each cell there lists its slots of cover with
//! their numbers, read from the world.

use pcore::cover::{GENES, NG, STORE, WALLS};
use worldgen::life::LIGHT_ROW;
use worldgen::testkit;

/// Reads the list in order.
struct Read<'a>(&'a [u8]);

impl Read<'_> {
    fn take<const N: usize>(&mut self) -> [u8; N] {
        let (head, rest) = self.0.split_at(N);
        self.0 = rest;
        head.try_into().unwrap()
    }
    fn u16(&mut self) -> usize {
        u16::from_le_bytes(self.take()) as usize
    }
    fn u32(&mut self) -> u32 {
        u32::from_le_bytes(self.take())
    }
    fn f32(&mut self) -> f32 {
        f32::from_le_bytes(self.take())
    }
    fn f32s<const N: usize>(&mut self) -> [f32; N] {
        std::array::from_fn(|_| self.f32())
    }
    fn text(&mut self) -> String {
        let [n] = self.take::<1>();
        let (head, rest) = self.0.split_at(n as usize);
        self.0 = rest;
        String::from_utf8(head.to_vec()).unwrap()
    }
    /// The genes the list names: their count, then each one's name and unit.
    fn genes(&mut self) -> Vec<(String, String)> {
        (0..self.u16()).map(|_| (self.text(), self.text())).collect()
    }
}

#[test]
fn a_window_lists_what_lies_in_its_cells() {
    let (mut w, i) = testkit::start();
    testkit::cover(&mut w, i, 0.5);
    let ([x0, y0, x1, y1], area) = (w.map.bounds(i), w.mesh.cells().area()[i]);

    // The window of the cell itself holds it alone: its neighbours only touch it.
    let bytes = view::things(&w, [x0, y0, x1 - x0, y1 - y0]);
    let mut r = Read(&bytes);
    // It names every gene of the cover, in their order, as the core does.
    let named = r.genes();
    assert_eq!(named.len(), NG);
    assert!(named.iter().zip(GENES).all(|((n, u), (gn, gu))| n == gn && u == gu), "{named:?}");
    assert_eq!((r.u32(), r.u32()), (1, i as u32));
    assert_eq!(r.f32s::<5>(), [x0, y0, x1, y1, area].map(|v| v as f32));
    assert_eq!((r.take::<1>(), r.f32s::<2>()), ([1], [1.0, 0.0]), "one patch, all of the cell, of age 0");
    assert_eq!(r.u16(), 1, "one slot of cover");

    // The slot of cover: its kind, its built cover and capture area per m² (`cover::leaf_area` per kg of its living cover,
    // `Cover::living`) and its genes.
    let genes = worldgen::testkit::mild_kind(LIGHT_ROW);
    assert_eq!(r.u32(), LIGHT_ROW as u32);
    let built = r.f32() as f64;
    assert!((built - 0.5 / (1.0 + 10f64.powf(genes[STORE] as f64))).abs() < 1e-6, "built cover {built} kg/m²");
    let leaf = r.f32() as f64;
    let p = pcore::cover::Parts::of(&w.chem).expect("cover parts");
    let (c, area) = (w.life.cover(i), w.mesh.cells().area()[i]);
    let living = c.living(&p.mm(&w.chem), c.held().next().expect("a slot")) / area;
    assert!((leaf / (living * pcore::cover::leaf_area(&genes)) - 1.0).abs() < 1e-5, "capture area {leaf} m²/m²");
    let seen = r.f32s::<{ pcore::cover::NG }>();
    assert_eq!(seen[WALLS], genes[WALLS]);
    assert_eq!(r.take::<4>(), [0; 4], "not full, in patch 0");
    assert!(r.0.is_empty(), "nothing after the last record");

    // The whole map lists every cell.
    let all = view::things(&w, [0.0, 0.0, w.map.w as f64, w.map.h as f64]);
    let mut r = Read(&all);
    r.genes();
    assert_eq!(r.u32() as usize, w.mesh.cells().n());
}
