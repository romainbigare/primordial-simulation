//! One sleep and wake for every node (laws.md 0): a calm node's own process sleeps until an alarm, or until one of its
//! amounts has grown by more than `Config::wake_share` of what it held when it fell asleep (`watch`); when due, its law
//! brings it up to date for all the time since (`since`) in one span, a node woken by a gain with what it held while
//! it slept (`held`) up to the gain's step. A long integration is exact for a calm node, and
//! what moves between nodes never sleeps. Saved, so a resumed run sleeps the same.

use crate::store::Class;
use serde::{Deserialize, Serialize};

/// The classes whose nodes run a process of their own, and so may sleep: those before `Class::Boundary`.
const RUN: usize = Class::Boundary as usize;

/// The alarms of the nodes of one class, by index.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Alarms {
    /// Its alarm time, s (`u64::MAX`: no alarm; at or before the time now: due, or running)
    alarm: Vec<u64>,
    /// The time its law last brought it up to date, s
    since: Vec<u64>,
    /// Whether it sleeps (not while it runs)
    asleep: Vec<bool>,
    /// How many of the nodes sleep
    count: usize,
    /// What each node held when it last fell asleep, `[k * len + index]` (`keep`)
    held: Vec<f64>,
}

/// The alarms of the nodes, and when each was last brought up to date, per class that runs (`RUN`).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Sleep([Alarms; RUN]);

impl Sleep {
    /// The alarms of `class`. Panics for a class that runs no process (a boundary node, a part).
    fn of(&mut self, class: Class) -> &mut Alarms {
        assert!((class as usize) < RUN, "a node of {class:?} runs no process, so it never sleeps");
        &mut self.0[class as usize]
    }

    /// Node `i` of `class`, brought up to date at `now`, sleeps until `until` (s; `u64::MAX`: until a gain wakes it).
    pub fn sleep(&mut self, class: Class, i: usize, now: u64, until: u64) {
        let a = self.of(class);
        if i >= a.alarm.len() {
            a.alarm.resize(i + 1, u64::MAX);
            a.since.resize(i + 1, 0);
            a.asleep.resize(i + 1, false);
        }
        if !a.asleep[i] {
            a.count += 1;
        }
        (a.alarm[i], a.since[i], a.asleep[i]) = (until, now, true);
    }

    /// Node `i` of `class` is due at `now` if it sleeps until later (nothing if it is not asleep).
    pub fn wake(&mut self, class: Class, i: usize, now: u64) {
        let a = self.of(class);
        if a.asleep.get(i) == Some(&true) && a.alarm[i] > now {
            a.alarm[i] = now;
        }
    }

    /// The alarms of the nodes of the ground cells (`classes`) after a cut: each part takes its old cell's (`parent`
    /// of each new one) and, where that slept, is due at `now`, so it brings what it holds now up to date for the time
    /// since its old cell's last (`amounts` of each class: what it sleeps holding).
    pub(crate) fn recell<'a>(&mut self, parent: &[usize], classes: &[Class], now: u64, amounts: impl Fn(Class) -> &'a [f64]) {
        for &class in classes {
            let a = self.of(class);
            if a.alarm.is_empty() {
                continue;
            }
            let old = std::mem::take(a);
            let len = old.alarm.len();
            let asleep: Vec<bool> = parent.iter().map(|&i| i < len && old.asleep[i]).collect();
            let alarm = |(&i, &s): (&usize, &bool)| if s { now } else { old.alarm.get(i).copied().unwrap_or(u64::MAX) };
            a.alarm = parent.iter().zip(&asleep).map(alarm).collect();
            a.since = parent.iter().map(|&i| old.since.get(i).copied().unwrap_or(0)).collect();
            a.count = asleep.iter().filter(|&&s| s).count();
            a.asleep = asleep;
            if !old.held.is_empty() {
                a.held = amounts(class).to_vec();
            }
        }
    }

    /// The nodes of `class` due at `now`, in the order of their indices; their law puts each back to sleep.
    pub fn due(&mut self, class: Class, now: u64) -> Vec<usize> {
        let a = self.of(class);
        let due: Vec<usize> = (0..a.alarm.len()).filter(|&i| a.asleep[i] && a.alarm[i] <= now).collect();
        due.iter().for_each(|&i| a.asleep[i] = false);
        a.count -= due.len();
        due
    }

    /// Node `i` of `class` falls asleep holding what it holds (`amounts`, `[k * len + i]`), which `watch` reads against.
    pub fn keep(&mut self, class: Class, i: usize, len: usize, amounts: &[f64]) {
        let held = &mut self.of(class).held;
        held.resize(amounts.len(), 0.0);
        held[i..].iter_mut().step_by(len).zip(amounts[i..].iter().step_by(len)).for_each(|(h, &a)| *h = a);
    }

    /// Wakes each sleeping node of `class` one of whose amounts has grown by more than `share` of what it held when it
    /// fell asleep (`gained`), so many small gains wake it as one large gain would.
    pub fn watch(&mut self, class: Class, len: usize, amounts: &[f64], share: f64, now: u64) {
        if self.none(class) {
            return;
        }
        let mut grew = vec![false; len];
        for (now_k, then_k) in amounts.chunks(len).zip(self.of(class).held.chunks(len)) {
            grew.iter_mut().zip(now_k.iter().zip(then_k)).for_each(|(g, (&a, &h))| *g |= gained(a, h, share));
        }
        (0..len).filter(|&i| grew[i]).for_each(|i| self.wake(class, i, now));
    }

    /// Whether node `i` of `class` (of `len`) holds, of `amounts` (`[k * len + i]`), more than `share` above what it
    /// held when it fell asleep of some substance (`gained`): what wakes it before its alarm (`watch`).
    pub fn grew(&self, class: Class, i: usize, len: usize, amounts: &[f64], share: f64) -> bool {
        let held = &self.0[class as usize].held;
        (i..held.len()).step_by(len).any(|x| gained(amounts[x], held[x], share))
    }

    /// What the nodes of `class` held when each last fell asleep, `[k * len + i]` (`keep`).
    pub fn held(&self, class: Class) -> &[f64] {
        &self.0[class as usize].held
    }

    /// Node `i` of `class`, due, was brought up to date at `now` (its law runs on from there).
    pub fn brought_up(&mut self, class: Class, i: usize, now: u64) {
        self.of(class).since[i] = now;
    }

    /// Whether no node of `class` sleeps: its law has not run yet (after a run, it puts every node it ran back to sleep).
    pub fn none(&self, class: Class) -> bool {
        self.0.get(class as usize).is_none_or(|a| a.count == 0)
    }

    /// The time node `i` of `class` was last brought up to date, s.
    pub fn since(&self, class: Class, i: usize) -> u64 {
        self.0[class as usize].since[i]
    }
}

/// Whether an amount `now` has grown by more than `share` of what it was, `then`.
fn gained(now: f64, then: f64, share: f64) -> bool {
    now - then > share * then.max(0.0)
}
