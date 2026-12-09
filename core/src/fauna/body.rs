//! What a member of a slot of takers is in a month (laws.md 3b): its size, its body's temperature and pace, its upkeep
//! at rest, the heat its coat loses, how fast it walks, searches and chews, the band of heights it reaches, its gut's
//! capacity, and the liquid it turns over a day.

use super::{Fauna, BODY, COAT, ENZYME, FS, KEEP, NF, REACH, REPAIR, STRENGTH};
use crate::contract;
use crate::life::Parts;
use crate::math::dec;
use crate::units::DAY;
use crate::World;

/// The band of heights a taker searches, decades each side of its `REACH` gene (a rule of the model).
pub const BAND: f64 = 0.5;
/// The body temperature of the animals the rates of a taker's work were measured on, K (`walk_froude`, `chew`):
/// mammals, whose bodies stand at 36 to 38 °C (a fact of those measurements). A body works at the pace of its burning
/// at its own temperature over the pace at this one.
pub const WORK_T: f64 = 310.0;

/// A member of a group of a slot in a month, at its group's mean.
#[derive(Clone, Copy, Default)]
pub(super) struct Body {
    /// Members of the group
    pub(super) n: f64,
    /// Living mass, kg
    pub(super) m: f64,
    /// Body temperature, K; its burning's pace there over at `t_cat`; whether it is held above its ground
    pub(super) tb: f64,
    pub(super) pace: f64,
    pub(super) held: bool,
    /// The share of a mammal's tissue burning its tissue burns at the same temperature (`tissue`)
    pub(super) tissue: f64,
    /// Its upkeep at rest (Kleiber's and its gut's), W; the heat its coat loses to its ground in the open, W, and at rest
    /// in its shell of what lies on the ground (`shell`), W
    pub(super) rest: f64,
    pub(super) open: f64,
    pub(super) shelled: f64,
    /// What a free-living body burns beyond its rest and its digesting, W (`field_activity`)
    pub(super) field: f64,
    /// Its walking speed, m/s; the width of ground it searches a s, m²/s; its chewing power, W; its working time, s a day
    pub(super) speed: f64,
    pub(super) search: f64,
    /// Its speed over the ground while it searches, m/s: its day range over its working time, at its work
    pub(super) walking: f64,
    pub(super) chew: f64,
    pub(super) busy: f64,
    /// The work a m walked costs it, J
    pub(super) per_m: f64,
    /// The heat of digesting what it ate, W (`Physics::feeding_heat` of the energy it digests, `Gut::digestible`); it is
    /// set once the bite is known
    pub(super) fed: f64,
    /// The widest stem its jaw cuts, m (`contract::widest`)
    pub(super) widest: f64,
    /// The heights it reaches, m, and its bite's floor above the snow lying, m
    pub(super) band: (f64, f64),
    pub(super) floor: f64,
    /// Walls its gut can split, mol a s; the least key liquid it passes through, mol a s
    pub(super) gut: f64,
    pub(super) least: f64,
    /// The heaviest prey member it subdues, kg (max(`STRENGTH`, 0) × its mass); the ground it searches for prey a s, m²; its
    /// starting kind (it takes no prey of its own); how far it sees prey in the open, m
    pub(super) grip: f64,
    pub(super) hunt: f64,
    pub(super) sight: f64,
    pub(super) kin: u32,
}

/// A member of group `x` of `f` (`GROUPS`: its slot's adults or young; its parts' molar masses `mm`) on ground at `t` K, its gut splitting walls
/// into `fuel` J of fuel a mol (`gut::split`).
/// - Its body stands at its `KEEP` gene where the ground is colder, else at the ground's temperature; its upkeep and its
///   work run at the pace of its burning there (the bare rate law, Gillooly et al. 2001): its upkeep over the pace at
///   `t_cat`, where Kleiber's numbers stand; its work (walking, chewing) over the pace at `WORK_T`, where the rows of
///   work were measured, at most 1 (a cold body runs and bites slower: Bennett 1990).
/// - Upkeep at rest: Kleiber's law, (`c_basal` + `c_muscle` + `c_strength` × max(`STRENGTH`, 0)) × m^`upkeep_exp` × `tissue` × pace × its
///   repair factor a day (Kleiber 1932; Elia 1992), and its gut's capacity, `c_capacity` of the fuel it could free (as the
///   cover's light capacity).
/// - Heat: held above its ground it loses g (T_b − t) through its coat, g = `meeh` m^(2/3) / (`r_air` + COAT ×
///   `r_coat`) (Meeh 1879; Scholander et al. 1950), at work in the open; at rest through the shell it gathers of what
///   lies on the ground (`shell`), `gathered` kg of it lying `remains` kg a m² of its cell.
/// - The walk: speed √(`walk_froude` g h), h its hip height (`height`) (Alexander and Jayes 1983), at `c_move` × (m / `move_ref`)^`move_exp` J per
///   kg and m (Taylor et al. 1982); it searches a strip as wide as its body, `busy` of the day,
///   bite by bite: a bite of area (`bite_breadth` m^`bite_exp`)² (Illius and Gordon 1987; Gordon, Illius and Milne 1996)
///   takes `bite_time` to clip (Shipley et al. 1994), so the ground it clips is bounded by its bites. Its speed over
///   the ground while it searches (`walking`) is its day range (`day_range`) over its working time, at its work: it
///   walks on between its feeding stations, and the walk's work is part of its field rate (`field`), taken out of it.
/// - Its chewing power `chew` × m^`upkeep_exp`; its jaw's force `jaw` × m^`jaw_exp` (what frame it can cut,
///   `contract::widest`); the band ± `BAND` decades about its `REACH` gene, no higher than `reach_len` lengths; its bite's
///   floor `bite_floor` lengths.
/// - Liquid: `drink_least` × m^`drink_exp` kg a day pass through it, the whole flux of a free-living mammal with its
///   vapour in it (Nagy and Peterson 1988).
/// - Prey: it subdues a member of up to max(`STRENGTH`, 0) × m kg (`grip`), and searches for it `c_hunt` × m^`hunt_exp` m² a s,
///   at its pace of work (the allometry of a consumer's search rate over ground, Pawar, Dell and Savage 2012), over a
///   strip as wide as it sees on both sides while it walks at its speed: it sees prey in the open the distance
///   `hunt` / (2 `speed`) away (`sight`), less where the cover hides them (`take::visible`).
pub(super) fn body(w: &World, p: &Parts, f: &Fauna, (x, mm): (usize, &[f64; NF]), t: f64, (fuel, remains, gathered): (f64, f64, f64)) -> Body {
    let (chem, ph, g, n) = (&w.chem, &w.cfg.phys, &f.genes[x % FS], f.n[x]);
    if n <= 0.0 || f.mol[x][BODY] <= 0.0 {
        return Body::default();
    }
    let m = f.member_mass(mm, x);
    let len = length(ph, m);
    let (keep, rx) = (g[KEEP] as f64, &chem.reactions[p.burn]);
    let tb = keep.max(t);
    let pace = rx.relative_rate(tb, ph.t_cat);
    let k = pace * ph.repair(g[REPAIR] as f64);
    let tissue = tissue(ph, keep);
    let gut = dec(g[ENZYME]) * m * pace;
    let strength = (g[STRENGTH] as f64).max(0.0);
    let rest = (upkeep(ph, m, strength, tissue) + ph.c_capacity * dec(g[ENZYME]) * m * fuel) * k;
    let held = keep > t;
    let work = work(rx, tb);
    let speed = walk_speed(w, m) * work;
    let (area, busy) = (ph.meeh * m.powf(2.0 / 3.0), ph.busy * DAY);
    let walking = day_range(ph, m) / busy * work;
    let field = (tissue * field_activity(ph, m, (pace, work)) - walking * ph.busy * move_work(ph, m)).max(0.0);
    let coat = area / (ph.r_air + g[COAT] as f64 * ph.r_coat);
    let lying = gathered.min(speed * len * busy * remains);
    let (open, shelled) = if held { (coat * (keep - t), shell(ph, area, coat, lying) * (keep - t)) } else { (0.0, 0.0) };
    let hunt = ph.c_hunt * m.powf(ph.hunt_exp) * work;
    let (reach, wide) = (dec(g[REACH]), 10f64.powf(BAND));
    let band = (reach / wide, (reach * wide).min(ph.reach_len * len));
    // Its search by bites: each bite costs the walk over the bite's area at its swath and the clipping (work, at its
    // pace), so the ground it clips a s is 1 / (1 / (v L) + t_bite / A_bite) (Spalinger and Hobbs 1992; Shipley et al.
    // 1994).
    let bite = (ph.bite_breadth * m.powf(ph.bite_exp)).powi(2);
    let bitten = if speed > 0.0 { 1.0 / (1.0 / (speed * len) + ph.bite_time / work / bite) } else { 0.0 };
    Body {
        n,
        m,
        tb,
        pace,
        held,
        tissue,
        rest,
        open,
        shelled,
        field,
        speed,
        search: bitten,
        walking,
        chew: ph.chew * m.powf(ph.upkeep_exp) / DAY * work,
        busy,
        per_m: move_work(ph, m),
        fed: 0.0,
        widest: contract::widest(w, p, ph.jaw * m.powf(ph.jaw_exp)),
        band,
        floor: ph.bite_floor * len,
        gut,
        least: ph.drink_least * m.powf(ph.drink_exp) / DAY / chem.subs[p.liquid].molar_mass,
        grip: strength * m,
        hunt,
        sight: if speed > 0.0 { hunt / (2.0 * speed) } else { 0.0 },
        kin: f.root[x % FS],
    }
}

impl Body {
    /// The heat its body loses a s in the mean over the day where it makes `made` W: in the open for its working time,
    /// in its shell for the rest, where it loses no less than it makes (a body sheds its shell before it must sweat in
    /// it) and no more than in the open.
    fn lost(&self, made: f64) -> f64 {
        let out = self.busy / DAY;
        out * self.open + (1.0 - out) * self.shelled.max(made).min(self.open)
    }
    /// The heat it makes a s while it works the share `work` of its working time, searching `walk` m a s at full work, W:
    /// its rest, its field activity, its digesting and its walk.
    fn made(&self, walk: f64, work: f64) -> f64 {
        self.rest + self.field + self.fed + work * walk * self.per_m
    }
    /// The heat it burns a s while it works the share `work` of its working time, searching `walk` m a s at full work,
    /// W: what it makes (`made`), and no less than its body loses where it keeps its heat (`lost`).
    pub(super) fn heat(&self, walk: f64, work: f64) -> f64 {
        let made = self.made(walk, work);
        if self.held { made.max(self.lost(made)) } else { made }
    }
    /// The key liquid it sheds as vapour a s at that, mol (`heat`): what it makes beyond what its body loses where it
    /// keeps its heat, at the liquid's heat of vaporisation `lv`; none at its ground's temperature, where its heat goes to
    /// its ground.
    pub(super) fn vapour(&self, walk: f64, work: f64, lv: f64) -> f64 {
        let made = self.made(walk, work);
        if self.held { (made - self.lost(made)).max(0.0) / lv } else { 0.0 }
    }
    /// Its wear over `dt` s: the energy its body spends at rest (`rest`: Kleiber's law at its pace, its gut and its
    /// repair) per kg over `e_life` × `tissue` × 10^REPAIR, the rate a lifetime's energy per kg is a law of (Rubner 1908;
    /// Speakman 2005): a tissue that burns a share of a mammal's wears out after that share of a mammal's energy. It is
    /// not what its work and its heat beyond it burn.
    pub(super) fn wear(&self, ph: &crate::Physics, repair: f32, dt: f64) -> f64 {
        self.rest * dt / (self.m * ph.e_life * self.tissue * dec(repair)).max(1e-300)
    }
}

/// The length of a member of living mass `m` kg, m: its volume at `rho_body` is a cube of that side.
pub fn length(ph: &crate::Physics, m: f64) -> f64 {
    (m / ph.rho_body).cbrt()
}

/// The share of its work a body keeps at the temperature `tb` K: the pace of its burning (`rx`) there over that at
/// `WORK_T`, at most 1 (a cold body runs and bites slower: Bennett 1990).
fn work(rx: &crate::chem::Reaction, tb: f64) -> f64 {
    rx.relative_rate(tb, WORK_T).min(1.0)
}

/// How fast a member of group `g` of `f` (living mass m, its parts' molar masses `mm`) flees, m/s, on ground at `t` K: its
/// gallop (`gallop`) at the share of its work its body keeps (`kept_work`).
pub fn flight(w: &World, p: &Parts, f: &Fauna, (g, mm): (usize, &[f64; NF]), t: f64) -> f64 {
    stride(w, p, f, (g, f.member_mass(mm, g)), t).run
}

/// How a member of living mass `m` kg of group `g` of `f` moves on ground at `t` K (`stride`).
#[derive(Clone, Copy, Debug)]
pub struct Stride {
    /// Its walk, its gallop and its top sprint at the share of its work its body keeps (`kept_work`), m/s
    pub walk: f64,
    pub run: f64,
    pub sprint: f64,
    /// The height it stands, m (`height`)
    pub stand: f64,
    /// The work of a metre of its walk, J (`move_work`)
    pub per_m: f64,
    /// Its upkeep at rest without its gut, W (`upkeep`, at its pace): the power its body keeps going on, which the most it
    /// can work at is a multiple of
    pub rest: f64,
}

/// The movement of a member of living mass `m` kg of group `g` of `f` on ground at `t` K: its walk, its gallop and its
/// top sprint (`sprint`) at the work its body keeps (`kept_work`), the height it stands and the work of its walk; the one
/// reader of them for what the page draws and for the flight from flames.
pub fn stride(w: &World, p: &Parts, f: &Fauna, (g, m): (usize, f64), t: f64) -> Stride {
    let (ph, len, kept) = (&w.cfg.phys, length(&w.cfg.phys, m), kept_work(w, p, f, g, t));
    let (genes, tb) = (&f.genes[g % FS], (f.genes[g % FS][KEEP] as f64).max(t));
    let k = w.chem.reactions[p.burn].relative_rate(tb, ph.t_cat) * ph.repair(genes[REPAIR] as f64);
    let rest = upkeep(ph, m, (genes[STRENGTH] as f64).max(0.0), tissue(ph, genes[KEEP] as f64)) * k;
    Stride { walk: walk_speed(w, m) * kept, run: gallop(ph, w.cfg.gravity, len) * kept, sprint: sprint(ph, m) * kept, stand: height(ph, len), per_m: move_work(ph, m), rest }
}

/// A body of living mass `m` kg, whose strength gene reads `strength` (0 or more) and whose tissue burns `tissue` of a
/// mammal's, at rest without its gut, W at the pace `t_cat` (Kleiber's law): (`c_basal` + `c_muscle` + `c_strength` ×
/// `strength`) × m^`upkeep_exp` × `tissue`. It is scaled by its pace and its repair; the one reader of it for `body` and
/// `stride`.
fn upkeep(ph: &crate::Physics, m: f64, strength: f64, tissue: f64) -> f64 {
    m.powf(ph.upkeep_exp) * (ph.c_basal + ph.c_muscle + ph.c_strength * strength) / DAY * tissue
}

/// The work a member of living mass `m` kg burns walking a metre, J: `c_move` × (m / `move_ref`)^`move_exp` J per kg and m
/// (Taylor et al. 1982), of its mass.
pub fn move_work(ph: &crate::Physics, m: f64) -> f64 {
    ph.c_move * (m / ph.move_ref).powf(ph.move_exp) * m
}

/// The gallop of a member of length `len` m on gravity `g` m/s², m/s: √(`run_froude` g h), h its hip height (`height`),
/// the length of its leg's pendulum (Alexander and Jayes 1983).
pub fn gallop(ph: &crate::Physics, g: f64, len: f64) -> f64 {
    (ph.run_froude * g * height(ph, len)).sqrt()
}

/// The top sprint of a member of living mass `m` kg at its full pace of work, m/s: the measured fit of the fastest run of
/// mammals over their mass, log10 V = log10 `c_sprint` + (`sprint_exp` − `sprint_bend` log10 m) log10 m (Garland 1983),
/// fastest near 119 kg. No law reads it: a member flees floods and flames at its gallop (`gallop`); the page runs its
/// chases at it.
fn sprint(ph: &crate::Physics, m: f64) -> f64 {
    ph.c_sprint * m.powf(ph.sprint_exp - ph.sprint_bend * m.log10())
}

/// The share of its work a member of group `g` of `f` keeps on ground at `t` K (`work`, at the larger of the heat its
/// body keeps and `t`).
pub fn kept_work(w: &World, p: &Parts, f: &Fauna, g: usize, t: f64) -> f64 {
    work(&w.chem.reactions[p.burn], (f.genes[g % FS][KEEP] as f64).max(t))
}

/// The height a member of length `len` m stands, m: `stand_lengths` of its length, the depth of liquid that floats it.
pub fn height(ph: &crate::Physics, len: f64) -> f64 {
    ph.stand_lengths * len
}

/// The fastest a member of length `len` m swims at the surface on gravity `g` m/s², m/s: its hull speed √(g L / 2π). A
/// body swimming at the surface makes a wave as long as itself and cannot outrun it (Prange and Schmidt-Nielsen 1970;
/// Fish 1993 for mammals swimming at the surface).
pub fn swim(g: f64, len: f64) -> f64 {
    (g * len / std::f64::consts::TAU).sqrt()
}

/// The share of a mammal's tissue burning that the tissue of a body whose `KEEP` gene is `keep` K burns at the same
/// temperature: `c_ecto` for a body that keeps no more than `t_cat`, 1 for one that keeps `WORK_T` or more, between them
/// by the heat it keeps above `t_cat` (a rule of the model: the tissue's leak and its organs follow the heat the body
/// means to hold, Else and Hulbert 1981). It scales the rest, the field activity and the lifetime energy per kg.
pub fn tissue(ph: &crate::Physics, keep: f64) -> f64 {
    let kept = ((keep - ph.t_cat) / (WORK_T - ph.t_cat)).clamp(0.0, 1.0);
    ph.c_ecto + (1.0 - ph.c_ecto) * kept
}

/// The distance a herbivore of living mass `m` kg walks in a day, m: `c_day_range` m^`day_range_exp` (the measured day
/// range of herbivorous mammals, Garland 1983; Carbone et al. 2005). A member walks it over its working time while it
/// searches and eats, at the share of its work its body keeps.
pub fn day_range(ph: &crate::Physics, m: f64) -> f64 {
    ph.c_day_range * m.powf(ph.day_range_exp)
}

/// What a free-living body of living mass `m` kg burns beyond its rest and its digesting, W, at the pace `pace` of its
/// burning over that at `t_cat` and the work `work` of its body over that at `WORK_T` (`body`): the field metabolic rate
/// of mammals, `c_field` m^`field_exp` a day at `WORK_T` (Nagy, Girard and Brown 1999), at its body's pace, less the heat
/// of digesting it (`feeding_heat` of what it digests: the rest and the field activity are what its meal pays for, and
/// the digesting heats it beside them) and less Kleiber's rest at its pace. It is what a free-living body does that a
/// resting one does not (locomotion, standing, vigilance, quarrels, the heat to keep warm); none below zero. The walk
/// of a searching body is booked inside it (`body` takes its mean power out of it). The cost of
/// its gut and its repair (genes) come on top of it, not out of it.
pub fn field_activity(ph: &crate::Physics, m: f64, (pace, work): (f64, f64)) -> f64 {
    ((1.0 - ph.feeding_heat) * ph.c_field * m.powf(ph.field_exp) * work - (ph.c_basal + ph.c_muscle) * m.powf(ph.upkeep_exp) * pace).max(0.0) / DAY
}

/// The walking speed of a taker of `m` kg living at its full pace of work, m/s: √(`walk_froude` g h), h its hip height
/// (`height` of its length (m / `rho_body`)^(1/3)), the length of its leg's pendulum (Alexander and Jayes 1983).
pub fn walk_speed(w: &World, m: f64) -> f64 {
    let ph = &w.cfg.phys;
    (ph.walk_froude * w.cfg.gravity * height(ph, length(ph, m))).sqrt()
}

/// The conductance from a body of surface `area` m² and coat conductance `coat` W/K to its ground at rest in a shell of
/// `lying` kg of what lies on the ground, W/K: the shell, at `litter_rho` kg/m³, closes around the sphere of the body's
/// area (radius r = √(area / 4π)) out to R, R³ = r³ + 3 V / 4π; heat crosses it by conduction through a spherical shell,
/// (1/r − 1/R) / (4π `litter_k`) K/W, in series with the coat. A shell without end passes 4π k r: a nest about halves
/// a small body's loss, and a large one's open loss is already under the heat it makes (laws.md 3b).
pub fn shell(ph: &crate::Physics, area: f64, coat: f64, lying: f64) -> f64 {
    let four_pi = 4.0 * std::f64::consts::PI;
    let r = (area / four_pi).sqrt();
    let outer = (r.powi(3) + 3.0 * lying.max(0.0) / ph.litter_rho / four_pi).cbrt();
    1.0 / (1.0 / coat + (1.0 / r - 1.0 / outer) / (four_pi * ph.litter_k))
}
