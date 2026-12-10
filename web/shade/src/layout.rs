//! The layout file: what the page's TypeScript and its WGSL both hold, written once from Rust.
//!
//! `ew-shade layout SHADERS_DIR LAYOUT.ts` writes `SHADERS_DIR/lib/layout.wgsl` and `LAYOUT.ts` (`web/src/layout.ts`):
//! the places of the words of the records the core hands out (`tape::layout`), the numbers the core and the page hold
//! alike, the numbers the page's two languages hold alike (`PAGE_NUMBERS`), the planes of the cells' table, and the
//! binding number of each name a shader binds (read from the shaders' own text: a binding is declared where the shader
//! reads it, and the page binds by its name). Neither language counts a place or copies a number.

use std::collections::BTreeMap;
use tape::layout::{numbers, records, Number};

/// Numbers only the page holds, in both its languages: name, the one-line doc, the value.
const PAGE_NUMBERS: [(&str, &str, Number); 5] = [
    ("KEYS_ACROSS", "The keys of one row of the key texture (members.wgsl).", Number::Whole(64)),
    ("KEY_TEXELS", "The texels a key takes in the key texture (members.wgsl).", Number::Whole(3)),
    ("ANIMAL_CODE", "The code of a key's animal and pose is `animal * ANIMAL_CODE + pose` (members.wgsl).", Number::Whole(16)),
    ("SHADOW_REACH", "The most a body's shadow reaches from its foot, in body lengths (lib/herd_marks.wgsl).", Number::Real(2.4)),
    ("TRAIL_SEGS", "The most segments of the trails the ground reads at once (lib/trail.wgsl).", Number::Whole(64)),
];

/// The numbers of a cell's row the table holds in a plane of four, as the table lays them: the planes of the core's
/// numbers and of the saturation index after them, then the page's own, one after the other.
struct Planes {
    ground: usize,
    liquid: usize,
    soil: usize,
    surface: usize,
    land_ice: usize,
    view: usize,
    grain_shift: usize,
    all: usize,
    saturated_at: usize,
}

/// The planes of the table (land.wgsl): the plane that holds a record's word is its place over four; the page's planes
/// start after the plane that holds the saturation index, the word after the core's.
fn planes() -> Planes {
    let row = records().into_iter().find(|r| r.name == "TABLE_ROW").expect("the table's row");
    let plane_of = |name: &str| row.words.iter().position(|w| *w == name).expect("a word of the row") / 4;
    let surface = (row.words.len() + 1).div_ceil(4);
    Planes {
        ground: plane_of("z"),
        liquid: plane_of("top"),
        soil: plane_of("pores"),
        surface,
        land_ice: surface + 1,
        view: surface + 2,
        grain_shift: surface + 3,
        all: surface + 4,
        saturated_at: row.words.len(),
    }
}

fn number(n: Number) -> String {
    match n {
        Number::Whole(v) => v.to_string(),
        Number::Real(v) => format!("{v:?}"),
    }
}

/// The page's numbers and the core's, in one list: name, doc, value.
fn all_numbers() -> Vec<(String, String, Number)> {
    let core = numbers().into_iter().map(|(name, n)| (name.to_string(), format!("The core's `{name}`."), n));
    core.chain(PAGE_NUMBERS.iter().map(|(name, doc, n)| (name.to_string(), doc.to_string(), *n))).collect()
}

/// A WGSL name (`animals_tex`) as the page writes it (`animalsTex`).
fn camel(name: &str) -> String {
    name.split('_').enumerate().map(|(i, part)| if i == 0 { part.to_string() } else { part[..1].to_uppercase() + &part[1..] }).collect()
}

const GENERATED: &str = "Written by `cargo run -p ew-shade -- layout` (web/shade/src/layout.rs): do not edit; `npm run build` writes it again.";

/// `lib/layout.wgsl`: the numbers and the planes as constants.
pub fn wgsl() -> String {
    let p = planes();
    let mut out = format!("// {GENERATED}\n");
    for (name, doc, n) in all_numbers() {
        out += &format!("// {doc}\nconst {name} = {};\n", number(n));
    }
    out += "// The planes of the cells' table (land.wgsl): of the core's numbers, then the page's.\n";
    for (name, v) in [("GROUND", p.ground), ("LIQUID", p.liquid), ("SOIL", p.soil), ("SURFACE", p.surface), ("LAND_ICE", p.land_ice), ("VIEW", p.view), ("GRAIN_SHIFT", p.grain_shift), ("PLANES", p.all)] {
        out += &format!("const {name} = {v};\n");
    }
    out
}

/// `src/layout.ts`: the records' places, the numbers, the planes and the binding numbers by name.
pub fn typescript(bindings: &BTreeMap<String, u32>) -> String {
    let p = planes();
    let mut out = format!("// {GENERATED}\n");
    for r in records() {
        let words: Vec<String> = r.words.iter().enumerate().map(|(i, w)| format!("{w}: {}", r.at + i)).collect();
        out += &format!("/** The place of each word of the record `{0}` (tape/src/layout.rs), by name. */\nexport const {0} = {{ {1} }} as const;\n", r.name, words.join(", "));
        out += &format!("/** The words of the record `{0}`. */\nexport const {0}_WORDS = {1};\n", r.name, r.words.len());
    }
    for (name, doc, n) in all_numbers() {
        out += &format!("/** {doc} */\nexport const {name} = {};\n", number(n));
    }
    let planes: Vec<String> = [("ground", p.ground), ("liquid", p.liquid), ("soil", p.soil), ("surface", p.surface), ("landIce", p.land_ice), ("view", p.view), ("grainShift", p.grain_shift)]
        .iter()
        .map(|(name, v)| format!("{name}: {v}"))
        .collect();
    out += &format!("/** The planes of the cells' table, of four numbers a square (land.wgsl), by name. */\nexport const TABLE_PLANE = {{ {} }} as const;\n", planes.join(", "));
    out += &format!("/** The planes of the cells' table. */\nexport const TABLE_PLANES = {};\n", p.all);
    out += &format!("/** The number of a square's table where its saturation index goes: the first past the core's row. */\nexport const TABLE_SATURATED_AT = {};\n", p.saturated_at);
    let binds: Vec<String> = bindings.iter().map(|(name, at)| format!("{}: {at}", camel(name))).collect();
    out += &format!("/** The binding number of each name a shader binds (the shaders' own text), by the name camel-cased. */\nexport const BIND = {{ {} }} as const;\n", binds.join(", "));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    /// The layout files in the repository are those this code writes now: a record, a number or a binding that moved is written again by `npm run build`.
    #[test]
    fn the_layout_files_are_current() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
        let bindings = crate::bindings(&dir.join("../shaders")).unwrap_or_else(|e| panic!("{e}"));
        let held = |file: &str| std::fs::read_to_string(dir.join(file)).unwrap_or_else(|e| panic!("{file}: {e}"));
        assert!(held("../shaders/lib/layout.wgsl") == wgsl(), "web/shaders/lib/layout.wgsl is stale: run `npm run build` in web/");
        assert!(held("../src/layout.ts") == typescript(&bindings), "web/src/layout.ts is stale: run `npm run build` in web/");
    }

    /// A WGSL name is camel-cased as the page reads it.
    #[test]
    fn names_are_camel_cased() {
        assert_eq!(camel("animals_tex"), "animalsTex");
        assert_eq!(camel("land"), "land");
    }
}
