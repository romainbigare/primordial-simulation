//! The ground's tiles of the live viewer (the second worker's instance, `view::Ground`), which need no world: the
//! ground of a new island or of a saved world, made again on the relief the world built, its tiles and its rock.

use crate::world::handed;
use crate::{give, island, shape_of, Out, GROUND, OUT};

/// The ground a worker draws (`view::Ground`), and the reflectance of each make of its bed, which its rock is coloured
/// by (`colours`).
pub(crate) struct Drawn {
    ground: view::Ground,
    colours: Vec<[f64; 3]>,
}

impl Drawn {
    fn new(ground: view::Ground) -> Drawn {
        Drawn { ground, colours: colours() }
    }
}

/// The reflectance of each make of the bed, its substances' by volume (as `tape::layers::bed_colour` reads a cell's).
fn colours() -> Vec<[f64; 3]> {
    let (chem, init) = worldgen::chemistry::chemistry0();
    init.makes
        .iter()
        .map(|make| {
            let v: f64 = make.iter().map(|p| p.1).sum();
            std::array::from_fn(|c| make.iter().map(|&(k, f)| f * chem.subs[k].refl[0][c] as f64).sum::<f64>() / v.max(1e-12))
        })
        .collect()
}

/// Run `f` on the ground; panics if `ground` or `ground_of_parts` has not been called.
fn with_ground<T>(f: impl FnOnce(&mut Drawn) -> T) -> T {
    GROUND.with(|c| f(c.borrow_mut().as_mut().expect("no ground: call ground first")))
}

/// The ground made by `ground` made again on the samples the relief handed in (`input`, from `relief`) builds
/// (`view::Ground::rebuild_from`): returns a byte for each square of the map, row by row, 1 where its tiles changed;
/// or, past them, why the relief was refused, as text. The rock it changed is read with `rock_rows`.
#[no_mangle]
pub extern "C" fn ground_built() -> *const u8 {
    let bytes = handed();
    let out = with_ground(|d| d.ground.rebuild_from(&bytes));
    give(match out {
        Ok(squares) => squares.iter().map(|&c| c as u8).collect(),
        Err(e) => e.into_bytes(),
    })
}

/// The ground made by `ground` with its ponds' liquid standing at the levels handed in (`input`: one f64 little-endian
/// a pond of its samples, NaN where one holds none: the levels of the table, `view::Table::frame`), its shore drawn at them
/// (`view::Ground::stand`): returns a byte for each square of the map, row by row, 1 where its tiles changed.
#[no_mangle]
pub extern "C" fn ground_stood() -> *const u8 {
    let stood: Vec<f64> = handed().chunks_exact(8).map(|c| f64::from_le_bytes(c.try_into().expect("eight bytes"))).collect();
    let squares = with_ground(|d| d.ground.stand(&stood));
    give(squares.iter().map(|&c| c as u8).collect::<Vec<u8>>())
}

/// Keep the ground `g`; nothing (`out_len` 0), or why its tiles cannot be drawn (`view::Ground::drawable`), as text.
fn keep(g: view::Ground) -> Vec<u8> {
    let why = g.drawable().err().unwrap_or_default();
    GROUND.with(|c| *c.borrow_mut() = Some(Drawn::new(g)));
    why.into_bytes()
}

/// Make the ground of the island `new_world` makes from `seed`, `size`, the latitudes `south` and `north` and `shape`
/// (`view::Ground`): its terrain and its map's squares (`worldgen::terrain::island_ground`; how its cells are cut does
/// not change the ground), with the default laws. Returns nothing (`out_len` 0), or why it cannot be drawn (`keep`).
#[no_mangle]
pub extern "C" fn ground(seed: u32, size: u32, south: f64, north: f64, shape: u32, reduced: u32) -> *const u8 {
    if reduced > 1 {
        return give(b"Unknown terrain detail".to_vec());
    }
    let (seed, cfg) = (seed as u64, island((south, north)));
    let (map, terrain) = worldgen::terrain::island_ground(seed, (size as usize, size as usize), shape_of(shape), &cfg.phys);
    let map = if reduced == 1 { map.reduced() } else { map };
    give(keep(view::Ground::new(seed, map, terrain, (cfg.lat_south, cfg.lat_north), &cfg.phys, cfg.gravity)))
}

/// Make the ground of the parts handed in (`input`; `view::Ground::from_parts`, from `ground_parts` of the world's worker):
/// the ground of a saved world, which this worker makes without reading the world. Returns nothing (`out_len` 0), or why
/// it is refused or cannot be drawn (`keep`), as text.
#[no_mangle]
pub extern "C" fn ground_of_parts() -> *const u8 {
    give(match view::Ground::from_parts(&handed()) {
        Ok(ground) => keep(ground),
        Err(e) => e.into_bytes(),
    })
}

/// The tile of `depth` at column `x` and row `y` of tiles of the ground made by `ground`, 16-bit floats little-endian
/// (`view::Ground::tile`); nothing (`out_len` 0) for a depth the ground is not drawn at.
#[no_mangle]
pub extern "C" fn tile(depth: u32, x: i32, y: i32) -> *const u8 {
    let previous = OUT.with(|o| match std::mem::replace(&mut *o.borrow_mut(), Out::Bytes(Vec::new())) {
        Out::Halves(v) => v,
        _ => Vec::new(),
    });
    let texels = with_ground(|d| {
        let depth = u8::try_from(depth).ok().filter(|t| d.ground.depths().contains(t));
        depth.map_or_else(Vec::new, |t| d.ground.tile_into(t, x as i64, y as i64, previous))
    });
    give(texels)
}

/// The rock of each of the terrain's samples of the ground made by `ground`, 16-bit floats little-endian
/// (`view::Ground::rock`).
#[no_mangle]
pub extern "C" fn rock() -> *const u8 {
    let texels = with_ground(|d| d.ground.rock(&d.colours));
    give(texels)
}

/// The rock changed by `ground_built` since the last read (`view::Ground::rock_rows`), 16-bit floats little-endian: first
/// the band of rows of samples it holds, its first row and the row past its last, as two u32 (each two 16-bit words,
/// the low first); then of each of the rock's four planes those rows (`rock`).
#[no_mangle]
pub extern "C" fn rock_rows() -> *const u8 {
    let out = with_ground(|d| {
        let ((from, to), band) = d.ground.rock_rows(&d.colours);
        let word = |v: usize, high: bool| (if high { v >> 16 } else { v & 0xFFFF }) as u16;
        let mut out = Vec::with_capacity(4 + band.len());
        out.extend([word(from, false), word(from, true), word(to, false), word(to, true)]);
        out.extend(band);
        out
    });
    give(out)
}

/// The drawn downstream channel nearest the requested outlet, as map squares and metres in JSON.
#[no_mangle]
pub extern "C" fn ground_course(x: f64, y: f64) -> *const u8 {
    let result = with_ground(|d| match d.ground.channel_course([x, y]) {
        Ok(points) => serde_json::json!({"points": points}),
        Err(reason) => serde_json::json!({"error": reason}),
    });
    give(result.to_string().into_bytes())
}

/// Install the current secondary links after any rebuild and return the squares touched by either geometry.
#[no_mangle]
pub extern "C" fn ground_linked() -> *const u8 {
    let bytes = handed();
    give(match with_ground(|d| d.ground.set_forks_bytes(&bytes)) {
        Ok(squares) => squares.into_iter().map(u8::from).collect(),
        Err(e) => e.into_bytes(),
    })
}
