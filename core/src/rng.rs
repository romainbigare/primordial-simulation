//! Counter-based random numbers keyed by (seed, tick, node, purpose).
//! The same key always gives the same stream, so parts of the world can run in any order.

/// A bijection of 64 bits that spreads every input bit over the output (the finaliser of SplitMix64, Steele et al.
/// 2014).
#[inline]
pub(crate) fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    z ^ (z >> 31)
}

/// Purposes keep independent streams apart: each place that draws has its own (the numbers are part of the streams: do
/// not renumber).
#[derive(Clone, Copy)]
#[repr(u64)]
pub enum Purpose {
    Terrain = 1,
    /// Where the founders of a starting kind go (`worldgen::life::seed`)
    Place = 16,
    /// The mutation rounds of a founder's genes (`worldgen::life::seed`)
    Make = 18,
    /// Which founders carry the fixing reaction's gene (`worldgen`)
    Fixer,
    /// Where a slot of cover sends its seeds, and their mutation (`cover::grow`)
    Cover,
    /// The draws of a slot of takers in a month (`fauna::step`): its deaths
    Fauna,
    /// The strikes that light the joined dry remains of a region in a month, and where (`flame::spread`)
    Flame,
    /// The weather's daily draws at each point of its lattice (`flow::air::weather`)
    Weather,
    /// Where in a patch of a cell's cover a gap opens (`cover::gaps`)
    Gap,
    /// Where in a patch of a cell's cover the share a flame burnt lies (`flame::burn`)
    Burn,
    /// The make of the loose ground a stroke of an edit lays (`World::draw_make`)
    Edit,
    /// The weather's east-west daily draws at each point of its lattice (`flow::air::weather`)
    WeatherEast,
    /// Which trees a flood breaks make logs, and where on their ground
    Drift,
    /// Which part of a cut cell each of its takers goes to (`recell`)
    Cut,
    /// Whether a holding lies on the land its cell's flames burn (`flame::burn`)
    Holding,
    /// How wrong a record judges what each cell it looks at offers in a month (`body::walk`)
    Judge,
    /// How a placed record's care differs from the start (`worldgen`)
    Care,
}

/// The number of values of a 16-bit uniform.
const U16_SPAN: f32 = 65536.0;

/// The mean past which a Poisson draw is taken as its normal (`Rng::poisson`).
const POISSON_NORMAL: f64 = 50.0;

/// The draws of the takers (`Purpose::Fauna`) are told apart by what they are for: the stream's tag sits in the top bits of
/// its node key, above the ids of the cells, slots and groups the draws of one kind are keyed by (below 2^60), so two kinds
/// of draws never meet (the numbers are part of the streams: do not renumber).
#[derive(Clone, Copy)]
#[repr(u64)]
pub enum Stream {
    /// A slot's month in a cell (`fauna::step`): its deaths, growth, births, dispersal and walks
    Month = 0,
    /// The members a harm kills (`fauna::Blow`), keyed by a hash of the harm and the group's place, whose bits spread over
    /// all of the key: it meets another kind's only by the chance of two 64-bit hashes
    Harm = 1 << 60,
    /// The members a group of prey loses to the eaters (`fauna::kill`)
    Kill = 1 << 61,
    /// The lots that landed in a cell after the chunks ran (`fauna::deliver`)
    Landing = 1 << 62,
    /// A situated record's month (`body::month`), keyed by its number, under 2^53
    Situated = 1 << 63,
}

pub struct Rng(u64);

impl Rng {
    fn key(seed: u64, tick: u64, node: u64, purpose: Purpose) -> u64 {
        mix(seed ^ mix(tick.wrapping_add(0x9e3779b97f4a7c15)))
            ^ mix(node.wrapping_mul(0xd1b54a32d192ed03) ^ (purpose as u64).wrapping_mul(0xa24baed4963ee407))
    }
    /// The stream of a purpose at a day and a node index.
    pub fn new(seed: u64, tick: u64, node: u64, purpose: Purpose) -> Self {
        Rng(mix(Self::key(seed, tick, node, purpose)))
    }
    /// The stream of the takers' draws of kind `stream` for the agent `id` (a cell, a slot or a group, below 2^60).
    pub fn taker(seed: u64, tick: u64, stream: Stream, id: u64) -> Self {
        Self::new(seed, tick, stream as u64 ^ id, Purpose::Fauna)
    }
    #[inline]
    pub fn u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        mix(self.0)
    }
    /// Uniform in [0, 1).
    #[inline]
    pub fn f64(&mut self) -> f64 {
        (self.u64() >> 11) as f64 * (1.0 / (1u64 << 53) as f64)
    }
    /// How many of `n` trials succeed, each with chance `p`: a binomial draw, one uniform per trial (for the small
    /// counts that draw).
    pub fn binomial(&mut self, n: u32, p: f64) -> u32 {
        (0..n).filter(|_| self.f64() < p).count() as u32
    }
    #[inline]
    pub fn below(&mut self, n: usize) -> usize {
        (((self.u64() >> 32) * n as u64) >> 32) as usize
    }
    /// Noise near a standard normal, within `REACH`: a sum of four 16-bit uniforms from one draw, centred and scaled
    /// (the mutation of genes).
    pub fn near_normal(&mut self) -> f32 {
        let u = self.u64();
        (((u & 0xffff) + (u >> 16 & 0xffff) + (u >> 32 & 0xffff) + (u >> 48)) as f32 - 2.0 * (U16_SPAN - 1.0)) * (3f32.sqrt() / U16_SPAN)
    }
    /// How many events happen where `mean` are expected: a Poisson draw, by multiplying uniforms (Knuth); past
    /// `POISSON_NORMAL` expected, the normal of its mean and spread (Knuth's product would take as many uniforms).
    pub fn poisson(&mut self, mean: f64) -> u32 {
        if mean > POISSON_NORMAL {
            return (mean + mean.sqrt() * self.normal()).round().max(0.0) as u32;
        }
        let (floor, mut product, mut n) = ((-mean.max(0.0)).exp(), self.f64(), 0);
        while product > floor {
            (product, n) = (product * self.f64(), n + 1);
        }
        n
    }
    /// Standard normal (Box-Muller).
    pub fn normal(&mut self) -> f64 {
        let (u, v) = (self.f64().max(1e-300), self.f64());
        (-2.0 * u.ln()).sqrt() * (std::f64::consts::TAU * v).cos()
    }
}
