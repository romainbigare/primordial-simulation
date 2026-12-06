//! The live world's edits (god mode, handover.md 11): what the page's tools read of a place, the brush and its
//! strokes, their settling and undo (the preview of the ground they moved: `shown`).

use crate::shown::Area;
use crate::{give, handed, with, Live};
use pcore::edit::{Act, Brush, Edit, Source};
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::space::tree::Leaf;
use pcore::World;
use serde_json::json;

/// A stroke of the brush under way: where it plants, and the starting kind (planted when it ends, `Live::settle`); where
/// it rains and how much, m at each paint's centre (fallen when it ends, `Live::rain`); where
/// the blankets of its impacts buried and their blasts reached (their plants wrecked when it ends, `Live::wreck`); the make of the loose ground it lays where it raises the ground (`World::draw_make`), the world as it was before it
/// began, whether one of its edits was made (then that world is the one an undo puts back), and the samples its paints
/// may have moved.
pub(crate) struct Stroke {
    planting: Vec<Brush>,
    row: usize,
    raining: Vec<(Brush, f64)>,
    buried: Vec<Brush>,
    surged: Vec<Brush>,
    make: u8,
    before: World,
    changed: bool,
    moved: Area,
}

/// What ending a stroke did (`Live::settle`): what settling did; of its planting, why it placed nothing ("" where it
/// placed some, or there was none), the ground it planted, m², and the share of what that ground holds for roots its
/// roots held last month, by area (`CellRan::roots`; none where no month ran there since the world was opened);
/// of its rain, why none fell (`Live::rain`: "" where some fell, or there was none); whether the stroke can be undone;
/// and the open liquid it filled where it built the ground again, m².
pub(crate) struct Ended {
    pub done: pcore::edit::Settled,
    pub unplanted: String,
    pub unrained: String,
    pub planted: f64,
    pub roots: Option<f64>,
    pub undo: bool,
    pub filled: f64,
}

/// What a stroke's planting did (`Live::plant`): whether one of its edits was made, why it placed nothing, the ground
/// it planted, m², and what that ground's roots held (`Ended`).
struct Planted {
    made: bool,
    why: String,
    area: f64,
    roots: Option<f64>,
}

impl Live {
    /// End the stroke under way: its planting made (`plant`), the world's edits settled (`World::settle`); the world
    /// before it kept for an undo where it changed the world (the copy for the next stroke is made after, `hold`), else
    /// for the next stroke (`ready`: it stands as the world does), so no copy is made here. Returns what it did
    /// (`Ended`).
    pub(crate) fn settle(&mut self) -> Ended {
        self.changing();
        let mut p = Planted { made: false, why: String::new(), area: 0.0, roots: None };
        let (mut changed, mut unrained) = (false, String::new());
        if let Some(mut st) = self.stroke.take() {
            if !st.planting.is_empty() {
                p = self.plant(&st.planting, st.row);
                st.changed |= p.made;
            }
            if !st.raining.is_empty() {
                let fell = self.rain(&st.raining);
                st.changed |= fell;
                unrained = String::from(if fell { "" } else { "NoLand" });
            }
            if !st.surged.is_empty() {
                st.changed |= self.wreck(&st.buried, &st.surged);
            }
            if st.changed {
                self.before = Some((st.before, st.moved));
            } else {
                self.ready = Some(st.before);
            }
            changed = st.changed;
        }
        let done = self.world.settle();
        let filled = match (&self.before, changed && done.ground) {
            (Some((before, _)), true) => filled(before, &self.world),
            _ => 0.0,
        };
        self.follow();
        Ended { done, unplanted: p.why, unrained, planted: p.area, roots: p.roots, undo: changed, filled }
    }

    /// Of each cell under the brushes `planting` (`World::under`), the share of it they covered cleared about its
    /// sample nearest one's centre, and the starting kind of row `row` placed in it as the world's grown stand of it
    /// (`Act::Grown`; where none stands yet, as seedlings). What it did (`Planted`): whether any of these edits was made
    /// (a clearing changes the world even where nothing is planted after it, so the stroke's undo is kept); the ground
    /// of the cells planted under the brushes and what their roots held last month, or, where no cell was planted, the
    /// reason most cells give ("NoLand" or "NoRoom").
    fn plant(&mut self, planting: &[Brush], row: usize) -> Planted {
        let under = self.world.under(planting);
        let edits: Vec<Edit> = under.iter().flat_map(|u| [Act::Clear { share: u.share, about: nearest(planting, u.place) }, worldgen::schedule::grown(row)].map(|act| Edit { place: u.place, act })).collect();
        let done = self.world.edit(&edits);
        let made = done.iter().any(|&d| d);
        self.unframed |= made;
        let w = &self.world;
        let planted: Vec<(f64, f32)> = under.iter().zip(done.chunks(2)).filter(|(_, d)| d.iter().all(|&ok| ok)).map(|(u, _)| {
            (u.share * w.mesh.cells().area()[u.cell], w.counts.ran_month.get(u.cell).map_or(f32::NAN, |r| r.roots))
        }).collect();
        let area: f64 = planted.iter().map(|p| p.0).sum();
        let read: Vec<&(f64, f32)> = planted.iter().filter(|p| p.1.is_finite()).collect();
        let read_area: f64 = read.iter().map(|p| p.0).sum();
        let roots = (read_area > 0.0).then(|| read.iter().map(|p| p.0 * p.1 as f64).sum::<f64>() / read_area);
        if !planted.is_empty() || under.is_empty() {
            return Planted { made, why: String::new(), area, roots };
        }
        let wet = under.iter().filter(|u| pcore::contract::land(w, u.cell) <= 0.0).count();
        Planted { made, why: String::from(if 2 * wet >= under.len() { "NoLand" } else { "NoRoom" }), area, roots }
    }

    /// The rain of a stroke's paints `raining` (each its brush and the depth it adds at its centre, m) fallen at once
    /// (`Act::Rain`, one deluge for the paints of one place, `places`), so the flood is that of all of it, not of each
    /// paint's share. Whether any fell on land.
    fn rain(&mut self, raining: &[(Brush, f64)]) -> bool {
        let edits: Vec<Edit> = places(raining, self.world.map.side).into_iter().map(|(b, depth_m)| Edit { place: b.centre, act: Act::Rain { radius_m: b.radius_m, depth_m } }).collect();
        let made = self.world.edit(&edits).iter().any(|&d| d);
        self.unframed |= made;
        made
    }

    /// Of each land cell under the blankets `buried` (`World::under`), the share of it they covered cleared
    /// (`Act::Clear`: its plants buried under the thrown-out ground, dead to remains); of the share the blasts `surged`
    /// covered past that, felled from the centre of the blast nearest it (`Act::Flatten`: its plants die above the
    /// ground, its tall ones' trunks lie pointing away from that centre, the rest as remains). Whether any was made.
    fn wreck(&mut self, buried: &[Brush], surged: &[Brush]) -> bool {
        let w = &self.world;
        let under = w.under(buried);
        let edits: Vec<Edit> = w.under(surged).iter().filter(|u| pcore::contract::land(w, u.cell) > 0.0).flat_map(|u| {
            let b = under.iter().find(|c| c.cell == u.cell);
            let share = b.map_or(0.0, |c| c.share);
            let mut cell = Vec::new();
            if let Some(c) = b {
                cell.push(Edit { place: c.place, act: Act::Clear { share, about: nearest(buried, c.place) } });
            }
            // (The share past the blankets, of what the clearing left of the cell.)
            if u.share > share {
                cell.push(Edit { place: u.place, act: Act::Flatten { share: (u.share - share) / (1.0 - share), from: nearest(surged, u.place) } });
            }
            cell
        }).collect();
        let made = self.world.edit(&edits).iter().any(|&d| d);
        self.unframed |= made;
        made
    }
}

/// Paints of rain whose centres lie within this share of the brush's radius of the first of a place's are of that place
/// (`places`): a brush held still, or near it, rains one deluge.
const RAIN_PLACE_RADII: f64 = 0.25;

/// The paints of rain `raining` (each its brush and depth, m) on a map of squares `side` m wide gathered by place, in
/// the order each place was first painted: of each, the brush of the first paint there, its centre the mean of its
/// paints' by their depth, and the sum of their depths (`RAIN_PLACE_RADII`).
fn places(raining: &[(Brush, f64)], side: f64) -> Vec<(Brush, f64)> {
    let mut out: Vec<(Brush, [f64; 2], f64)> = Vec::new();
    for &(b, depth) in raining.iter().filter(|p| p.1 > 0.0) {
        let near = |o: &&mut (Brush, [f64; 2], f64)| (o.0.centre[0] - b.centre[0]).hypot(o.0.centre[1] - b.centre[1]) * side <= RAIN_PLACE_RADII * o.0.radius_m;
        match out.iter_mut().find(near) {
            Some(o) => (o.1, o.2) = ([o.1[0] + depth * b.centre[0], o.1[1] + depth * b.centre[1]], o.2 + depth),
            None => out.push((b, [depth * b.centre[0], depth * b.centre[1]], depth)),
        }
    }
    out.into_iter().map(|(b, sum, depth)| (Brush { centre: [sum[0] / depth, sum[1] / depth], radius_m: b.radius_m }, depth)).collect()
}

/// The centre of the brush of `brushes` nearest the place `p` (squares; `p` itself where there is none): the point a
/// patch an edit makes under them grows from (`Footprint::Near`).
fn nearest(brushes: &[Brush], p: [f64; 2]) -> [f64; 2] {
    brushes.iter().map(|b| b.centre).min_by(|a, z| (a[0] - p[0]).hypot(a[1] - p[1]).total_cmp(&(z[0] - p[0]).hypot(z[1] - p[1]))).unwrap_or(p)
}

/// The open liquid of world `before` that the ground raised buried in world `after`, m²: the sum of the land each cell
/// gained (`contract::lands`, as each world's month start found it) over the cells one of whose samples edits raised
/// since `before`. Where the ground was lowered, the liquid that ran into the hollow left land behind that nothing
/// buried, and it is not counted.
fn filled(before: &World, after: &World) -> f64 {
    let s = after.terrain_samples();
    let raised = |l: Leaf| l.split(SAMPLE_DEPTH.max(l.depth)).any(|f| {
        let k = s.index(&f);
        after.relief.shaped_at(k) > before.relief.shaped_at(k)
    });
    let gained = pcore::contract::lands(after).into_iter().zip(pcore::contract::lands(before)).map(|(now, was)| (now - was).max(0.0));
    after.map.leaves().iter().zip(gained).filter(|&(&l, _)| raised(l)).map(|(_, m2)| m2).sum()
}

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

/// Where a wave `height` m high as wide as a brush of `radius` m comes ashore for the brush tool `tool` (`SURGE`: from the
/// sea at the coast nearest the place (x, y) in squares; `RING_SURGE`: from the body of liquid at it, along its shore within `radius`) and how far it runs
/// up the land (`Course::ashore` of its course run to its end on a copy of the world, `Live::forecast`, the surge
/// `surge` lays there from that forecast, `Act::Surge`): the one rule the page's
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
        let Some(ashore) = crate::course::ashore_of(l, Edit { place: [x, y], act: Act::Surge { radius_m: radius, depth_m: height, source: source_of(tool) } }) else { return 0u32.to_le_bytes().to_vec() };
        let w = &l.world;
        let across = w.terrain_samples().across as u32;
        let per = across / w.map.w as u32;
        let mut b = Vec::with_capacity(36 + 12 * ashore.levels.len());
        [1, across, per, ashore.levels.len() as u32].iter().for_each(|v| b.extend(v.to_le_bytes()));
        [ashore.height, ashore.at[0], ashore.at[1], ashore.seaward[0], ashore.seaward[1]].iter().for_each(|&v| b.extend((v as f32).to_le_bytes()));
        for &(k, level, over) in &ashore.levels {
            b.extend((k as u32).to_le_bytes().into_iter().chain((level as f32).to_le_bytes()).chain((over as f32).to_le_bytes()));
        }
        b
    });
    give(bytes)
}

/// The way from the place `at` (squares) to the centre of the nearest terrain sample in the open low ground (a pond of
/// no pass), squares east and south; none where the map has none.
fn nearest_low(w: &World, at: [f64; 2]) -> Option<[f64; 2]> {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let open = |k: usize| s.pond[k] != pcore::space::network::NONE && s.ponds[s.pond[k] as usize].pass == pcore::space::network::NONE;
    let way = |k: usize| [((k % s.across) as f64 + 0.5) / per - at[0], ((k / s.across) as f64 + 0.5) / per - at[1]];
    (0..s.h.len()).filter(|&k| open(k)).map(way).min_by(|a, b| a[0].hypot(a[1]).total_cmp(&b[0].hypot(b[1])))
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

/// The brush's tools (`brush`): raise or lower the ground, make a lake, plant (a clearing about the place nearest the
/// brush's centre in each cell, planted with a grown stand of a starting kind), burn (heat added to the remains under
/// it), surge (a sheet of liquid laid over the land under it, its plants drowned and its ground scoured) and strike (an
/// impact crater, the ground about it heated), and rain (a deluge fallen under it when the stroke ends, `Act::Rain`).
const SHAPE: u32 = 0;
const LAKE: u32 = 1;
const PLANT: u32 = 2;
const BURN: u32 = 3;
pub(crate) const SURGE: u32 = 4;
const IMPACT: u32 = 5;
pub(crate) const RAIN: u32 = 6;
/// A surge that comes ashore along the shore of the body of liquid at its place, within the brush's radius
/// (`Source::Ring`: the waves of a meteor in a lake or the sea); `SURGE` comes from the sea at the coast nearest its place (`Source::Open`: the Tsunami's).
pub(crate) const RING_SURGE: u32 = 7;

/// The heat an impact adds at its centre, J/m² (less toward the edge, `Act::Heat`): far more than lights the wettest
/// remains (the core adds no more than lights them: core/src/edit/heat.rs).
const IMPACT_HEAT_J_M2: f64 = 1e9;
/// A place under standing liquid at least this deep, m, is struck in the liquid (`afloat`): a splash, no fire.
const AFLOAT_M: f64 = 2.0;

/// The brush of radius `radius` m with the tool `tool` at the places the page handed in (`input`: of each its x and y in
/// squares and its amount, three f64 little-endian), between two months: by its amount (`shape`, `lake`, `burn`,
/// `surge`, `rain`: m of liquid at its centre), or
/// of the starting kind of row `row` (`keep_planting`; of `impact`, 1 to settle at once). A paint of the ground makes all its places in one call
/// (`shape`); another tool makes them in turn and answers for the last. The first call of a stroke begins it
/// (`Stroke`), with the world as it was (`ready`, else a copy) for its undo. Returns, as JSON, what the tool says
/// (`cells`, whether it changed the world), and what the page is to be sent: the preview of the ground moved
/// (`preview`: "paint", the part the paint may have moved; "whole"; or none, "") and a frame of the world (`frame`); or,
/// for a tool the shell has not or a paint of no places, why it is refused (`refused`), and nothing is done.
#[no_mangle]
pub extern "C" fn brush(tool: u32, radius: f64, row: u32) -> *const u8 {
    let f64_at = |c: &[u8], i: usize| f64::from_le_bytes(c[8 * i..8 * (i + 1)].try_into().expect("eight bytes"));
    let stamps: Vec<([f64; 2], f64)> = handed().chunks_exact(24).map(|c| ([f64_at(c, 0), f64_at(c, 1)], f64_at(c, 2))).collect();
    if !matches!(tool, SHAPE | LAKE | BURN | PLANT | SURGE | RING_SURGE | IMPACT | RAIN) || stamps.is_empty() {
        return give(json!({"refused": format!("The core has no brush tool {tool}, or the paint has no place.")}).to_string().into_bytes());
    }
    let out = with(|l| {
        stroke(l);
        l.painted = Area::NONE;
        if tool == SHAPE {
            return shape(l, &stamps, radius);
        }
        if tool == IMPACT {
            return impact(l, &stamps, radius, row == 1);
        }
        let mut out = serde_json::Value::Null;
        for &(centre, amount) in &stamps {
            let b = Brush { centre, radius_m: radius };
            out = match tool {
                LAKE => lake(l, b, amount),
                BURN => burn(l, b, amount),
                SURGE | RING_SURGE => surge(l, b, amount, source_of(tool)),
                RAIN => keep_raining(l, b, amount),
                // (`PLANT`: a tool the shell has not is refused above.)
                _ => keep_planting(l, b, row),
            };
        }
        out
    });
    give(out.to_string().into_bytes())
}

/// A stroke of the brush begun where none is under way (`Stroke`), with the world as it was (`ready`, else a copy) for
/// its undo.
pub(crate) fn stroke(l: &mut Live) {
    if l.stroke.is_none() {
        let before = l.ready.take().unwrap_or_else(|| l.world.clone());
        l.strokes += 1;
        l.stroke = Some(Stroke { planting: Vec::new(), row: 0, raining: Vec::new(), buried: Vec::new(), surged: Vec::new(), make: l.world.draw_make(l.strokes), before, changed: false, moved: Area::NONE });
    }
}

/// The edits `edits` in the stroke under way, in one call (`World::edit`): whether one of them was made.
fn make(l: &mut Live, edits: &[Edit]) -> bool {
    l.changing();
    let done = l.world.edit(edits).iter().any(|&d| d);
    made(l, done);
    done
}

/// Whether an edit of the stroke under way was made (`done`): the stroke changed the world, and the page is sent a frame.
pub(crate) fn made(l: &mut Live, done: bool) {
    l.stroke.as_mut().expect("a stroke under way").changed |= done;
    l.unframed |= done;
}

/// The box `area` of samples edits of the stroke under way may have moved the ground of kept, in the stroke and in the
/// newest version (`Built::moved`), for `preview`.
pub(crate) fn moved_ground(l: &mut Live, area: Area) {
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.moved = st.moved.or(area);
    let last = l.since.last_mut().expect("a version");
    last.moved = last.moved.or(area);
}

/// The box of the samples the brushes about the places `centres` of radius `radius` m may move the ground of
/// (`Area::of`).
fn reach(l: &Live, centres: &[[f64; 2]], radius: f64) -> Area {
    let s = l.world.terrain_samples();
    let per = (s.across / l.world.map.w) as f64;
    centres.iter().fold(Area::NONE, |a, &centre| a.or(Area::of(Brush { centre, radius_m: radius }, (s.across, s.down, per), l.world.map.side)))
}

/// The ground under a brush of radius `radius` m at each place of `stamps` raised by its height at its centre, m, less
/// toward its edge (lowered where under none; `Act::Ground`), all in one call; each lays its loose top of the stroke's
/// make on what the stroke raised so far at the sample under its centre. The page draws it from the preview of the part
/// it moved (`Live::painted`: the samples the call moved and one about them, whose slope moved) until the stroke
/// settles. It names no cells (the page reads whether it changed the world).
fn shape(l: &mut Live, stamps: &[([f64; 2], f64)], radius: f64) -> serde_json::Value {
    let st = l.stroke.as_ref().expect("a stroke under way");
    let s = l.world.terrain_samples();
    let (across, down, per) = (s.across, s.down, (s.across / l.world.map.w) as f64);
    let at = |v: f64, n: usize| ((v * per).floor().max(0.0) as usize).min(n - 1);
    let raised = |[x, y]: [f64; 2]| {
        let k = at(y, down) * across + at(x, across);
        l.world.relief.shaped_at(k) - st.before.relief.shaped_at(k)
    };
    let edits: Vec<Edit> = stamps.iter().map(|&(place, height_m)| Edit { place, act: Act::Ground { radius_m: radius, height_m, stroke_m: raised(place).max(0.0), make: st.make } }).collect();
    drop(s);
    let done = make_ground(l, &edits, &stamps.iter().map(|p| p.0).collect::<Vec<_>>(), radius);
    json!({"cells": [], "changed": done, "preview": "paint", "frame": false})
}

/// The edits `edits` of the ground about the places `centres` within `radius` m (and `REACH_SAMPLES` past it, `reach`)
/// made in the stroke under way (`make`); the page draws them from the preview of the part they moved
/// (`Live::painted`: the samples they moved and one about them, whose slope moved) until the stroke settles. Whether
/// one was made.
fn make_ground(l: &mut Live, edits: &[Edit], centres: &[[f64; 2]], radius: f64) -> bool {
    let (across, down) = { let s = l.world.terrain_samples(); (s.across, s.down) };
    let may = reach(l, centres, radius);
    let was: Vec<f64> = may.samples(across).map(|k| l.world.relief.shaped_at(k)).collect();
    let done = make(l, edits);
    let moved = may.samples(across).zip(was).filter(|&(k, m)| l.world.relief.shaped_at(k) != m).fold(Area::NONE, |a, (k, _)| a.or(Area::sample(k, across)));
    l.painted = moved.grown(1, (across, down));
    moved_ground(l, may);
    done
}

/// An impact at each place of `stamps` (x and y in squares, the crater's depth at its centre, m), its crater of radius
/// `radius` m (`Act::Impact`); where it strikes land, the ground about it out to `Config::edit_blast_radii` of that heated by
/// `IMPACT_HEAT_J_M2` at its centre (`Act::Heat`), and the plants on the ground it threw out wrecked when the stroke
/// ends (`Live::wreck`); where it strikes standing liquid (`afloat`) none, its crater cut in
/// the floor (the page then sends the waves it raises, `SURGE`). Where `now` (the page's `row` 1), what the edits of
/// the stroke so far start that takes no time runs at once (`World::settle`: the samples built again, the liquid
/// settled, what was heated burnt), the stroke going on: the page draws the world's own ground and fire as the shower
/// falls. Returns, as JSON, whether each place was afloat (`afloat`), and of a settling the cells the flames reached and
/// when, s after their strike (`burnt`), the takers the edits since the last settling killed (`slain`, as `settle`'s), and the squares whose centre lies in one of them (`squares`), with the whole
/// preview and a frame (as `lake`); else the preview of the part the craters moved, as `shape`'s. It names no cells.
fn impact(l: &mut Live, stamps: &[([f64; 2], f64)], radius: f64, now: bool) -> serde_json::Value {
    let wet: Vec<bool> = stamps.iter().map(|&(place, _)| afloat(&l.world, place)).collect();
    // (An impact heats the ground as far as its blast lays the plants flat, `Config::edit_blast_radii`: its fireball and
    // thermal pulse scorch and light what the blast throws down, so the scorched ground has no living ring.)
    let blast = l.world.cfg.edit_blast_radii * radius;
    let heat = Act::Heat { radius_m: blast, joules_m2: IMPACT_HEAT_J_M2 };
    let edits: Vec<Edit> = stamps.iter().zip(&wet).flat_map(|(&(place, depth_m), &w)| {
        let crater = Edit { place, act: Act::Impact { radius_m: radius, depth_m } };
        if w { vec![crater] } else { vec![crater, Edit { place, act: heat }] }
    }).collect();
    let done = make_ground(l, &edits, &stamps.iter().map(|p| p.0).collect::<Vec<_>>(), blast);
    // (What stood under its blast is wrecked when the stroke ends: `Live::wreck`.)
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.buried.extend(stamps.iter().map(|&(centre, _)| Brush { centre, radius_m: pcore::edit::BLANKET_RADII * radius }));
    st.surged.extend(stamps.iter().map(|&(centre, _)| Brush { centre, radius_m: blast }));
    if !now {
        return json!({"cells": [], "changed": done, "preview": "paint", "frame": false, "afloat": wet});
    }
    let e = l.world.settle();
    l.follow();
    let reached: std::collections::BTreeSet<usize> = e.burnt.iter().map(|b| b.0 as usize).collect();
    json!({"cells": [], "changed": done, "preview": "whole", "frame": true, "afloat": wet, "burnt": e.burnt, "slain": e.slain, "squares": l.cells.squares_in(|i| reached.contains(&i))})
}

/// Whether the place `at` (squares) lies under standing liquid deeper than `AFLOAT_M` (the terrain's sample under it,
/// in a pond whose liquid stands over it: a lake, or the open low ground).
fn afloat(w: &World, at: [f64; 2]) -> bool {
    let s = w.terrain_samples();
    let per = (s.across / w.map.w) as f64;
    let cell = |v: f64, n: usize| ((v * per).floor().max(0.0) as usize).min(n - 1);
    let k = cell(at[1], s.down) * s.across + cell(at[0], s.across);
    let pond = s.pond[k];
    pond != pcore::space::network::NONE && w.pond_levels()[pond as usize] - s.h[k] > AFLOAT_M
}

/// A lake under the brush `b` at once, its floor `depth` m under its rim, full to its pass (`Act::Basin`: the samples
/// are built again and the liquid settles; the page asks for the new relief): a frame, and the whole preview until the
/// page's ground shows it. It names no cells, as `shape`.
fn lake(l: &mut Live, b: Brush, depth: f64) -> serde_json::Value {
    let done = make(l, &[Edit { place: b.centre, act: Act::Basin { radius_m: b.radius_m, depth_m: depth } }]);
    l.follow();
    let area = reach(l, &[b.centre], b.radius_m);
    moved_ground(l, area);
    json!({"cells": [], "changed": done, "preview": "whole", "frame": done})
}

/// The open liquid a surge of the brush tool `tool` (`SURGE`, `RING_SURGE`) comes ashore from.
fn source_of(tool: u32) -> Source {
    if tool == RING_SURGE { Source::Ring } else { Source::Open }
}

/// A surge of liquid `depth` m high at the brush `b` that comes ashore from `source` and runs up the land (`Act::Surge`: it drowns
/// the plants, scours and lays ground, and swells the rivers): a frame shows the water, and the whole preview the ground
/// it moved, which lies where the surge ran (the box of the samples its course spanned, and `REACH_SAMPLES` past it).
/// The course laid is the forecast `run_up` made of the same wave on the world as it stands (`Live::lay_surge`), so the
/// wave runs once. It names no cells, as `shape`.
fn surge(l: &mut Live, b: Brush, depth: f64, source: Source) -> serde_json::Value {
    let (across, down) = { let s = l.world.terrain_samples(); (s.across, s.down) };
    let (done, ran) = l.lay_surge(Edit { place: b.centre, act: Act::Surge { radius_m: b.radius_m, depth_m: depth, source } });
    made(l, done);
    l.follow();
    moved_ground(l, ran.grown(pcore::edit::REACH_SAMPLES.ceil() as usize, (across, down)));
    json!({"cells": [], "changed": done, "preview": "whole", "frame": done})
}

/// `joules_m2` J a m² of heat added under the brush `b` to the remains lying there (`Act::Heat`), which dries and lights
/// them when the stroke settles (the page calls it again and again while the brush is held, each time with what the
/// time held since adds): each cell under it, the share it covers, how much of the heat that lights its remains it
/// holds (`progress`, 0 to 1: they light at 1; `flame::needed`) and why none would light (`why`, the flames' `Unlit`;
/// "" where some would).
fn burn(l: &mut Live, b: Brush, joules_m2: f64) -> serde_json::Value {
    let done = make(l, &[Edit { place: b.centre, act: Act::Heat { radius_m: b.radius_m, joules_m2 } }]);
    let w = &l.world;
    let cells: Vec<_> = w.under(&[b]).iter().map(|u| {
        let [e, over] = w.heated.iter().find(|h| h.0 == u.cell as u32).map_or([0.0, u.share], |h| h.1);
        let (progress, why) = match pcore::flame::needed(w, u.cell, over) {
            Ok(need) => ((e / need.max(f64::MIN_POSITIVE)).min(1.0), String::new()),
            Err(why) => (0.0, format!("{why:?}")),
        };
        json!({"cell": u.cell, "share": u.share, "progress": progress, "why": why})
    }).collect();
    json!({"cells": cells, "changed": done, "preview": "", "frame": false})
}

/// The brush `b` kept for the planting of the stroke, of the starting kind of row `row`, made when it ends
/// (`Live::plant`): each cell under it, the share it covers, whether it holds land (`done`) and "NoLand" where not.
fn keep_planting(l: &mut Live, b: Brush, row: u32) -> serde_json::Value {
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.planting.push(b);
    st.row = (row as usize).min(worldgen::life::KINDS.len() - 1);
    let w = &l.world;
    let cells: Vec<_> = w.under(&[b]).iter().map(|u| {
        let land = pcore::contract::land(w, u.cell) > 0.0;
        json!({"cell": u.cell, "share": u.share, "done": [land], "why": if land { "" } else { "NoLand" }})
    }).collect();
    json!({"cells": cells, "changed": false, "preview": "", "frame": false})
}

/// The rain of `depth` m at the centre of the brush `b` kept for the stroke, fallen when it ends (`Live::rain`): the page
/// paints it at each frame while the brush is held (a rate, m a second at the centre), and the flood is that of the
/// whole stroke's rain. Each cell under it, the share it covers, whether it holds land (`done`) and "NoLand" where not;
/// and the rain the stroke has kept so far at this place (`rained`, m at the centre: `places`).
fn keep_raining(l: &mut Live, b: Brush, depth: f64) -> serde_json::Value {
    let st = l.stroke.as_mut().expect("a stroke under way");
    st.raining.push((b, depth));
    let w = &l.world;
    let side = w.map.side;
    let rained = places(&st.raining, side).iter().filter(|p| (p.0.centre[0] - b.centre[0]).hypot(p.0.centre[1] - b.centre[1]) * side <= RAIN_PLACE_RADII * p.0.radius_m).map(|p| p.1).fold(0.0, f64::max);
    let cells: Vec<_> = w.under(&[b]).iter().map(|u| {
        let land = pcore::contract::land(w, u.cell) > 0.0;
        json!({"cell": u.cell, "share": u.share, "done": [land], "why": if land { "" } else { "NoLand" }})
    }).collect();
    json!({"cells": cells, "changed": false, "preview": "", "frame": false, "rained": rained})
}

/// The relief the world's samples will be built from when its stroke settles (`tape::Ground::settled_relief_bytes`),
/// the ground its edits shaped worn first, as settling does (`World::wear_edits`), for the page's ground to be made
/// again while the world settles; nothing (`out_len` 0) where none can be told before.
#[no_mangle]
pub extern "C" fn settled_relief() -> *const u8 {
    let bytes = with(|l| {
        l.world.wear_edits();
        tape::Ground::settled_relief_bytes(&l.world).unwrap_or_default()
    });
    give(bytes)
}

/// End the brush's stroke and run at once, with no time on the world's clock, what its edits start that takes no time
/// (`World::settle`): the samples built again over the ground it shaped and the liquid settled over them (`ground`
/// true: the page asks for the new version's relief), and the strikes burnt. Returns, as JSON, whether the ground was
/// built again, each cell the flames reached and when, s after its strike (`burnt`: [cell, s] pairs), each cell a flood stands over and its depth, m (`flooded`: [cell, m] pairs), the takers the edits
/// and their flames killed since the last settling (`slain`: of each cell and group of takers one record, `{cell, group, root, members, cause, ashore}`:
/// the group's number among a cell's `GROUPS` (its slot's adults from 0, its young from 8: slot = group mod 8), the starting kind
/// of its slot, the members that died, a real count, the cause as a word ("broken": an impact or its blast, "flame", "drowned"), and
/// the place in squares from the map's north-west corner [x, y] where the flood laid the bodies of the drowned, null for the
/// others, whose bodies lie in their cell), the squares whose
/// centre lies in one of those cells (`squares`), of its planting why it placed nothing (`unplanted`: "" where it placed
/// some), of its rain why none fell (`unrained`: "NoLand" where all fell on open liquid; "" where some fell on land, or
/// it had none), the ground it planted, m² (`planted`), and what its roots held last month (`roots`, a share, or null), whether
/// the stroke can be undone (`undo`: one of its edits was made), the open liquid it filled, m² (`filled`; all as
/// `Ended`), what its floods did to the takers (`takers`: `course::takers_caught`), and whether the page is to be sent a frame (`frame`: the world changed since the last, `Live::unframed`,
/// or as it settled).
#[no_mangle]
pub extern "C" fn settle() -> *const u8 {
    let out = with(|l| {
        let e = l.settle();
        let reached: std::collections::BTreeSet<usize> = e.done.burnt.iter().map(|b| b.0 as usize).collect();
        let frame = l.unframed || e.done.ground || !e.done.burnt.is_empty() || !e.done.flooded.is_empty();
        let mut out = json!(e.done);
        (out["squares"], out["unplanted"], out["unrained"], out["planted"], out["roots"]) = (json!(l.cells.squares_in(|i| reached.contains(&i))), json!(e.unplanted), json!(e.unrained), json!(e.planted), json!(e.roots));
        (out["undo"], out["filled"], out["frame"]) = (json!(e.undo), json!(e.filled), json!(frame));
        out["takers"] = crate::course::takers_caught(l);
        out
    });
    give(out.to_string().into_bytes())
}

/// Put the world back as it was before the last stroke of the brush that changed it began, once (one level). Its
/// samples take a new version (`Relief::version`, above every one before, so no version names two grounds), and the
/// page asks for its relief as after a build. Returns, as JSON, whether there was a stroke to undo.
#[no_mangle]
pub extern "C" fn undo() -> *const u8 {
    let out = with(|l| {
        let Some((mut before, moved)) = l.before.take() else { return json!({"done": false}) };
        l.changing();
        // (Its samples kept as those of its new version: none are built again.)
        let version = l.world.relief.version + 1;
        before.terrain.rename_built(before.relief.version, version);
        before.relief.version = version;
        l.world = before;
        (l.stroke, l.ready) = (None, None);
        l.follow();
        // (It moves back what the stroke moved.)
        let last = l.since.last_mut().expect("a version");
        last.moved = last.moved.or(moved);
        json!({"done": true})
    });
    give(out.to_string().into_bytes())
}

/// The world waits for edits (the page paused it, undid a stroke, or a stroke settled): a copy of it is kept for the
/// next stroke (`Live::ready`), so that stroke's first call need not copy it; none while a stroke is under way. So up to
/// three worlds stand between strokes: the world, the copy, and the world before the last stroke for its undo.
#[no_mangle]
pub extern "C" fn hold() {
    with(|l| {
        if l.ready.is_none() && l.stroke.is_none() {
            l.ready = Some(l.world.clone());
        }
    })
}
