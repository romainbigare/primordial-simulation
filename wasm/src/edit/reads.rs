//! What the page reads of a place and of a tool: the probe, the run-up of a wave and the brush.

use super::*;
use crate::shown::Area;
use crate::tool::Tool;
use crate::world::handed;
use crate::{give, with};
use pcore::edit::Brush;
use pcore::World;
use serde_json::json;

/// What the page's edits read of the cell under the place `x`, `y` (squares from the map's north-west corner), as JSON:
/// the cell, its edges in squares [west, north, east, south], its land, m², the patches of its cover, whether heat
/// added there lights it (`flame::needed`: "yes", or the reason it does not, `flame::Unlit`), and the way to the
/// nearest open low ground (`low`, `nearest_low`; null where there is none).
#[no_mangle]
pub extern "C" fn probe(x: f64, y: f64) -> *const u8 {
    let out = with(|l| {
        let w = &l.world;
        let i = w.cell_under([x, y]);
        let fire = pcore::flame::needed(w, i, 1.0).map_or_else(|why| format!("{why:?}"), |_| String::from("yes"));
        json!({"cell": i, "bounds": w.map.bounds(i), "land": pcore::contract::land(w, i), "patches": w.life.cover(i).patch_count(), "fire": fire, "low": nearest_low(w, [x, y])})
    });
    give(out.to_string().into_bytes())
}

/// Where a wave `height` m high as wide as a brush of `radius` m comes ashore for the tool `tool` (`Tool::Surge`: from the
/// sea at the coast nearest the place (x, y) in squares; `Tool::RingSurge`: from the body of liquid at it, along its shore within `radius`) and how far it runs
/// up the land (`Course::ashore` of its course run to its end on a copy of the world, `Live::forecast`, `Act::Surge`): the one rule the page's
/// drawn wave follows (handover.md 11.3). Little-endian: whether it comes ashore at all (u32; 0: the sea lies beyond the
/// reach of the wave, and nothing follows), the terrain's samples a row and a square's side (u32), the count of samples
/// (u32), the height of the wave (f32, m: the one asked, or the highest the liquid it rises from holds), the place it comes
/// ashore at and the unit vector from it toward the open liquid, east and south (four f32, in squares), then each sample by the samples' order (u32), the level the surge's surface stands at there over 0 m (f32,
/// m), and how far that stands over the sample's surface (f32, m: over none, it does not flood it). Past the edge of the
/// flood a sample beside it holds the highest level that came to it, under its ground, so the edge lies between them,
/// where the level meets the ground.
#[no_mangle]
pub extern "C" fn run_up(x: f64, y: f64, radius: f64, height: f64, tool: u32) -> *const u8 {
    let bytes = with(|l| {
        let Some(e) = Tool::of(tool).filter(|t| t.source().is_some()).and_then(|t| t.flood_edit([x, y], radius, height)) else {
            return 0u32.to_le_bytes().to_vec();
        };
        let Some(ashore) = crate::course::ashore_of(l, e) else { return 0u32.to_le_bytes().to_vec() };
        let w = &l.world;
        let across = w.terrain_samples().across as u32;
        let per = across / w.map.w as u32;
        let mut b = Vec::with_capacity(36 + 12 * ashore.levels.len());
        [1, across, per, ashore.levels.len() as u32].iter().for_each(|v| b.extend(v.to_le_bytes()));
        [ashore.height, ashore.at[0], ashore.at[1], ashore.seaward[0], ashore.seaward[1]]
            .iter()
            .for_each(|&v| b.extend((v as f32).to_le_bytes()));
        for &(k, level, over) in &ashore.levels {
            b.extend((k as u32).to_le_bytes().into_iter().chain((level as f32).to_le_bytes()).chain((over as f32).to_le_bytes()));
        }
        b
    });
    give(bytes)
}

/// The way from the place `at` (squares) to the centre of the nearest terrain sample in the open low ground (a pond of
/// no pass), squares east and south; none where the map has none.
pub(super) fn nearest_low(w: &World, at: [f64; 2]) -> Option<[f64; 2]> {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let open = |k: usize| s.pond[k] != pcore::space::network::NONE && s.ponds[s.pond[k] as usize].pass == pcore::space::network::NONE;
    let way = |k: usize| [((k % s.across) as f64 + 0.5) / per - at[0], ((k / s.across) as f64 + 0.5) / per - at[1]];
    (0..s.h.len()).filter(|&k| open(k)).map(way).min_by(|a, b| a[0].hypot(a[1]).total_cmp(&b[0].hypot(b[1])))
}

/// The height, m, of the wave a crater of radius `crater` m raises in standing liquid (`World::splash_height`).
#[no_mangle]
pub extern "C" fn splash_height(crater: f64) -> f64 {
    with(|l| l.world.splash_height(crater))
}

/// The starting kinds the world's plan places, as JSON: each its row of `worldgen::life::KINDS` and its name.
#[no_mangle]
pub extern "C" fn kinds() -> *const u8 {
    let out = with(|l| {
        let rows: Vec<_> = l.plan.kinds.iter().map(|&(row, _)| json!({"row": row, "name": worldgen::life::KINDS[row].name})).collect();
        serde_json::Value::Array(rows)
    });
    give(out.to_string().into_bytes())
}

/// The brush of radius `radius` m with the tool of code `tool` (`Tool`: one that paints, `Tool::paints`) at the places the page handed in (`input`: of each its x and y in
/// squares and its amount, three f64 little-endian), between two months: by its amount (`shape`, `lake`, `burn`, `rain`: m of liquid at its centre), or
/// of the starting kind of row `row` (`keep_planting`; of `impact`, 1 to settle at once). A paint of the ground makes all its places in one call
/// (`shape`); another tool makes them in turn and answers for the last. The first call of a stroke begins it
/// (`Stroke`), with the world as it was (`ready`, else a copy) for its undo. Returns, as JSON, what the tool says
/// (`cells`, whether it changed the world), and what the page is to be sent: the preview of the ground moved
/// (`preview`: "paint", the part the paint may have moved; "whole"; or none, "") and a frame of the world (`frame`); or,
/// for a tool the brush has not or a paint of no places, why it is refused (`refused`), and nothing is done.
#[no_mangle]
pub extern "C" fn brush(tool: u32, radius: f64, row: u32) -> *const u8 {
    let f64_at = |c: &[u8], i: usize| f64::from_le_bytes(c[8 * i..8 * (i + 1)].try_into().expect("eight bytes"));
    let stamps: Vec<([f64; 2], f64)> = handed().chunks_exact(24).map(|c| ([f64_at(c, 0), f64_at(c, 1)], f64_at(c, 2))).collect();
    let Some(tool) = Tool::of(tool).filter(|t| t.paints()) else {
        return give(json!({"refused": format!("The core has no brush tool {tool}.")}).to_string().into_bytes());
    };
    if stamps.is_empty() {
        return give(json!({"refused": format!("The paint has no place.")}).to_string().into_bytes());
    }
    let out = with(|l| {
        stroke(l);
        l.painted = Area::NONE;
        match tool {
            Tool::Shape => return shape(l, &stamps, radius),
            Tool::Impact => return impact(l, &stamps, radius, row == 1),
            Tool::Lake => return lake(l, &stamps, radius),
            _ => {}
        }
        let mut out = serde_json::Value::Null;
        for &(centre, amount) in &stamps {
            let b = Brush { centre, radius_m: radius };
            out = match tool {
                Tool::Burn => burn(l, b, amount),
                Tool::Rain => keep_raining(l, b, amount),
                // (The rest of the tools that paint: `Tool::Plant`.)
                _ => keep_planting(l, b, row),
            };
        }
        out
    });
    give(out.to_string().into_bytes())
}
