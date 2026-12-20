//! Physical sample heights and drainage for the relief inspection sheet.
use pcore::space::network::NONE;
use pcore::space::samples::Samples;
use serde_json::{json, Value};

pub fn export(samples: &Samples) -> Value {
    let ponds: Vec<Value> = samples
        .ponds
        .iter()
        .enumerate()
        .filter_map(|(id, pond)| {
            (pond.pass != NONE && pond.level.is_finite()).then(|| json!({"id": id, "pass": pond.pass, "level_m": pond.level}))
        })
        .collect();
    json!({"across": samples.across, "down": samples.down, "height_m": samples.h,
        "row_area_m2": samples.rows, "to": samples.to, "pond": samples.pond, "ponds": ponds,
        "none": NONE})
}
