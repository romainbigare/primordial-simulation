//! The layouts the page reads by name. A record of numbers (the takers' list, a cell's row of the table) is written in
//! Rust by the place each word takes in an enum (`words!`), and `ew-shade` writes those places, with the sizes and the
//! numbers both languages hold, as constants for the page's TypeScript and its WGSL (web/shade, `web/src/layout.ts`,
//! `web/shaders/lib/layout.wgsl`). No place is counted by hand on either side.

use pcore::cover::{GROUPS, PATCHES};

/// A record's words by name, in the order they take in the record, the first at word `at`.
pub struct Record {
    pub name: &'static str,
    pub at: usize,
    pub words: &'static [&'static str],
}

/// One number both languages hold: an integer or a real.
#[derive(Clone, Copy)]
pub enum Number {
    Whole(usize),
    Real(f64),
}

/// Declares a record's words: an enum with a variant for each, in order, and their names (`NAMES`). `usize::from(word)`
/// is the word's place in the record. A variant is named as the page names the word.
macro_rules! words {
    ($(#[$doc:meta])* $record:ident { $($word:ident),+ $(,)? }) => {
        $(#[$doc])*
        #[allow(non_camel_case_types)]
        #[derive(Clone, Copy)]
        pub enum $record { $($word),+ }

        impl $record {
            /// The words' names, in their order.
            pub const NAMES: &'static [&'static str] = &[$(stringify!($word)),+];
            /// The words, in their order.
            pub const ALL: &'static [$record] = &[$($record::$word),+];
        }

        impl From<$record> for usize {
            fn from(word: $record) -> usize {
                word as usize
            }
        }
    };
}
pub(crate) use words;

/// The tools of god mode by name, in the order of their codes (a tool's code is its place): the page's `BRUSH`.
pub const TOOLS: [&str; 8] = ["shape", "lake", "plant", "burn", "surge", "impact", "rain", "ring_surge"];

/// Every record the page reads, by the name it is written under.
pub fn records() -> Vec<Record> {
    use crate::herds::{CellWord, FlowWord, KillWord, SlotWord};
    use crate::marks::MarkWord;
    use crate::stands::{DeadWord, GroupWord, KindWord, PlaceWord, TailWord, KIND_TAIL_AT};
    use crate::table::RowWord;
    use crate::ways::WayWord;
    let record = |name, at, words| Record { name, at, words };
    vec![
        record("HERD_CELL", 0, CellWord::NAMES),
        record("HERD_SLOT", 0, SlotWord::NAMES),
        record("HERD_FLOW", 0, FlowWord::NAMES),
        record("HERD_KILL", 0, KillWord::NAMES),
        record("WAY", 0, WayWord::NAMES),
        record("MARK", 0, MarkWord::NAMES),
        record("TABLE_ROW", 0, RowWord::NAMES),
        record("TABLE_KIND", 0, KindWord::NAMES),
        record("TABLE_GROUP", 0, GroupWord::NAMES),
        record("TABLE_TAIL", KIND_TAIL_AT, TailWord::NAMES),
        record("TABLE_PLACE", 0, PlaceWord::NAMES),
        record("TABLE_DEAD", 0, DeadWord::NAMES),
        record("BRUSH", 0, &TOOLS),
    ]
}

/// The numbers of the core the page holds too, by the name they are written under.
pub fn numbers() -> Vec<(&'static str, Number)> {
    use pcore::space::terrain::Shape;
    vec![
        ("SHAPE_ONE", Number::Whole(Shape::One as usize)),
        ("SHAPE_DRAWN", Number::Whole(Shape::Drawn as usize)),
        ("SHAPE_HIGHLANDS", Number::Whole(Shape::Highlands as usize)),
        ("SHAPE_DUNES", Number::Whole(Shape::Dunes as usize)),
        ("HERD_SLOTS", Number::Whole(pcore::fauna::FS)),
        ("GROUPS", Number::Whole(GROUPS)),
        ("MARK_PRINT", Number::Whole(pcore::edit::PRINT as usize)),
        ("MARK_SCRAPE", Number::Whole(pcore::edit::SCRAPE as usize)),
        ("MARK_HEAP", Number::Whole(pcore::edit::HEAP as usize)),
        ("MARKS_KEPT", Number::Whole(pcore::edit::MARKS_KEPT)),
        ("PATCHES", Number::Whole(PATCHES)),
        // Of a square's texel in the first layer of the dead walls, which holds a number for each patch: the channel past
        // them, which holds its cell's side in squares (canopy.ts `cellSide`; cover_patch.wgsl `patch_of`).
        ("CELL_SIDE_AT", Number::Whole(PATCHES)),
        ("NOT_LOW_M", Number::Real(crate::stands::NOT_LOW_M)),
        ("ASHORE_RADII", Number::Real(pcore::edit::ASHORE_RADII)),
        ("FULL_SHARE", Number::Real(pcore::edit::FULL_SHARE)),
        ("SURFACE_M", Number::Real(pcore::Physics::default().surface_m)),
        ("GRAVITY", Number::Real(pcore::Config::default().gravity)),
    ]
}
