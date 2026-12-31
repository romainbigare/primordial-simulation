import sys,os
os.chdir(sys.argv[1])
def sub(p,o,n,c=1):
    s=open(p).read(); assert s.count(o)==c,(p,o,s.count(o)); open(p,'w').write(s.replace(o,n))
open('core/src/tmp.rs','a').write('''
/// The body matter beyond what the stores have room for goes to the young, as the fuel does.
pub fn over_to_young() -> bool {
    static ON: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ON.get_or_init(|| std::env::var("OVER").is_ok())
}
''')
g='core/src/fauna/grow.rs'
sub(g,"    /// Builds at most `upto` kg of living mass into the part","""    /// Of the matter kept, what the room `room` (mol of fuel) of the stores cannot take goes to the young.
    pub(crate) fn spare_kept(&self, pot: &mut Pot, room: f64) {
        if crate::tmp::over_to_young() {
            // A mol of body matter holds as much energy as this many of fuel (no less than what it stores).
            let takes = room * self.gut.fuel() / self.gut.matter().max(1e-300);
            let over = (pot.kept - takes).max(0.0);
            pot.kept -= over;
            pot.matter += over;
        }
    }
    pub(crate) fn room(&self, m: &Members) -> f64 {
        (m.most_stored(self.kind.rates.store_most, &self.mm) - m.mol[STORE]).max(0.0)
    }

    /// Builds at most `upto` kg of living mass into the part""")
sub(g,"    let mut wanted = growth.wants(young, bodies.1);\n","    let room = growth.room(adults) + growth.room(young);\n    growth.spare_kept(&mut pot, room);\n    let mut wanted = growth.wants(young, bodies.1);\n")
b='core/src/body/grow.rs'
sub(b,"    let mut wanted: f64 =","    let room = growth.room(&g.adults) + g.young.iter().map(|y| growth.room(&y.held)).sum::<f64>();\n    growth.spare_kept(&mut pot, room);\n    let mut wanted: f64 =")
