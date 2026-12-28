//! What the page reads each frame: the tape's header and frame, the cells' table, the flows and the things on the map.

use crate::{give, with, DISCHARGE_SHOWS, LOAD_SHOWS, OUT};
use pcore::edit::Shown;
use pcore::space::cells::Rule;
use pcore::World;
use serde_json::json;
use tape::LAYERS;

/// The header of a tape for this world, as JSON (no frames, series or events yet), with what a shell draws the ground
/// by: the tiles (`view::Ground`: texels a side, the gutter, the depths from the coarsest to the finest, the most steps
/// by which a texel names its channel's sample, and the length its place along its channel is kept modulo; the numbers
/// of a row of the table, `view::Table`, of a kind of cover of a square, of the places of its cell's patches and of the
/// dead walls standing on them;
/// the reflectance of the walls the cover builds), the terrain's samples (across,
/// down, their depth), the numbers of the laws the shell applies inside a cell (`Physics`), the discharge per metre a
/// pixel takes past which a channel shows as a line, m³/s per m (`view::TYPICAL_RUNOFF` × `view::SHOW_M`), that line's
/// law (`view::LINE_PX`, `LINE_GROW`, `LINE_MOST`), how many times the mean flow the flood that shapes a channel's
/// bed passes (`view::FLOOD`) with the power a channel's water widens by at one place (`view::STATION_EXP`), what a
/// flood's liquid carries, g/m³ (`flow::SHEET_LOAD_G`), and the volume of a mol of the key liquid, m³.
#[no_mangle]
pub extern "C" fn meta() -> *const u8 {
    let head = with(|l| {
        let (w, g, ph) = (&l.world, &l.world.map, &l.world.cfg.phys);
        let layers: Vec<_> =
            LAYERS.iter().map(|l| json!({"name": l.name, "unit": l.unit, "scale": l.scale, "min": l.min, "max": l.max})).collect();
        let depths = view::depths(g);
        let s = w.terrain_samples();
        // The reflectance of the walls the cover builds, by which a shell colours its stems.
        let parts = pcore::cover::Parts::of(&w.chem);
        let walls = parts.as_ref().map_or([0.0; 3], |p| w.chem.subs[p.sub[pcore::cover::WALL]].refl[0]);
        // The volume of a mol of the key liquid, m³, by which a shell reads the rain (mol/m²/s) as a depth a year.
        let liquid_m3 = parts.map_or(0.0, |p| w.chem.molar_volume(p.liquid, pcore::chem::Phase::Liquid));
        json!({
            "w": g.w, "h": g.h, "cell_m": g.side, "square_depth": g.square_depth(), "globe": g.wrap, "lat_north": w.cfg.lat_north, "lat_south": w.cfg.lat_south,
            "seed": w.seed, "adaptive": w.cell_rule == Rule::Alike, "coarse_ground": w.map.coarse_ground(), "shape": w.terrain.shape, "days_per_year": w.days_per_year(), "layers": layers,
            "tiles": {"size": view::TILE, "gutter": view::GUTTER, "list_rows": view::LIST_ROWS, "depths": [depths.start(), depths.end()], "step_most": view::STEP_MOST, "along_wrap": view::ALONG_WRAP_M, "row": view::ROW, "kind_row": view::KIND_ROW, "place_row": view::PLACE_ROW, "dead_row": view::DEAD_ROW, "walls": walls},
            "samples": {"across": s.across, "down": s.down, "depth": s.depth(), "dunes": !w.map.wrap,
                "duneAngle": (w.terrain.shape == pcore::space::terrain::Shape::Dunes).then(|| pcore::space::dunes::formation_angle(w.seed))},
            "laws": {"soil_m": ph.soil_m, "wet_depth": ph.wet_depth, "rooted_from": ph.rooted_from, "channel_width": ph.channel_width, "channel_width_exp": ph.channel_width_exp, "channel_depth": ph.channel_depth, "channel_depth_exp": ph.channel_depth_exp, "line": view::TYPICAL_RUNOFF * view::SHOW_M, "line_law": [view::LINE_PX, view::LINE_GROW, view::LINE_MOST], "flood": view::FLOOD, "station": view::STATION_EXP, "film": pcore::edit::FLOODED_LEAST_M, "flood_load": pcore::flow::SHEET_LOAD_G, "liquid_m3": liquid_m3},
            "frames": [], "series": {}, "series_units": {}, "events": [], "months": [],
        })
    });
    give(head.to_string().into_bytes())
}

/// The present state as one tape frame, and the cells' table made with it (`view::Table::frame`, read with `table`).
#[no_mangle]
pub extern "C" fn frame() -> *const u8 {
    let bytes = with(|l| {
        let (bytes, rows) = l.cells.frame(&l.world);
        (l.made, l.unframed) = (Some(rows), false);
        bytes
    });
    give(bytes)
}

/// The cell of each square of the map, row by row, u32 little-endian (`view::Table::squares`): the squares' rows of the
/// table are their cells' (`table`).
#[no_mangle]
pub extern "C" fn squares() -> *const u8 {
    let cells: Vec<u32> = with(|l| l.cells.squares().iter().map(|&i| i as u32).collect());
    give(cells)
}

/// The version of the grid of cells: one more each time they changed (`Live::regridded`), so the page takes `squares`
/// again.
#[no_mangle]
pub extern "C" fn grid_version() -> u32 {
    with(|l| l.grid)
}

/// The cells' table made with the last frame, handed over once, 32-bit words little-endian: the melting point of the
/// frozen cover (f32), the kinds a cell holds, the cells, the ponds (u32), the sun's height at noon in the month (f32,
/// radians), each pond's level then its fetch (f32), the
/// first `view::ROW` numbers of every cell's row (f32), the count of the cells whose rows past them the page does not
/// hold as they are (u32), those cells (u32), and their rows past the first numbers (f32), one after the other. The page
/// holds the table of the frame before (`Live::held`): a cell's cover is sent when it differs from it
/// (`view::Rows::changed`), all of them where `whole` is not 0 (a new world) or the page holds none.
#[no_mangle]
pub extern "C" fn table(whole: u32) -> *const u8 {
    let words = with(|l| {
        let rows = l.made.take().expect("a frame is made first");
        let n = rows.cells.len() / view::Rows::row_len(rows.kinds);
        let changed = match l.held.as_ref().filter(|_| whole == 0) {
            Some(held) => rows.changed(held),
            None => (0..n as u32).collect(),
        };
        let mut words =
            Vec::with_capacity(6 + 2 * rows.ponds.len() + n * view::ROW + changed.len() * (1 + view::Rows::row_len(rows.kinds)));
        words.extend([rows.melt.to_bits(), rows.kinds as u32, n as u32, rows.ponds.len() as u32, rows.sun.to_bits()]);
        words.extend(rows.ponds.iter().chain(&rows.fetch).map(|v| v.to_bits()));
        words.extend((0..n).flat_map(|i| &rows.cell(i)[..view::ROW]).map(|v| v.to_bits()));
        words.push(changed.len() as u32);
        words.extend(&changed);
        words.extend(changed.iter().flat_map(|&i| &rows.cell(i as usize)[view::ROW..]).map(|v| v.to_bits()));
        l.held = Some(rows);
        words
    });
    give(words)
}

/// What runs through each of the terrain's samples, m³/s, and what it carries, g/m³, row by row, two 16-bit floats
/// little-endian a sample (`view::Table::discharge`, `view::Table::load`): when the page has none yet, or one has
/// changed by more than `DISCHARGE_SHOWS` or `LOAD_SHOWS` since it was last sent (a sample that ran dry or began to run
/// or to carry counts); else nothing (`out_len` 0).
#[no_mangle]
pub extern "C" fn discharge() -> *const u8 {
    let halves = with(|l| {
        let q = l.cells.discharge(&l.world);
        let load = l.cells.load(&l.world, &q);
        crate::edit::touch_rivers(l, &q);
        let off = |a: f32, b: f32, share: f64| (a > 0.0) != (b > 0.0) || (a as f64 - b as f64).abs() > share * b.max(a) as f64;
        let moved = |(&q, &c): (&f32, &f32), [sent_q, sent_c]: &[f32; 2]| off(q, *sent_q, DISCHARGE_SHOWS) || off(c, *sent_c, LOAD_SHOWS);
        if l.sent.len() == q.len() && !q.iter().zip(&load).zip(&l.sent).any(|(now, was)| moved(now, was)) {
            return Vec::new();
        }
        l.sent = q.iter().zip(&load).map(|(&q, &c)| [q, c]).collect();
        l.sent.iter().flat_map(|v| v.map(view::half)).collect()
    });
    give(halves)
}

/// Where load came into a body of standing liquid in the last month (`Counters::plumes`): each the terrain's sample
/// (u32) and how much, kg/s (f32), little-endian.
#[no_mangle]
pub extern "C" fn plumes() -> *const u8 {
    let bytes: Vec<u8> =
        with(|l| l.world.counts.plumes.iter().flat_map(|&(k, kg)| k.to_le_bytes().into_iter().chain(kg.to_le_bytes())).collect());
    give(bytes)
}

/// The flood the surges and deluges left on the land since their sheet last ran off, for the page to draw it
/// (`Act::Surge`, `Act::Rain`: one flood path, `edit::flood`; little-endian, three lists, each after its length as a u32):
/// 1. Each land sample a flood stood over (`Aftermath::flood`; never one under the open liquid or a pond: those are no
///    flood), by the samples' order: the sample (u32), then how deep its liquid stands over the sample's ground (f32,
///    m: as its course ended, the water its course left standing in the low ground and the hollows; falling as the sheet
///    drains month by month; the one source of where the flood's water stands, sample by sample, and the depth of the
///    course's last frame there), the deepest it stood there (f32, m), the dead plants it carried there and laid, its
///    debris line (f32, kg/m²: none but along the edge of the flood), and how much of its mud still lies wet there (f32,
///    0..1: its mark, the ground it covered and left).
/// 2. Each terrain sample whose channel a flood swells (`flow::flood_channels`): the sample (u32), then that channel's
///    width and depth (f32, m; `Physics::channel` of the year's discharge and what the liquid the floods left standing
///    drains through it, `flow::sheet_runs`: right after a flood what its course's last frame drew, `course_advance`),
///    wider and deeper than the channel the page draws from `discharge`; its width no more than the page's tiles hold
///    its line for (`swollen_bytes`, `view::held_flow`). The mud its liquid carries is `discharge`'s load (g/m³).
/// 3. Each sample of the open liquid a flood's backwash ran into whose silt is still in suspension (`Aftermath::silt`),
///    by the samples' order: the sample (u32), then the share of the silt left (f32, 0..1).
///
/// All are empty where no sheet stands, no storm runs and no silt is out.
/// Of each channel `swollen` of the terrain's samples of `w` (`flow::swollen`): its sample, then its width as the page
/// draws it and the load its water carries, g/m³, after their count.
pub(crate) fn swollen_bytes(w: &World, swollen: &[(u32, pcore::flow::Channel, f32)], b: &mut Vec<u8>) {
    let s = w.terrain_samples();
    let ph = &w.cfg.phys;
    let held = view::held_flow(ph.channel_width_exp);
    b.extend((swollen.len() as u32).to_le_bytes());
    for &(k, c, load) in swollen {
        // (No wider than the channel the page's tiles hold its line for: `view::held_flow`.)
        let width = c.width.min(ph.channel(view::FLOOD * held(s.up[k as usize])).width);
        b.extend(k.to_le_bytes().into_iter().chain((width as f32).to_le_bytes()).chain(load.to_le_bytes()));
    }
}

/// The logs `logs` appended to `b`: how many (u32), then of each (f32 ×7, u32) its foot (squares), the angle of its axis,
/// its length and width, m, how far it has tipped over (1: lying), whether it floats (1) and its number in the course
/// (`Shown::id`; 0: laid).
pub(crate) fn log_bytes(logs: &[Shown], b: &mut Vec<u8>) {
    b.extend((logs.len() as u32).to_le_bytes());
    for s in logs {
        let l = &s.log;
        let row = [l.at[0], l.at[1], l.turn, l.length, l.width, s.tip, f32::from(u8::from(s.afloat))];
        row.iter().for_each(|v| b.extend(v.to_le_bytes()));
        b.extend(s.id.to_le_bytes());
    }
}

/// The logs the world keeps (`Aftermath::logs`) as the page draws them: lying, afloat where the liquid a flood left
/// stands over their sample deeper than they are thick.
fn kept_logs(w: &World) -> Vec<Shown> {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f32;
    let flood = &w.aftermath.flood;
    let stands = |k: u32| flood.binary_search_by_key(&k, |f| f.0).map_or(0.0, |at| flood[at].1[0]);
    w.aftermath
        .logs
        .iter()
        .map(|&log| {
            let k = (log.at[1] * per) as usize * s.across + (log.at[0] * per) as usize;
            Shown { log, tip: 1.0, afloat: stands(k as u32) > log.width, id: 0 }
        })
        .collect()
}

#[no_mangle]
pub extern "C" fn flood() -> *const u8 {
    let bytes = with(|l| {
        let w = &l.world;
        let reached = &w.aftermath.flood;
        // (A laid flood's mud is in the load last sent: `view::Table::load`.)
        let load = |k: u32| l.sent.get(k as usize).map_or(0.0, |s| s[1]);
        let swollen: Vec<_> = pcore::flow::flood_channels(w).into_iter().map(|(k, c, _)| (k, c, load(k))).collect();
        let silt = &w.aftermath.silt;
        let mut b = Vec::with_capacity(12 + 16 * reached.len() + 12 * swollen.len() + 8 * silt.len());
        b.extend((reached.len() as u32).to_le_bytes());
        for &(k, sample) in reached {
            b.extend(k.to_le_bytes().into_iter().chain(sample.into_iter().flat_map(f32::to_le_bytes)));
        }
        swollen_bytes(w, &swollen, &mut b);
        b.extend((silt.len() as u32).to_le_bytes());
        for &(k, left) in silt {
            b.extend(k.to_le_bytes().into_iter().chain(left.to_le_bytes()));
        }
        log_bytes(&kept_logs(w), &mut b);
        b
    });
    give(bytes)
}

/// What lies in each cell of the window from column `x` and row `y`, `w` x `h` squares: its slots of cover
/// (`view::things`), for the page to show.
#[no_mangle]
pub extern "C" fn things(x: f64, y: f64, w: f64, h: f64) -> *const u8 {
    let bytes = with(|l| view::things(&l.world, [x, y, w, h]));
    give(bytes)
}

/// The takers of every cell as `takers_version` last made them, for the page to draw as herds (`view::herds`).
#[no_mangle]
pub extern "C" fn takers() -> *const u8 {
    let bytes = with(|l| l.herds.0.clone());
    give(bytes)
}

/// The takers' list made anew from the world (`view::herds`) and its version: one more each time its bytes changed, so
/// the page asks `takers` only when it moved.
#[no_mangle]
pub extern "C" fn takers_version() -> u32 {
    with(|l| {
        let bytes = view::herds(&l.world);
        if bytes != l.herds.0 {
            l.herds = (bytes, l.herds.1.wrapping_add(1));
        }
        l.herds.1
    })
}

/// The marks of the small tools (`view::marks`: `MARK`, `MARK_WORDS` words of 32 bits each), for the page to draw into the ground.
#[no_mangle]
pub extern "C" fn marks() -> *const u8 {
    let words = with(|l| view::marks(&l.world));
    give(words)
}

/// The ways of the takers of the last years (`view::Ways`), as the module's list.
#[no_mangle]
pub extern "C" fn ways() -> *const u8 {
    let bytes = with(|l| l.ways.bytes().0.to_vec());
    give(bytes)
}

/// The version of the ways' list: one more each time its bytes changed, so the page asks `ways` only when it moved.
#[no_mangle]
pub extern "C" fn ways_version() -> u32 {
    with(|l| l.ways.bytes().1)
}

/// The length in bytes of what the last call that returns bytes returned (`meta`, `frame`, `table`, `tile`, `rock`,
/// `rock_rows`, `preview` and the others).
#[no_mangle]
pub extern "C" fn out_len() -> usize {
    OUT.with(|o| o.borrow().place().1)
}
