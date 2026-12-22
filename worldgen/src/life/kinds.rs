//! The table of starting kinds of cover: the genes each starts with, and where, when and how much is placed.

use pcore::cover;

/// One row of the table of starting kinds: its name, when it is placed (years after the first life), the key of its
/// random draws, fixed with the kind so its placing does not move when the table changes; its genes
/// (`pcore::cover::NG`), kg per m², and the chance per land cell. Its row is its label (`Cover::root`, the tape's
/// `root_<k>_*` columns).
pub struct Kind {
    /// What the seeding line calls it (physical terms only)
    pub name: &'static str,
    pub year: u64,
    pub key: u32,
    pub genes: [f32; cover::NG],
    pub kg: f64,
    pub chance: f64,
}

/// `s` with the genes of `d` (gene, value) set.
const fn with<const N: usize>(mut s: [f32; N], d: &[(usize, f32)]) -> [f32; N] {
    let mut i = 0;
    while i < d.len() {
        s[d[i].0] = d[i].1;
        i += 1;
    }
    s
}

/// The cover of the starting light-eaters: a light capacity of 10^-4.176 mol per kg of dry leaf at the leaf mass per area
/// `Physics::lma_ref` (the capacity of 10^-5 per kg of living cover that a kg of leaf of a share 0.6 of it, a quarter
/// dry, holds; a kind keeps its capacity per kg of living cover by `LIGHT` falling as `LEAF` rises) that a full summer's light about fills at a capture area of
/// 2.5 m² per kg of living cover (a herb's 20 m² per kg of leaf, a quarter of its dry mass leaf, and a kg of it dry is
/// 2 kg living: half of it matter, at a quarter dry): thin leaves of 0.06 kg dry per m² (`LMA` -1.222; deciduous leaves
/// 0.03 to 0.1; Wright and others 2004, from memory) and 0.6 of its living cover leaves (`LEAF`: 0.6 × 0.25 / 0.06 = 2.5 m² per kg), walls as much as its matter (cell walls are about half a herb's
/// dry mass), a tenth of its built cover kept as fuel, frozen below 258 K (temperate herbs survive −10 to −20 °C;
/// Sakai and Larcher 1987, from memory), fully active until its roots have drawn half
/// the liquid its ground holds for them (`MOIST` -0.3: FAO-56's depletion fraction of 0.5), a tenth of what it builds
/// to seeds, the fixing reaction off (`FIXERS` of the cells turn it on), a twentieth of its roots' volume gas space (`GAS`:
/// plants of drained ground hold 2 to 7%; Justin and Armstrong 1987), the solids that slow a reaction off (`SPLIT_CURBS`,
/// `BURN_CURBS` at -8, 2 below their off level, `cover::OFF`); 0.1 kg per m² on every land cell.
const COVER_GENES: [f32; cover::NG] = [-4.176, 0.4, 0.0, -1.0, 258.0, -0.3, 0.1, -1.0, -11.0, 0.05, -8.0, -8.0, -1.222];

/// The genes of the big slow cover, a tree: walls ten times its matter (its matter holds 2.5% of the fixed element, so
/// the whole about 0.23%, as a forest stand's mean of 0.2 to 0.4%; Cole and Rapp 1981, from memory), the herb's light
/// capacity per kg of living cover, 1 m² of capture area per kg of living cover, from needles of 0.15 kg dry per m²
/// (`LMA` -0.824; needles 0.2 to 0.4, firs and spruces from 0.15) that are 0.6 of its living cover (`LEAF`) (a leaf area of 5 m² per m² on 14 kg/m²
/// of dry matter at walls ten times its matter, the low end of temperate forests' 10 to 50 kg/m², Whittaker and Likens
/// 1975; more living cover would cost more upkeep than a stand's light stores), a fifth of its built cover kept as
/// fuel, 5% of what it builds to seeds, the reference repair gene 0 for background wear, and frozen below 243 K (the twigs of temperate
/// broad-leaved trees survive −25 to −40 °C; Sakai and Larcher 1987, from memory).
const TREE: [f32; cover::NG] = with(
    COVER_GENES,
    &[
        (cover::LEAF, 0.6),
        (cover::LMA, -0.824),
        (cover::WALLS, 1.0),
        (cover::STORE, -0.7),
        (cover::SEED, 0.05),
        (cover::REPAIR, 0.0),
        (cover::FROST, 243.0),
    ],
);

/// The genes of a big slow cover of wet ground: the tree's, but fully active only while its ground holds nine tenths of
/// what it holds for roots (`MOIST` -0.05), and dormant sooner where it dries. In full leaf, `LIGHT` and the mass and
/// share of leaves give 2.16 times the tree's light capacity per living kg at equal moisture need. The higher moisture
/// need raises the ratio to 3.84 where both are fully active. It has thin leaves of 0.05 kg dry per m² (`LMA` -1.301),
/// a share 0.28 of its living cover (1.4 m² of capture area per kg of living cover), and freezes below
/// 267 K (tender, as the trees of warm swamps: where the line of this kind in the runs settles, 265 to 270 K; its thin leaves
/// freeze at 268 K, `leaf_limit`), and roots whose volume is
/// three tenths gas space (`GAS`: plants of wet ground hold 20 to 55%; Justin and Armstrong 1987). Drought-avoiding
/// trees of wet ground hold more capacity per leaf and close their pores early (Wright and others 2004, from memory).
const WET_TREE: [f32; cover::NG] = with(
    TREE,
    &[(cover::LIGHT, -3.845), (cover::MOIST, -0.05), (cover::LEAF, 0.28), (cover::LMA, -1.301), (cover::FROST, 267.0), (cover::GAS, 0.3)],
);

/// The genes of a hardy big slow cover of wet ground: the wet ground's tree (`WET_TREE`), frozen below 243 K as the
/// tree (`TREE`): the trees of cold wet ground, alders, willows and black spruce, survive −40 °C and colder (Sakai and
/// Larcher 1987, from memory), so the limit is the tree's, set no lower than the one cold kind the roster has.
const HARDY_WET_TREE: [f32; cover::NG] = with(WET_TREE, &[(cover::FROST, 243.0)]);

/// The genes of an evergreen big slow cover of mild frost: the tree's (`TREE`) with thicker, long-lived leaves (0.7 m² of
/// capture area per kg of living cover: 0.2 kg dry per m², `LMA` -0.699, 0.57 of its living cover) and frozen below 261 K: the evergreen broad-leaved trees of warm-temperate
/// forests, laurels and evergreen oaks, survive −7 to −15 °C (Sakai and Larcher 1987, from memory), between the
/// temperate trees' −25 to −40 °C and the tender trees' near 0 °C. Evergreen leaves are thick and long-lived (the leaf
/// economics spectrum, Wright and others 2004).
const MILD_TREE: [f32; cover::NG] = with(TREE, &[(cover::LIGHT, -4.154), (cover::LEAF, 0.57), (cover::LMA, -0.699), (cover::FROST, 261.0)]);

/// The genes of a woody slow cover of dry ground: walls three times its matter, thick leaves (0.5 m² of capture area
/// per kg of living cover: 0.25 kg dry per m², `LMA` -0.602, half of its living cover), fully active down to a tenth of what its ground holds for roots (`MOIST` -1: its capacity
/// per kg the herb's at that need only with a light gene 0.6 higher, so it is slower where the ground is wet), a fifth
/// of its built cover kept as fuel, slower repair, frozen below 263 K (evergreen shrubs of dry summers survive −7 to
/// −15 °C; Sakai and Larcher 1987, from memory), and 15% of its soft tissue as the solid that
/// slows the splitting of walls (`SPLIT_CURBS`). Plants of dry ground have thick, long-lived leaves and slow growth (the
/// leaf economics spectrum, Wright and others 2004), and the evergreen shrubs of dry ground hold 10 to 20% of their dry
/// leaf mass as such solids (docs/numbers.md, "substances 23 and 24").
const DRY_WOODY: [f32; cover::NG] = with(
    COVER_GENES,
    &[
        (cover::LIGHT, -3.497),
        (cover::LEAF, 0.5),
        (cover::LMA, -0.602),
        (cover::WALLS, 0.5),
        (cover::STORE, -0.7),
        (cover::FROST, 263.0),
        (cover::MOIST, -1.0),
        (cover::SEED, 0.08),
        (cover::REPAIR, -0.5),
        (cover::SPLIT_CURBS, -0.824),
    ],
);

/// The genes of a tall fast cover: walls 2.5 times its matter in thin stems, thin leaves (3.2 m² of capture area per kg
/// of living cover: 0.06 kg dry per m² like the herb's, 0.76 of it), a light capacity a quarter above the herb's, fully active down to a third of what its ground holds
/// for roots, a quarter of what it builds to seeds, a short life (repair -1), frozen below 271 K (tender, as the fast
/// trees of warm forests' gaps, hurt by the first frost; Sakai and Larcher 1987, from memory), and 3% of its soft tissue as the solid
/// that slows the burning of fuel (`BURN_CURBS`): plants that make such a solid hold about 1 to 5% of their
/// dry leaf mass so (from memory).
const TALL_FAST: [f32; cover::NG] = with(
    COVER_GENES,
    &[
        (cover::FROST, 271.0),
        (cover::LIGHT, -4.179),
        (cover::LEAF, 0.76),
        (cover::WALLS, 0.4),
        (cover::MOIST, -0.5),
        (cover::SEED, 0.25),
        (cover::BURN_CURBS, -1.523),
    ],
);

/// Starting kinds of cover, in the order the roster places them. A row sets only what the laws read (genes, and where,
/// when and how much): kinds are initial conditions, never rules.
pub const KINDS: [Kind; 10] = [
    // Small and fast, seeds spread wide, frost-tender as annual weeds (−5 °C); the light-eaters (`COVER_GENES`); big and
    // slow (`TREE`), seeds stay.
    Kind {
        name: "small fast light-eaters",
        year: 0,
        key: 2,
        genes: with(
            COVER_GENES,
            &[
                (cover::FROST, 268.0),
                (cover::LIGHT, -4.182),
                (cover::LEAF, 0.9),
                (cover::WALLS, -0.3),
                (cover::SEED, 0.3),
                (cover::REPAIR, -1.2),
            ],
        ),
        kg: 0.05,
        chance: 0.6,
    },
    Kind { name: "light-eaters", year: 0, key: 0, genes: COVER_GENES, kg: 0.1, chance: 1.0 },
    Kind { name: "big slow light-eaters", year: 0, key: 3, genes: TREE, kg: 0.3, chance: 0.4 },
    // At the ends of what the laws weigh against each other: big and slow on wet ground (`WET_TREE`), woody and slow on
    // dry ground (`DRY_WOODY`), tall and fast with seeds spread wide (`TALL_FAST`).
    Kind { name: "big light-eaters of wet ground", year: 0, key: 10, genes: WET_TREE, kg: 0.3, chance: 0.4 },
    Kind { name: "woody light-eaters of dry ground", year: 0, key: 11, genes: DRY_WOODY, kg: 0.1, chance: 0.5 },
    Kind { name: "tall fast light-eaters", year: 0, key: 12, genes: TALL_FAST, kg: 0.05, chance: 0.6 },
    // The wet ground's tree of cold places (`HARDY_WET_TREE`), placed as the tender one.
    Kind { name: "hardy big light-eaters of wet ground", year: 0, key: 13, genes: HARDY_WET_TREE, kg: 0.3, chance: 0.4 },
    // The evergreen tree of mild frost (`MILD_TREE`), placed as the tree.
    Kind { name: "evergreen big light-eaters of mild frost", year: 0, key: 14, genes: MILD_TREE, kg: 0.3, chance: 0.4 },
    // Hardy soft cover: thicker leaves and root gas space favour cold, wet ground;
    // it keeps the small kind's low walls and seed allocation (Wright et al. 2004;
    // Justin and Armstrong 1987; Sakai and Larcher 1987).
    Kind {
        name: "hardy small light-eaters",
        year: 0,
        key: 2,
        genes: with(
            COVER_GENES,
            &[
                (cover::FROST, 253.0),
                (cover::LMA, -0.824),
                (cover::LEAF, 0.6),
                (cover::WALLS, -1.3),
                (cover::SEED, 0.3),
                (cover::REPAIR, -1.2),
                (cover::MOIST, -0.15),
                (cover::GAS, 0.25),
            ],
        ),
        kg: 0.05,
        chance: 0.6,
    },
    // Hardy thick-leaved wet-ground woody cover, retaining the hardy wet tree's root and light traits with thicker leaves
    // (same references as above).
    Kind {
        name: "hardy evergreen light-eaters of wet ground",
        year: 0,
        key: 13,
        genes: with(HARDY_WET_TREE, &[(cover::LEAF, 0.57), (cover::LMA, -0.699)]),
        kg: 0.3,
        chance: 0.4,
    },
];

/// The standard roster of `ew run --roster`: eight rows of `KINDS`, each placed at its `year`.
pub const ROSTER: [usize; 8] = [0, 1, 2, 3, 4, 5, 6, 7];

/// A founding mix with cold, wet variants of its small and hardy wet kinds.
pub const COLD_ROSTER: [usize; 8] = [8, 1, 2, 3, 4, 5, 9, 7];

/// The row of the light-eaters in `KINDS`.
pub const LIGHT_ROW: usize = 1;

/// The kind `ew run` places without `--roster` (a row of `KINDS`): the light-eaters.
pub const ONE: [usize; 1] = [LIGHT_ROW];
