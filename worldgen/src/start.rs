//! A new world's start on its terrain (`build_on`), in parts a new island makes as stages of its job (`island`): the
//! world with its ground, bed and air (`ground_on`), its soil (`Start::soil`), and its starting liquid at balance with
//! the air and the way its cells face (`Start::liquid`, `balance`).

use crate::chemistry::Init;
use crate::terrain::{air_of, ground_and_bed, heights, BASE_Z};
use pcore::change::Reactor;
use pcore::chem::{Chemistry, Phase};
use pcore::life::Life;
use pcore::space::cells::{start_temperature, Rule};
use pcore::space::square::Square;
use pcore::space::terrain::Terrain;
use pcore::store::{Class, Store};
use pcore::{Config, Counters, World, AIR};

/// Ground that holds the starting liquid (of the low basin and the bodies) starts this many K above its melting point,
/// so it is molten.
const MOLTEN_MARGIN: f64 = 2.0;

/// What a world built on its terrain lacks to start (`ground_on`): the chemistry's starting fill, the cells' heights, m,
/// their loose ground's depths, m, and the air nodes' temperatures, K.
pub(crate) struct Start {
    init: Init,
    hz: Vec<f64>,
    loose: Vec<f64>,
    t_air: Vec<f64>,
}

impl Start {
    /// The soil of the world `world` (`soil::of_world`).
    pub(crate) fn soil(&self, world: &mut World) {
        world.soil = pcore::soil::of_world(world);
    }

    /// The starting liquid of the world `world` (`start_liquid`), not yet at balance with the air (`balance`).
    pub(crate) fn liquid(self, world: &mut World) {
        start_liquid(world, &self.init, (&self.hz, &self.loose), &self.t_air);
    }
}

/// The starting liquid of the world `world` at balance with the air (`balance_liquid`), the way the ground of each cell
/// faces (laws.md 0), and no liquid running yet down the terrain's samples.
pub(crate) fn balance(world: &mut World) {
    balance_liquid(world);
    world.rise_south = world.rise_at_build();
    world.loose_bins = pcore::cover::loose_bins(world);
    world.discharge = vec![0.0; world.terrain_samples().h.len()];
}

/// `build` on `terrain` (`ground_on`), its soil and its starting liquid.
pub(crate) fn build_on(seed: u64, map: (Square, Rule), terrain: Terrain, (chem, init): (Chemistry, &Init), cfg: Config) -> World {
    let (mut world, start) = ground_on(seed, map, terrain, (chem, init), cfg);
    start.soil(&mut world);
    start.liquid(&mut world);
    balance(&mut world);
    world
}

/// The world of `build` on `terrain` (its level found on the map's squares, `terrain::terrain_of`), each cell at its
/// height (`terrain::heights`): its ground, bed and air, and what it lacks to start (`Start`).
pub(crate) fn ground_on(
    seed: u64,
    (map, cell_rule): (Square, Rule),
    terrain: Terrain,
    (chem, init): (Chemistry, &Init),
    cfg: Config,
) -> (World, Start) {
    let mesh = World::mesh_of(&map, &cfg);
    let (n, na) = (mesh.cells().n(), mesh.level(AIR).n());
    let lat = (cfg.lat_south, cfg.lat_north);
    let hz = heights(seed, &map, &terrain, lat);
    let (ground, bed, loose) = ground_and_bed((seed, &map, &terrain), (&chem, init, &cfg), &mesh, &hz);
    let (air, t_air) = air_of(&map, (&chem, init, &cfg), &mesh, &hz);

    let life = Life::new(&mesh);
    let world = World {
        cfg,
        chem,
        map,
        cell_rule,
        mesh: std::sync::Arc::new(mesh),
        seed,
        time: 0,
        sleep: Default::default(),
        store: Store::new(n, (ground, bed, vec![0.0; n]), (air, vec![0.0; na])),
        base_z: BASE_Z,
        counts: Counters::default(),
        aftermath: Default::default(),
        marks: Vec::new(),
        low_wind: Vec::new(),
        rain: vec![0.0; n],
        discharge: Vec::new(),
        forks: Vec::new(),
        fork_means: Default::default(),
        liquid_flux: vec![0.0; n],
        liquid_month: vec![0.0; n],
        evap: vec![0.0; n],
        off_land: vec![0.0; n],
        life,
        terrain,
        rise_south: Vec::new(),
        loose_bins: Vec::new(),
        soil: Vec::new(),
        relief: Default::default(),
        planet: None,
        light: vec![0.0; n],
        events: Vec::new(),
        strikes: Vec::new(),
        heated: Vec::new(),
        laid: Default::default(),
        scratch: Default::default(),
    };
    (world, Start { init: init.clone(), hz, loose, t_air })
}

/// The ground and the air at their starting temperatures, the low basin's liquid and each standing body of it in the
/// ground of the cells it fills (`hz` the cells' heights, `loose` their loose ground depths, `t_air` the air nodes' K).
fn start_liquid(world: &mut World, init: &Init, (hz, loose): (&[f64], &[f64]), t_air: &[f64]) {
    let (n, na) = (world.mesh.cells().n(), world.mesh.level(AIR).n());
    let amounts = |w: &World, c: Class| w.store.amounts(c).to_vec();
    // The low basin's liquid at its level (`STAND_M`, 0 m) and each body of standing liquid full to its pass: each cell whose own ground dips
    // under them holds the liquid that fills its pores and stands over its ground up to them (`World::full_bodies`), as
    // Flow's pass stands it.
    let v_low = world.chem.molar_volume(init.low, Phase::Liquid);
    let low = world.full_bodies(pcore::space::wear::STAND_M);
    let mut ground = amounts(world, Class::Ground);
    for (i, &under) in low.iter().enumerate().filter(|p| *p.1 > 0.0) {
        ground[init.low * n + i] += (world.pores(i).porosity * loose[i] * world.mesh.cells().area()[i] + under) / v_low;
    }
    world.store = Store::new(n, (ground, amounts(world, Class::Bed), vec![0.0; n]), (amounts(world, Class::Air), vec![0.0; na]));
    // The ground and the air at their starting temperatures. (The world is made: its store is built whole at each stage,
    // never written outside `store::apply` once it runs.)
    let mut e_ground = vec![0.0; n];
    for (i, &z) in hz.iter().enumerate().take(n) {
        // Ground that holds the starting liquid starts with it molten.
        let t = start_temperature(world.mesh.cells().lat()[i], z).max(if low[i] > 0.0 {
            world.chem.subs[init.low].melt + MOLTEN_MARGIN
        } else {
            0.0
        });
        e_ground[i] = world.energy_ground(i, t);
    }
    let e_air = t_air.iter().enumerate().map(|(j, &t)| world.heat_cap_air(j) * t).collect();
    world.store = Store::new(n, (amounts(world, Class::Ground), amounts(world, Class::Bed), e_ground), (amounts(world, Class::Air), e_air));
}

/// The liquid starts at balance with the air (`Reactor::balance`, laws.md 2.5).
fn balance_liquid(world: &mut World) {
    let (n, ns) = (world.mesh.cells().n(), world.chem.ns());
    let (amounts, heat) = (|w: &World, c: Class| w.store.amounts(c).to_vec(), |w: &World, c: Class| w.store.heat(c).to_vec());
    // The liquid starts at balance with the air (`Reactor::balance`, laws.md 2.5); a cell with no liquid holds none. The
    // node takes the heat of its new amounts at its temperature, once they are in the store.
    let mut rc = Reactor::new(&world.chem, &world.cfg);
    let (mut ground, mut balanced) = (amounts(world, Class::Ground), Vec::new());
    for i in 0..n {
        let (t, j, share) = (world.t_ground(i), world.mesh.up(i, 0, AIR), world.mesh.share(i, AIR));
        let mut amt: Vec<f64> = (0..ns).map(|k| world.g(k, i)).collect();
        let gas: Vec<f64> = (0..ns).map(|k| world.a(k, j) * share).collect();
        if !rc.balance(&world.chem, &mut amt, &gas, t).unwrap_or_else(|e| panic!("the starting liquid of cell {i}: {e}")).is_empty() {
            for (k, &a) in amt.iter().enumerate() {
                ground[k * n + i] = a;
            }
            balanced.push((i, t));
        }
    }
    let rebuild = |w: &World, ground: Vec<f64>, e_ground: Vec<f64>| {
        Store::new(n, (ground, amounts(w, Class::Bed), e_ground), (amounts(w, Class::Air), heat(w, Class::Air)))
    };
    world.store = rebuild(world, ground, heat(world, Class::Ground));
    let mut e_ground = heat(world, Class::Ground);
    balanced.iter().for_each(|&(i, t)| e_ground[i] = world.energy_ground(i, t));
    world.store = rebuild(world, amounts(world, Class::Ground), e_ground);
}
