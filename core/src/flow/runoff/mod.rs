//! The liquid that may run off goes down the terrain's network to the bodies of standing liquid in one pass a month
//! (laws.md 1.2): each cell sends what stands over its pores and over what its parts of the bodies hold down the
//! samples' ways from its samples to the bodies they reach (`bodies::Bodies::ways`);
//! the bodies, each before the body its pass leads to, stand at one level, and what one holds over its pass runs on to
//! the next (`basin::share_out`); what each sample passes on is summed down the samples' ways (`discharge`), and the
//! head it loses there picks up a load and does work on the bed (`load`). Every move goes from the cell it leaves to the cell it lands
//! in, with its heat, and its potential energy is booked from where it leaves (`potential::apply`).

use super::basin::{movable, share_out};
use super::bodies::Bodies;

mod carriage;
mod edge;
mod flux;
mod load;
mod moves;
mod pass;
mod pick;
mod seep;
mod send;
mod stand;
use super::{
    curve::Part,
    level::{level_with, Level},
    scratch::Holding,
};
use super::{
    drain::{liquid_heat, to_channels, OffLand},
    follow,
    land::standing,
    parts::{liquid_movable, pores_first, under_liquid},
    potential::apply,
    year_weight, Scratch,
};
use crate::{
    space::{network::NONE, wear::STAND_M},
    store::{Boundary, Class},
    World,
};
pub(super) use carriage::Carriage;
pub(super) use carriage::CLASS_COUNT;
use edge::come_in;
use flux::{discharge, follow_flux};
pub(super) use load::mix;
pub(super) use load::Pools;
pub(super) use moves::book_solids;
use moves::{book_all, gains, Crossings, Held};
use pass::sheet_kept;
pub(super) use pass::surface;
pub use pass::SHEET_LOAD_G;
pub(super) use pick::{land_t, loose_share};
pub(super) use seep::{find as find_seeps, Loser};
use seep::{lose, Seeps};
use send::send;
use stand::{soaks, stand, Ground};
