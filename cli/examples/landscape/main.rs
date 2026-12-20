//! Reproducible terrain and snapshot landscape survey.
mod components;
mod ecology;
mod geography;
mod jungle;
mod relief;
mod route;
mod shore;
mod terrain;

use pcore::space::terrain::Shape;
use serde_json::{json, Value};
use worldgen::schedule::Schedule;

fn run(args: &[String]) -> Result<Value, String> {
    match args {
        [mode, seed, size, shape, south, north] if mode == "terrain" || mode == "relief" => {
            let seed: u64 = seed.parse().map_err(|_| "invalid seed")?;
            let size: usize = size.parse().map_err(|_| "invalid size")?;
            let south: f64 = south.parse().map_err(|_| "invalid south latitude")?;
            let north: f64 = north.parse().map_err(|_| "invalid north latitude")?;
            if !(8..=128).contains(&size) || !south.is_finite() || !north.is_finite() || south < -90.0 || north > 90.0 || south >= north {
                return Err("size must be between 8 and 128 and latitudes must satisfy -90 <= south < north <= 90".into());
            }
            let form = match shape.as_str() {
                "one" => Shape::One,
                "drawn" => Shape::Drawn,
                "highlands" => Shape::Highlands,
                "dunes" => Shape::Dunes,
                _ => return Err("shape must be one, drawn, highlands or dunes".into()),
            };
            let cfg = worldgen::terrain::banded((south, north));
            let (map, ground) = worldgen::terrain::island_ground(seed, (size, size), form, &cfg.phys);
            let samples = ground.samples(seed, &map, (south, north));
            if mode == "relief" {
                return Ok(
                    json!({"source":{"kind":"terrain", "seed":seed, "size":size, "shape":shape, "south":south, "north":north}, "relief":relief::export(&samples)}),
                );
            }
            Ok(json!({"source": {"kind":"terrain", "seed":seed, "size":size, "shape":shape, "south":south, "north":north},
                "dimensions": {"across":samples.across, "down":samples.down}, "terrain":terrain::survey(&samples), "ecology":null}))
        }
        [mode, path] if mode == "shore" || mode == "jungle" => {
            let (mut world, _): (pcore::World, (Schedule, tape::Kept)) =
                tape::load_snapshot(path).map_err(|e| format!("load {path}: {e}"))?;
            pcore::flow::state(&mut world, true);
            if mode == "shore" {
                Ok(shore::survey(&world))
            } else {
                Ok(jungle::survey(&world))
            }
        }
        [mode, path] if mode == "network" => {
            let (mut world, _): (pcore::World, (Schedule, tape::Kept)) =
                tape::load_snapshot(path).map_err(|e| format!("load {path}: {e}"))?;
            pcore::flow::state(&mut world, true);
            Ok(route::network(&world))
        }
        [mode, path, pond] if mode == "route" => {
            let pond = pond.parse().map_err(|_| "invalid pond id")?;
            let (mut world, _): (pcore::World, (Schedule, tape::Kept)) =
                tape::load_snapshot(path).map_err(|e| format!("load {path}: {e}"))?;
            pcore::flow::state(&mut world, true);
            route::trace(&world, pond)
        }
        [mode, path] if mode == "snapshot" => {
            let (mut world, _): (pcore::World, (Schedule, tape::Kept)) =
                tape::load_snapshot(path).map_err(|e| format!("load {path}: {e}"))?;
            pcore::flow::state(&mut world, true);
            let samples = world.terrain_samples();
            Ok(
                json!({"source":{"kind":"snapshot", "path":path, "seed":world.seed, "shape":format!("{:?}", world.terrain.shape).to_lowercase(), "south":world.cfg.lat_south, "north":world.cfg.lat_north, "age_years":world.year()}, "dimensions":{"across":samples.across,"down":samples.down},
                "terrain":terrain::survey(&samples), "ecology":ecology::survey(&world)}),
            )
        }
        _ => {
            Err("usage: landscape terrain|relief SEED SIZE SHAPE SOUTH NORTH | snapshot|shore|jungle PATH | network PATH | route PATH POND"
                .into())
        }
    }
}

fn main() {
    match run(&std::env::args().skip(1).collect::<Vec<_>>()) {
        Ok(value) => println!("{value}"),
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(2);
        }
    }
}
