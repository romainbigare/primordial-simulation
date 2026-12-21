//! Reproducible terrain and snapshot landscape survey.
mod braid;
mod components;
mod ecology;
mod geography;
mod history;
mod jungle;
mod persistence;
mod recruits;
mod relief;
mod route;
mod sand;
mod shore;
mod terrain;
mod transect;

use pcore::space::terrain::Shape;
use serde_json::{json, Value};
use worldgen::schedule::Schedule;

/// Load the simulation and its scheduled events. No survey advances it except an explicit transect.
fn load(path: &str) -> Result<(pcore::World, Schedule), String> {
    let (world, (schedule, _)): (_, (_, tape::Kept)) = tape::load_snapshot(path).map_err(|e| format!("load {path}: {e}"))?;
    Ok((world, schedule))
}

fn inspect(path: &str) -> Result<pcore::World, String> {
    let (mut world, _) = load(path)?;
    pcore::flow::state(&mut world, true);
    Ok(world)
}

fn run(args: &[String]) -> Result<Value, String> {
    match args {
        [mode, paths @ ..] if mode == "braid" && !paths.is_empty() => {
            let worlds = paths.iter().map(|path| inspect(path)).collect::<Result<Vec<_>, _>>()?;
            braid::survey(&worlds)
        }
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
        [mode, path, months] if mode == "recruits" => {
            let months = months.parse::<usize>().map_err(|_| "invalid months")?;
            if months == 0 {
                return Err("the establishment survey needs at least one month".into());
            }
            let (mut world, schedule) = load(path)?;
            Ok(recruits::run(&mut world, &schedule, months))
        }
        [mode, path, years] if mode == "transect" => {
            let years = years.parse::<usize>().map_err(|_| "invalid years")?;
            if years == 0 {
                return Err("a transect needs at least one year".into());
            }
            let (mut world, schedule) = load(path)?;
            transect::run(&mut world, &schedule, years)
        }
        [mode, path, site, span] if mode == "sand-wind" => {
            let (mut world, schedule) = load(path)?;
            let site = site.parse::<usize>().map_err(|_| "invalid cell")?;
            let span = span.parse::<usize>().map_err(|_| "invalid month count")?;
            sand::wind_run(&mut world, &schedule, site, span)
        }
        [mode, path] if mode == "sand" => Ok(sand::survey(&inspect(path)?)),
        [mode, path] if mode == "shore" => Ok(shore::survey(&inspect(path)?)),
        [mode, path] if mode == "history" => Ok(history::survey(&inspect(path)?)),
        [mode, path] if mode == "jungle" => Ok(jungle::survey(&inspect(path)?)),
        [mode, path] if mode == "persistence" => Ok(persistence::survey(&inspect(path)?)),
        [mode, path] if mode == "network" => Ok(route::network(&inspect(path)?)),
        [mode, path, pond] if mode == "route" => {
            let pond = pond.parse().map_err(|_| "invalid pond id")?;
            route::trace(&inspect(path)?, pond)
        }
        [mode, path] if mode == "snapshot" => {
            let world = inspect(path)?;
            let samples = world.terrain_samples();
            Ok(
                json!({"source":{"kind":"snapshot", "path":path, "seed":world.seed, "shape":format!("{:?}", world.terrain.shape).to_lowercase(), "south":world.cfg.lat_south, "north":world.cfg.lat_north, "age_years":world.year()}, "dimensions":{"across":samples.across,"down":samples.down},
                "terrain":terrain::survey(&samples), "ecology":ecology::survey(&world)}),
            )
        }
        _ => {
            Err("usage: landscape terrain|relief SEED SIZE SHAPE SOUTH NORTH | snapshot|shore|jungle|persistence|history|network PATH | braid PATH [PATH ...] | route PATH POND | transect PATH YEARS | recruits PATH MONTHS | sand PATH | sand-wind PATH CELL MONTHS"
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
