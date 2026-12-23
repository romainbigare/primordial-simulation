//! The live world's edits (god mode, handover.md 11): what the page's tools read of a place, the brush and its
//! strokes, their settling (a job, `Settling`) and undo (the preview of the ground they moved: `shown`).

mod blow;
mod make;
mod reads;
mod settle;
mod settling;
mod stroke;
mod touched;

use make::{burn, impact, keep_planting, keep_raining, lake, shape};
pub(crate) use make::{made, moved_ground, stroke};
pub(crate) use settling::{Answer, Settling};
pub(crate) use stroke::Stroke;
pub(crate) use touched::touch_rivers;
