//! The numbers of one substance Flow reads often.

/// Numbers of one substance Flow reads often (from `chem::Substance`).
#[derive(Clone, Copy, Debug, Default)]
pub(in crate::flow) struct Sp {
    /// Heat capacity, J/(mol K)
    pub(in crate::flow) cp: f64,
    /// Molar mass, kg/mol
    pub(in crate::flow) mm: f64,
    /// Fusion enthalpy, J/mol
    pub(in crate::flow) lf: f64,
    /// Vaporisation enthalpy, J/mol
    pub(in crate::flow) lv: f64,
    /// Heat conductivity, W/(m K), no less than `COND_MIN`
    pub(in crate::flow) cond: f64,
    /// Molar volume [solid, liquid], m³/mol
    pub(in crate::flow) v: [f64; 2],
    /// Melting point, K
    pub(in crate::flow) melt: f64,
    /// Boiling point, K
    pub(in crate::flow) boil: f64,
    /// Mean reflectance [solid, liquid]
    pub(in crate::flow) refl: [f64; 2],
    /// The temperature over which its solid is soft cover lying on the loose ground (`Physics::soft` of its melting
    /// point), K
    pub(in crate::flow) soft: f64,
    /// Is it a mineral of growth (`Chemistry::is_mineral`), which the exchange sites of loose ground hold?
    pub(in crate::flow) mineral: bool,
}

impl crate::chem::Heat for Sp {
    fn cp(&self) -> f64 {
        self.cp
    }
    fn lf(&self) -> f64 {
        self.lf
    }
    fn lv(&self) -> f64 {
        self.lv
    }
}

impl Sp {
    /// Whether its solid lies as soft cover on the loose ground at `t` K: warmer than `soft`.
    #[inline]
    pub(in crate::flow) fn soft_at(&self, t: f64) -> bool {
        t > self.soft
    }
    /// What `a` mol of it in ground at `t` K is, the share `molten` of it molten and the minerals of growth dissolved
    /// by the share `free`: its soft solid, its liquid (`liquid`) and its loose solid, m³, its solid soft cover where it
    /// is warmer than `soft` (`soft_at`). None with none of it, or at or over its boiling point (a gas takes no room).
    #[inline]
    pub(in crate::flow) fn volumes(&self, t: f64, a: f64, molten: f64, free: f64) -> Option<[f64; 3]> {
        if a <= 0.0 || t >= self.boil {
            return None;
        }
        let (solid, liquid) = (a * (1.0 - molten) * self.v[0], a * self.liquid(t, molten, free) * self.v[1]);
        Some(if self.soft_at(t) { [solid, liquid, 0.0] } else { [0.0, liquid, solid] })
    }
    /// Its liquid share in ground at `t` K where the share `molten` of it is molten and the minerals of growth stay
    /// dissolved by the share `free` (`State::dissolved`): none at or over its boiling point; of a mineral only what
    /// stays dissolved, the rest held on the exchange sites, which neither moves, nor fills, nor takes room (laws.md 4).
    #[inline]
    pub(in crate::flow) fn liquid(&self, t: f64, molten: f64, free: f64) -> f64 {
        if t >= self.boil {
            0.0
        } else if self.mineral {
            molten * free
        } else {
            molten
        }
    }
    /// The volume a mol of it takes in ground at `t` K (as `liquid`), m³: its liquid share at its liquid's molar volume,
    /// what is not molten at its solid's; none as a gas, nor what the exchange sites hold.
    #[inline]
    pub(in crate::flow) fn volume(&self, t: f64, molten: f64, free: f64) -> f64 {
        let l = self.liquid(t, molten, free);
        if t >= self.boil {
            0.0
        } else {
            (1.0 - molten) * self.v[0] + l * self.v[1]
        }
    }
}
