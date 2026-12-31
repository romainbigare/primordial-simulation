
/// Probe: what `note` keeps of a plan.
fn note(w: &World, p: &Parts, tables: &Tables, (own, g): (usize, &Situated), (visits, plan, body): (&[Visit], &Plan, &Body), who: Goers) {
    let walk: f64 = visits.iter().map(|v| v.share * 2.0 * v.metres / body.speed).sum::<f64>() + plan.walked / body.speed / who.days;
    let mut row = [walk, visits.len() as f64, 0.0, 0.0, 0.0, 0.0];
    if crate::tmp::DIAG.load(std::sync::atomic::Ordering::Relaxed) {
        let go = Goers { hours: who.hours * plan.work, ..who };
        let planned = |x: usize| {
            trips(w, p, tables, tables.ways(w, x), go);
            crate::tmp::LAST.get()
        };
        row[2] = planned(own);
        row[3] = fauna::within(w, own, &g.genes).into_iter().filter(|&x| contract::land(w, x) > 0.0).map(planned).fold(0.0, f64::max);
        row[4] = tables.ways(w, own).iter().map(|x| planned(x.0 as usize)).fold(0.0, f64::max);
        let intake = Intake { hours: w.cfg.phys.situated_busy * DAY, ..Default::default() };
        row[5] = needs(w, g, &Given { intake, cell: 0, t: contract::place(w, own).t, remains: 0.0, lying: 0.0 }).burn;
    }
    crate::tmp::PLAN.lock().unwrap().get_or_insert_default().insert(g.id, row);
}

/// Probe: what one record brings to the joint plan.
#[derive(Clone, Copy)]
struct Setup {
    plan_walked: f64,
    to: Option<[f64; 2]>,
    most: f64,
    theirs: f64,
    who: Goers,
    body: Body,
}

/// Probe: the parts pass for all records at once, each round every record's best trip given what all took before.
fn rounds(w: &World, p: &Parts, tables: &Tables, records: &[(usize, &Situated)], setups: &[Option<Setup>], work: &[f64]) -> Vec<(Vec<Visit>, f64)> {
    use std::collections::BTreeMap;
    let mut left: BTreeMap<u32, Vec<f64>> = BTreeMap::new();
    let mut gets: BTreeMap<(usize, u32), fauna::Lone> = BTreeMap::new();
    let mut out: Vec<(Vec<Visit>, f64)> = records.iter().map(|_| (Vec::new(), 0.0)).collect();
    let gut = Gut::of(&w.chem, p, &w.cfg.phys);
    for _ in 0..super::trips::PARTS {
        let picks = crate::par::map_n(records.len(), crate::par::UNCOUNTED, |k| {
            let s = setups[k].as_ref()?;
            let day = |c: u32| {
                let there = tables.there(w, p, s.who.kind, c as usize);
                (&there.body, gets.get(&(s.who.kind, c)).map_or(there.gets.e, |x| x.e))
            };
            super::trips::best(tables.ways(w, records[k].0), day, (s.who.hours * work[k], s.who.most))
        });
        // The takes of the round, by cell, in the order of the records.
        let mut took: BTreeMap<u32, Vec<f64>> = BTreeMap::new();
        for (k, pick) in picks.iter().enumerate() {
            let (Some(s), Some((c, metres, t))) = (setups[k].as_ref(), pick) else { continue };
            let there = tables.there(w, p, s.who.kind, *c as usize);
            let now = gets.get(&(s.who.kind, *c)).unwrap_or(&there.gets);
            let parts = super::trips::PARTS as f64;
            out[k].1 += now.matter * t.eat / parts;
            let time = t.eat * s.who.adults * s.who.days / parts;
            let sum = took.entry(*c).or_insert_with(|| vec![0.0; now.take.len()]);
            sum.iter_mut().zip(&now.take).for_each(|(a, rate)| *a += rate * time);
            let (share, hours) = (1.0 / parts, s.who.hours * work[k]);
            let visits = &mut out[k].0;
            match visits.binary_search_by_key(c, |v| v.cell) {
                Ok(j) => visits[j].share += share,
                Err(j) => visits.insert(j, Visit { cell: *c, share, metres: *metres, left: (hours - t.walk).min(DAY) }),
            }
        }
        for (c, sum) in took {
            let rest = left.entry(c).or_insert_with(|| vec![1.0; sum.len()]);
            for (l, kg) in sum.iter().enumerate() {
                let stock = fauna::layer_kg(w, c as usize, l);
                if stock > 0.0 {
                    rest[l] = (rest[l] - kg / stock).max(0.0);
                }
            }
            let mut kinds: Vec<usize> = setups.iter().flatten().map(|s| s.who.kind).collect();
            kinds.sort_unstable();
            kinds.dedup();
            for kind in kinds {
                let there = tables.there(w, p, kind, c as usize);
                gets.insert((kind, c), fauna::lone(w, c as usize, &gut, &there.body, &left[&c]));
            }
        }
    }
    out
}

/// Probe: the plans of all records with one shared table of what is left.
fn joint(w: &World, p: &Parts, tables: &Tables, records: &[(usize, &Situated)]) -> Vec<(Plan, Vec<Visitor>)> {
    let days = w.cfg.calendar().month as f64 / DAY;
    let setups: Vec<Option<Setup>> = crate::par::map_n(records.len(), crate::par::UNCOUNTED, |k| {
        let (own, g) = records[k];
        if g.adults.n <= 0.0 {
            return None;
        }
        let (most, theirs) = usable(w, g, contract::place(w, own).t);
        let kind = tables.kind(g);
        let body = tables.there(w, p, kind, own).body;
        let (walked, to) = moved(w, p, tables, (own, g), (most, theirs));
        let hours = (body.busy - walked / body.speed / days).max(0.0);
        let who = Goers { kind, adults: g.adults.n, most, hours, days };
        Some(Setup { plan_walked: walked, to, most, theirs, who, body })
    });
    let mut work = vec![1.0; records.len()];
    let mut out = rounds(w, p, tables, records, &setups, &work);
    for k in 0..records.len() {
        if let Some(s) = &setups[k] {
            work[k] = liquid(w, p, (records[k].1, records[k].0), out[k].1, s.theirs).0;
        }
    }
    if work.iter().any(|&x| x < 1.0) {
        out = rounds(w, p, tables, records, &setups, &work);
    }
    out.into_iter()
        .enumerate()
        .map(|(k, (visits, _))| {
            let (own, g) = records[k];
            let mut plan = Plan { id: g.id, own, work: work[k], visits: Vec::new(), walked: 0.0, to: None };
            let Some(s) = &setups[k] else { return (plan, Vec::new()) };
            (plan.walked, plan.to) = (s.plan_walked, s.to);
            let coming = visits
                .iter()
                .map(|v| {
                    let there = adult(w, p, g, v.cell as usize);
                    let body = Body { n: g.adults.n * v.share, busy: v.left, ..there };
                    Visitor { id: g.id, body, most: s.most, share: v.share }
                })
                .collect();
            note(w, p, tables, (own, g), (&visits, &plan, &s.body), s.who);
            plan.visits = visits;
            (plan, coming)
        })
        .collect()
}
