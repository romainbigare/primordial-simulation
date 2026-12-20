//! Alongshore components connect shared edge vertices, keeping diagonal land corners apart.
use super::Edge;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};

pub fn survey(edges: &[Edge], records: &[Value], beach: &[bool]) -> Value {
    json!({"all":components(edges, records, &vec![true; edges.len()]),
        "beach_proxy":components(edges, records, &edges.iter().map(|e| beach[e.land]).collect::<Vec<_>>()),
        "rocky_proxy":components(edges, records, &records.iter().map(|r| r["exposed_bed_proxy"].as_bool().unwrap_or(false)).collect::<Vec<_>>())})
}

fn components(edges: &[Edge], records: &[Value], selected: &[bool]) -> Vec<Value> {
    let mut vertices: HashMap<usize, Vec<usize>> = HashMap::new();
    for (i, e) in edges.iter().enumerate() {
        // All shore edges determine whether a vertex is a diagonal ambiguity.
        for v in e.vertices {
            vertices.entry(v).or_default().push(i);
        }
    }
    let mut seen = vec![false; edges.len()];
    let mut out = Vec::new();
    for start in 0..edges.len() {
        if !selected[start] || seen[start] {
            continue;
        }
        let mut queue = VecDeque::from([start]);
        seen[start] = true;
        let mut members = Vec::new();
        let mut length = 0.0;
        while let Some(i) = queue.pop_front() {
            members.push(i);
            length += edges[i].length;
            for v in edges[i].vertices {
                let at = &vertices[&v];
                for &j in at {
                    if selected[j] && !seen[j] && (at.len() != 4 || edges[i].land == edges[j].land) {
                        seen[j] = true;
                        queue.push_back(j);
                    }
                }
            }
        }
        let deepest = members
            .iter()
            .copied()
            .max_by(|&a, &b| {
                records[a]["reachable_beach_depth_proxy_m"]
                    .as_f64()
                    .unwrap_or(0.0)
                    .total_cmp(&records[b]["reachable_beach_depth_proxy_m"].as_f64().unwrap_or(0.0))
            })
            .unwrap();
        let max_fetch = members.iter().map(|&i| records[i]["sea_fetch_max_m"].as_f64().unwrap_or(0.0)).fold(0.0, f64::max);
        out.push(json!({"length_m":length,"edges":members.len(),"edge_indices":members,"representative":records[deepest],"max_fetch_m":max_fetch}));
    }
    out.sort_by(|a, b| b["length_m"].as_f64().unwrap_or(0.0).total_cmp(&a["length_m"].as_f64().unwrap_or(0.0)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn diagonal_shores_do_not_cross_at_a_corner() {
        let edges = vec![
            Edge { land: 1, water: 0, vertices: [0, 4], length: 1.0 },
            Edge { land: 1, water: 0, vertices: [1, 4], length: 1.0 },
            Edge { land: 2, water: 0, vertices: [2, 4], length: 1.0 },
            Edge { land: 2, water: 0, vertices: [3, 4], length: 1.0 },
        ];
        let records = vec![json!({"reachable_beach_depth_proxy_m":0.0,"sea_fetch_max_m":0.0}); 4];
        let found = components(&edges, &records, &[true; 4]);
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|v| v["length_m"] == 2.0));
    }
}
