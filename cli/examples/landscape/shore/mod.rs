//! Connected sample-scale shore measurements; selection thresholds are survey proxies.
mod segments;

use super::components::neighbours;
use pcore::{
    space::{network::NONE, samples::Samples, terrain::SAMPLE_DEPTH},
    World,
};
use serde_json::{json, Value};
use std::collections::VecDeque;

/// Highest eligible ground above the open-water level, m.
const BEACH_HEIGHT_M: f64 = 10.0;
/// Greatest central-difference slope of a possible beach, rise/run.
const BEACH_SLOPE: f64 = 0.08;
/// The fetch proxy's maximum distance, sample steps.
const FETCH_STEPS: usize = 160;
/// A coastline site's local beach access search, sample steps.
const ACCESS_STEPS: usize = 16;

pub struct Edge {
    pub land: usize,
    pub water: usize,
    pub vertices: [usize; 2],
    pub length: f64,
}

fn slopes(s: &Samples, heights: &[f64]) -> Vec<f64> {
    let (w, h) = (s.across, s.down);
    (0..heights.len())
        .map(|k| {
            let (x, y, dx) = (k % w, k / w, s.area(k).sqrt());
            let west = k - usize::from(x > 0);
            let east = k + usize::from(x + 1 < w);
            let north = k - if y > 0 { w } else { 0 };
            let south = k + if y + 1 < h { w } else { 0 };
            let xspan = (east % w - west % w).max(1) as f64 * dx;
            let yspan = (south / w - north / w).max(1) as f64 * dx;
            ((heights[east] - heights[west]) / xspan).hypot((heights[south] - heights[north]) / yspan)
        })
        .collect()
}

fn open_water(w: &World, s: &Samples, heights: &[f64]) -> (Vec<bool>, Vec<f64>) {
    let mut level = vec![f64::NAN; s.ponds.len()];
    for p in w.pools().iter().filter(|p| p.low && p.area > 0.0) {
        level[p.pond] = p.level;
    }
    let water = (0..heights.len()).map(|k| level.get(s.pond[k] as usize).is_some_and(|&z| z.is_finite() && heights[k] < z)).collect();
    (water, level)
}

fn edges(s: &Samples, water: &[bool], dry: &[bool]) -> Vec<Edge> {
    let (w, h) = (s.across, s.down);
    let mut out = Vec::new();
    for (k, &is_dry) in dry.iter().enumerate() {
        if !is_dry {
            continue;
        }
        let (x, y) = (k % w, k / w);
        let v = y * (w + 1) + x;
        let candidates = [
            (x > 0, k.wrapping_sub(1), v, v + w + 1),
            (x + 1 < w, k + 1, v + 1, v + w + 2),
            (y > 0, k.wrapping_sub(w), v, v + 1),
            (y + 1 < h, k + w, v + w + 1, v + w + 2),
        ];
        for (inside, j, a, b) in candidates {
            if inside && water[j] {
                out.push(Edge { land: k, water: j, vertices: [a, b], length: (s.area(k).sqrt() + s.area(j).sqrt()) / 2.0 });
            }
        }
    }
    out
}

fn beach_distance(s: &Samples, mask: &[bool], edges: &[Edge]) -> Vec<usize> {
    let mut dist = vec![usize::MAX; mask.len()];
    let mut queue = VecDeque::new();
    for e in edges {
        if mask[e.land] && dist[e.land] == usize::MAX {
            dist[e.land] = 0;
            queue.push_back(e.land);
        }
    }
    while let Some(k) = queue.pop_front() {
        for j in neighbours(k, s.across, s.down) {
            if mask[j] && dist[j] == usize::MAX {
                dist[j] = dist[k] + 1;
                queue.push_back(j);
            }
        }
    }
    dist
}

// Search only beach samples actually connected to this shore site, at most 2 km of grid steps.
fn local_access(s: &Samples, mask: &[bool], depth: &[usize], start: usize) -> (f64, Option<usize>) {
    if !mask[start] {
        return (0.0, None);
    }
    let mut seen = std::collections::HashSet::from([start]);
    let mut queue = VecDeque::from([(start, 0usize)]);
    let (mut best, mut best_k) = (0.0_f64, start);
    while let Some((k, steps)) = queue.pop_front() {
        let d = depth[k] as f64 * s.area(k).sqrt();
        if d > best {
            best = d;
            best_k = k;
        }
        if steps == ACCESS_STEPS {
            continue;
        }
        for j in neighbours(k, s.across, s.down) {
            if mask[j] && seen.insert(j) {
                queue.push_back((j, steps + 1));
            }
        }
    }
    (best, Some(best_k))
}

fn fetch(s: &Samples, water: &[bool], k: usize) -> [f64; 8] {
    let (w, h) = (s.across as isize, s.down as isize);
    let (x, y) = ((k % s.across) as isize, (k / s.across) as isize);
    let directions = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
    directions.map(|(dx, dy)| {
        let mut steps = 0;
        for n in 1..=FETCH_STEPS {
            let (a, b) = (x + dx * n as isize, y + dy * n as isize);
            if a < 0 || b < 0 || a >= w || b >= h || !water[b as usize * s.across + a as usize] {
                break;
            }
            steps = n;
        }
        steps as f64 * s.area(k).sqrt() * if dx != 0 && dy != 0 { 2f64.sqrt() } else { 1.0 }
    })
}

// Follow the actual edge normal inland, stopping at any standing water.
fn inland_profile(w: &World, s: &Samples, dry: &[bool], heights: &[f64], cells: &[usize], sites: &Value, edge: &Edge) -> Vec<Value> {
    let (x, y) = ((edge.land % s.across) as isize, (edge.land / s.across) as isize);
    let (wx, wy) = ((edge.water % s.across) as isize, (edge.water / s.across) as isize);
    let (dx, dy) = (x - wx, y - wy);
    let mut out = Vec::new();
    for step in 1..=ACCESS_STEPS {
        let (xx, yy) = (x + dx * step as isize, y + dy * step as isize);
        if xx < 0 || yy < 0 || xx >= s.across as isize || yy >= s.down as isize {
            break;
        }
        let k = yy as usize * s.across + xx as usize;
        if !dry[k] {
            break;
        }
        if ![4, 8, 16].contains(&step) {
            continue;
        }
        let cell = cells[k];
        out.push(json!({"at_sq": [(xx as f64+0.5)*w.map.w as f64/s.across as f64,(yy as f64+0.5)*w.map.h as f64/s.down as f64],
            "distance_m": step as f64 * s.area(k).sqrt(), "height_m": heights[k], "cell": cell,
            "ground_k":w.t_ground_last(cell),"cell_rain_mm_year":sites[cell]["rain_mm_year"],
            "cell_pore_wetness":sites[cell]["pore_wetness"],"cell_light_intercepted":sites[cell]["light_intercepted"]}));
    }
    out
}

pub fn survey(w: &World) -> Value {
    let s = w.terrain_samples();
    let heights: Vec<f64> = (0..s.h.len()).map(|k| s.height_now(&w.relief, k)).collect();
    let slope = slopes(&s, &heights);
    let (water, levels) = open_water(w, &s, &heights);
    let all_levels = w.pond_levels();
    let dry: Vec<bool> = (0..heights.len())
        .map(|k| !water[k] && all_levels.get(s.pond[k] as usize).is_none_or(|&z| !z.is_finite() || heights[k] >= z))
        .collect();
    let coast = edges(&s, &water, &dry);
    let sea = w.pools().iter().filter(|p| p.low && p.area > 0.0).map(|p| p.level).next().unwrap_or(0.0);
    let beach: Vec<bool> =
        (0..heights.len()).map(|k| dry[k] && heights[k] >= sea && heights[k] - sea <= BEACH_HEIGHT_M && slope[k] <= BEACH_SLOPE).collect();
    let depth = beach_distance(&s, &beach, &coast);
    let mut cells = vec![usize::MAX; heights.len()];
    for (i, leaf) in w.map.leaves().iter().enumerate() {
        for f in leaf.split(SAMPLE_DEPTH) {
            cells[s.index(&f)] = i;
        }
    }
    let ecology = super::ecology::survey(w);
    let sites = &ecology["sites"];
    let records: Vec<Value> = coast.iter().map(|e| {
        let k=e.land; let i=cells[k]; let texture=pcore::soil::texture_at(&s,&w.terrain.makes,w.cfg.gravity,k);
        let f=fetch(&s,&water,e.water); let max_fetch=f.iter().copied().fold(0.0,f64::max);
        let mean_fetch=f.iter().sum::<f64>() / f.len() as f64;
        let wind=pcore::flame::wind_at(w,i);
        let dirs=[(1.0,0.0),(1.0,1.0),(0.0,1.0),(-1.0,1.0),(-1.0,0.0),(-1.0,-1.0),(0.0,-1.0),(1.0,-1.0)];
        let wind_fetch=if wind[0].hypot(wind[1]) > 0.01 {
            let index=(0..8).max_by(|&a,&b| {
                let dot=|j:usize| { let (x,y)=dirs[j]; (-wind[0]*x-wind[1]*y)/f64::hypot(x,y) };
                dot(a).total_cmp(&dot(b))
            }).unwrap(); Some(f[index])
        } else { None };
        let (x,y)=(k%s.across,k/s.across);
        let (wx,wy)=(e.water%s.across,e.water/s.across);
        let water_at=[(wx as f64+0.5)*w.map.w as f64/s.across as f64,(wy as f64+0.5)*w.map.h as f64/s.down as f64];
        let shore_at=[((x+wx) as f64+1.0)*0.5*w.map.w as f64/s.across as f64,((y+wy) as f64+1.0)*0.5*w.map.h as f64/s.down as f64];
        let (best_depth, access_k)=local_access(&s,&beach,&depth,k);
        let access_at=access_k.map(|j|[(j%s.across) as f64*w.map.w as f64/s.across as f64+0.5*w.map.w as f64/s.across as f64,
            (j/s.across) as f64*w.map.h as f64/s.down as f64+0.5*w.map.h as f64/s.down as f64]);
        let mut near_sea=0usize; let mut near_total=0usize;
        for yy in y.saturating_sub(ACCESS_STEPS)..=(y+ACCESS_STEPS).min(s.down-1) {
            for xx in x.saturating_sub(ACCESS_STEPS)..=(x+ACCESS_STEPS).min(s.across-1) {
                if (xx as isize-x as isize).pow(2)+(yy as isize-y as isize).pow(2) <= (ACCESS_STEPS as isize).pow(2) {
                    near_total+=1; near_sea+=usize::from(water[yy*s.across+xx]);
                }
            }
        }
        let sea_level=levels.get(s.pond[e.water] as usize).copied().filter(|x|x.is_finite()).unwrap_or(sea);
        json!({"sample":k,"at_sq":[(x as f64+0.5)*w.map.w as f64/s.across as f64,(y as f64+0.5)*w.map.h as f64/s.down as f64],
            "cell":i,"shore_midpoint_sq":shore_at,"water_at_sq":water_at,"inland_profile":inland_profile(w,&s,&dry,&heights,&cells,sites,e),"edge_length_m":e.length,"elevation_m":heights[k],"above_water_m":heights[k]-sea_level,"sea_sample_depth_m":(sea_level-heights[e.water]).max(0.0),"slope":slope[k],
            "beach_proxy":beach[k],"reachable_beach_depth_proxy_m":best_depth,"reachable_beach_at_sq":access_at,"loose_m":s.loose[k],"settled_m":s.settled[k],
            "coarse_share":texture.coarse,"fine_share":texture.fine,"bed_make":s.make[k],"exposed_bed_proxy":s.loose[k]<0.2,
            "low_wind_east_south_m_s":wind,"upwind_fetch_proxy_m":wind_fetch,"sea_share_within_2km_proxy":near_sea as f64/near_total.max(1) as f64,"sea_fetch_rays_m":f,"sea_fetch_max_m":max_fetch,"sea_fetch_mean_m":mean_fetch,
            "drainage_area_m2":s.up[k],"discharge_mol_s_year_mean":w.discharge.get(k),"channel_to_open_water":s.to[k]!=NONE && water.get(s.to[k] as usize).copied().unwrap_or(false),
            "ground_k":w.t_ground_last(i),"cell_rain_mm_year":sites[i]["rain_mm_year"],"cell_pore_wetness":sites[i]["pore_wetness"],"cell_light_intercepted":sites[i]["light_intercepted"]})
    }).collect();
    let segments = segments::survey(&coast, &records, &beach);
    json!({"source":{"seed":w.seed,"age_years":w.year(),"shape":format!("{:?}",w.terrain.shape).to_lowercase(),"size":[w.map.w,w.map.h],"south":w.cfg.lat_south,"north":w.cfg.lat_north},
        "sample_m":s.area(0).sqrt(),"open_water_level_m":sea,"edges":records,"segments":segments})
}
