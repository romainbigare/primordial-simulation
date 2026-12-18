//! The unresolved mass distribution of a size group.

/// A group as the bookkeeping moves it: its plant count, built cover, kg, and plant mass spread.
#[derive(Clone, Copy, Debug, Default)]
pub struct Group {
    pub n: f64,
    pub kg: f64,
    /// The stem tissue owned by this group, kg, included in `kg`.
    pub stem: f64,
    /// Standard deviation of plant mass as a fraction of the mean, at most one.
    pub spread: f64,
}

impl Group {
    /// A group of plants of known equal size.
    pub fn new(n: f64, kg: f64) -> Self {
        Self { n, kg, stem: 0.0, spread: 0.0 }
    }

    /// A placed stand with only its total mass and count known. The unresolved mass above seed mass
    /// follows an exponential distribution (Jaynes 1957).
    pub fn founding(n: f64, kg: f64, seed_kg: f64) -> Self {
        Self { n, kg, stem: 0.0, spread: (1.0 - n * seed_kg / kg.max(f64::MIN_POSITIVE)).max(0.0) }
    }

    /// The fraction `f` of this group, with the same plant mass distribution.
    pub fn scaled(self, f: f64) -> Self {
        Self { n: self.n * f, kg: self.kg * f, stem: self.stem * f, ..self }
    }

    /// Its plant's mass, kg.
    pub(in crate::cover) fn plant(self) -> f64 {
        self.kg / self.n.max(f64::MIN_POSITIVE)
    }

    /// Its plant's stem mass, kg.
    pub(super) fn stem_per_plant(self) -> f64 {
        self.stem / self.n.max(f64::MIN_POSITIVE)
    }

    /// The fraction of its built tissue held in stems.
    pub(super) fn stem_fraction(self) -> f64 {
        if self.kg > 0.0 {
            self.stem / self.kg
        } else {
            0.0
        }
    }

    /// Plants of both groups together. The pooled variance includes their difference in mean mass.
    pub(super) fn joined(self, other: Self) -> Self {
        let (n, kg) = (self.n + other.n, self.kg + other.kg);
        if kg == 0.0 {
            return Self::new(n, kg);
        }
        let mean = kg / n;
        let within = |g: Self| {
            let mass = g.plant() / mean.max(f64::MIN_POSITIVE);
            g.n / n * ((mass * g.spread).powi(2) + (mass - 1.0).powi(2))
        };
        let spread = (within(self) + within(other)).sqrt().min(1.0);
        Self { n, kg, stem: self.stem + other.stem, spread }
    }

    /// Add tissue through growth and update the lower mass cutoff using crown-base light.
    pub(in crate::cover) fn grow(&mut self, (other, stem): (f64, f64), base: f64) {
        let added = other + stem;
        self.kg += added;
        self.stem += stem;
        self.spread += (1.0 - self.spread) * (added / self.kg.max(f64::MIN_POSITIVE)) * (1.0 - base);
    }

    /// Keep plants above a mass cutoff moved up by `z` standard deviations. For a shifted exponential,
    /// those plants are exp(−z) of the group and average `z` standard deviations heavier. They keep
    /// the same absolute spread, which retains the raised cutoff.
    pub(in crate::cover) fn survivors(self, room: f64) -> Group {
        if room <= 0.0 || room >= 1.0 || self.spread == 0.0 {
            return self.scaled(room);
        }
        // The root of z − (2/3) ln(1 + spread * z) = log(1/room) sets the footprint of the survivors.
        // Its slope is at least 1/3, so Newton steps approach from the upper bound 3 log(1/room).
        let target = -room.ln();
        let mut z = 3.0 * target;
        for _ in 0..ROOT_STEPS {
            let shift = z * self.spread;
            let change = (z - (2.0 / 3.0) * shift.ln_1p() - target) / (1.0 - (2.0 / 3.0) * self.spread / (1.0 + shift));
            z -= change;
            if change.abs() <= f64::EPSILON * z {
                break;
            }
        }
        let shift = z * self.spread;
        let keep = (shift.ln_1p() - z).exp();
        Group { n: self.n * (-z).exp(), kg: self.kg * keep, stem: self.stem * keep, spread: self.spread / (1.0 + shift) }
    }
}

/// Iteration bound for Newton’s method in `survivors`.
const ROOT_STEPS: usize = 8;

#[cfg(test)]
mod tests {
    use super::Group;

    #[test]
    fn growing_in_uniform_light_preserves_relative_spread() {
        let (a, b) = (Group::new(4.0, 4.0), Group::new(4.0, 12.0));
        let mut group = a.joined(b);
        assert_eq!((group.n, group.kg, group.spread), (8.0, 16.0, 0.5));
        group.grow((16.0, 0.0), 1.0);
        assert_eq!(group.spread, 0.5);
    }

    #[test]
    fn light_at_the_base_sets_the_growth_of_the_smallest_plant() {
        let mut group = Group::new(8.0, 8.0);
        // The mean doubles. At a quarter of the mean light the smallest grows from 1 to 1.25.
        group.grow((8.0, 0.0), 0.25);
        assert_eq!(2.0 * (1.0 - group.spread), 1.25);
        group.grow((0.0, 0.0), 0.0);
        assert_eq!(2.0 * (1.0 - group.spread), 1.25);
    }
}
