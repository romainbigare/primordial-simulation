//! The live world's edits (god mode, handover.md 11): what the page's tools read of a place, the brush and its
//! strokes, their settling and undo (the preview of the ground they moved: `shown`).

mod stroke;
mod reads;
mod make;
mod settle;

pub(crate) use stroke::Stroke;
pub(crate) use make::{stroke, made, moved_ground};
use make::{shape, impact, lake, burn, keep_planting, keep_raining};

