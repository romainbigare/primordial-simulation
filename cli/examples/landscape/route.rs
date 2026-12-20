//! Trace actual sample drainage from a pool's spill and join it to cell state.
use pcore::space::network::NONE;
use pcore::space::terrain::SAMPLE_DEPTH;
use pcore::World;
use serde_json::{json, Value};

// At the closest stop a half metre is ten pixels in the twenty metre field of view.
const CAMERA_TOLERANCE_M: f64 = 0.5;

pub fn trace(w: &World, pond_id: usize) -> Result<Value, String> {
    let samples = w.terrain_samples();
    let pool = w.pools().iter().find(|p| p.pond == pond_id && !p.low).cloned().ok_or("pond has no inland pool")?;
    let pond = samples.ponds.get(pond_id).ok_or("invalid pond")?;
    if pond.pass == NONE {
        return Err("pond has no outlet".into());
    }
    let mut cells = vec![usize::MAX; samples.h.len()];
    for (i, leaf) in w.map.leaves().iter().enumerate() {
        for sample in leaf.split(SAMPLE_DEPTH) {
            cells[samples.index(&sample)] = i;
        }
    }
    let mut boundary_distance = vec![usize::MAX; samples.h.len()];
    let mut queue = std::collections::VecDeque::new();
    let mut wet = Vec::new();
    for (k, distance) in boundary_distance.iter_mut().enumerate() {
        if samples.pond[k] as usize == pond_id && samples.h[k] < pool.level {
            *distance = 0;
            queue.push_back(k);
            wet.push(k);
        }
    }
    while let Some(k) = queue.pop_front() {
        if boundary_distance[k] >= 16 {
            continue;
        }
        for j in super::components::neighbours(k, samples.across, samples.down) {
            if boundary_distance[j] == usize::MAX {
                boundary_distance[j] = boundary_distance[k] + 1;
                queue.push_back(j);
            }
        }
    }
    let ridge = (0..samples.h.len()).filter(|&k| boundary_distance[k] <= 16).max_by(|&a, &b| samples.h[a].total_cmp(&samples.h[b]));
    let sample_coords = |k: usize| {
        [
            (k % samples.across) as f64 / (samples.across as f64 / w.map.w as f64) + 0.5 / (samples.across as f64 / w.map.w as f64),
            (k / samples.across) as f64 / (samples.down as f64 / w.map.h as f64) + 0.5 / (samples.down as f64 / w.map.h as f64),
        ]
    };
    let centre = if wet.is_empty() {
        None
    } else {
        let sum = wet.iter().map(|&k| sample_coords(k)).fold([0.0, 0.0], |a, b| [a[0] + b[0], a[1] + b[1]]);
        Some([sum[0] / wet.len() as f64, sum[1] / wet.len() as f64])
    };
    let ground = view::Ground::of(w);
    let course = match ground.channel_course(sample_coords(pond.pass as usize)) {
        Ok(points) => json!({"points": points.len(), "length_m": points.last().map(|p| p[2])}),
        Err(reason) => json!({"error": reason}),
    };
    let mut path = Vec::new();
    let mut seen = vec![false; samples.h.len()];
    let (mut k, mut distance) = (pond.pass as usize, 0.0);
    while k < samples.h.len() && !seen[k] {
        seen[k] = true;
        let i = cells[k];
        let [x, y] = sample_coords(k);
        path.push(json!({"sample": k, "x_sq": x, "y_sq": y, "drawn_sq": ground.channel_points(k, CAMERA_TOLERANCE_M),
            "height_m": samples.h[k], "distance_m": distance, "cell": i,
            "discharge_mol_s_year_mean": w.discharge.get(k).copied(), "drainage_area_m2":samples.up[k], "pond":samples.pond[k]}));
        if samples.to[k] == NONE {
            break;
        }
        distance += samples.run[k];
        k = samples.to[k] as usize;
    }
    let mut channel_steps = vec![usize::MAX; samples.h.len()];
    let mut near_queue = std::collections::VecDeque::new();
    for p in &path {
        let k = p["sample"].as_u64().expect("sample index") as usize;
        channel_steps[k] = 0;
        near_queue.push_back(k);
    }
    while let Some(k) = near_queue.pop_front() {
        if channel_steps[k] >= 8 {
            continue;
        }
        for j in super::components::neighbours(k, samples.across, samples.down) {
            if channel_steps[j] == usize::MAX {
                channel_steps[j] = channel_steps[k] + 1;
                near_queue.push_back(j);
            }
        }
    }
    let corridor: Vec<Value> = (0..samples.h.len())
        .filter(|&k| channel_steps[k] <= 8)
        .map(|k| {
            let slope = super::components::neighbours(k, samples.across, samples.down)
                .map(|j| (samples.h[k] - samples.h[j]).abs() / samples.area(k).sqrt())
                .fold(0.0, f64::max);
            json!({"at_sq":sample_coords(k),"height_m":samples.h[k],"cell":cells[k],
            "max_edge_slope":slope,"steps_from_stream":channel_steps[k]})
        })
        .collect();
    let parts = w.chem.parts().ok_or("no cover chemistry")?;
    let mm = parts.mm(&w.chem);
    let rho = w.chem.subs[parts.sub[pcore::life::WALL]].density[0];
    let cell_slots: Vec<Value> = (0..w.mesh.cells().n())
        .map(|i| {
            let cover = w.life.cover(i);
            let slots: Vec<Value> = cover
                .held()
                .map(|x| {
                    json!({"slot":x, "root":cover.root[x],
            "height_m":cover.height(&w.cfg.phys, &mm, rho, x), "in_leaf":cover.in_leaf[x],
            "net_j_kg_month_year_mean":cover.net[x], "leaf_area_m2":cover.leaf(&mm, x),
            "plants":cover.plants[x].iter().sum::<f64>(), "genes":cover.genes[x],
            "patch_age_years":cover.patches[cover.patch[x] as usize].age})
                })
                .collect();
            json!({"cell":i,"slots":slots})
        })
        .collect();
    Ok(
        json!({"open_low_ponds":w.pools().iter().filter(|p| p.low).map(|p| p.pond).collect::<Vec<_>>(),"grid":{"across":samples.across,"down":samples.down,"height_m":samples.h,"pond":samples.pond,"cells":cells,"row_area_m2":samples.rows},"corridor":corridor,"cell_slots":cell_slots,"source":{"cell_m":w.map.side,"seed":w.seed,"size":[w.map.w,w.map.h],"shape":format!("{:?}", w.terrain.shape).to_lowercase(),"variety":w.cfg.variety,"eddy_speed_m_s":w.cfg.phys.eddy_speed,"age_years":w.year(),"south":w.cfg.lat_south,"north":w.cfg.lat_north},
        "lake":{"centre_sq":centre,"nearby_high_sample":ridge.map(|k| json!({"sample":k,"at_sq":sample_coords(k),"height_m":samples.h[k]})),"pond":pond_id,"level_m":pool.level,"spill_m":pond.level,"area_m2":pool.area,"volume_m3":pool.volume,"cells":pool.cells},
        "path":path,"drawn_course":course,"ecology":super::ecology::survey(w)}),
    )
}

/// Export the actual sample drainage graph and year-mean discharge for route joining.
pub fn network(w: &World) -> Value {
    let samples = w.terrain_samples();
    json!({"source":{"seed":w.seed,"age_years":w.year()}, "across":samples.across,"down":samples.down,
        "height_m":samples.h,"to":samples.to,"run_m":samples.run,"drainage_area_m2":samples.up,
        "discharge_mol_s_year_mean":w.discharge,"none":NONE})
}
