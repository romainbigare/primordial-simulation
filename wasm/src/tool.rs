//! The tools of god mode: the one description of each (its code, its name and how the shell works it), told to the page
//! as one message (`tools`). The page's table of codes (`BRUSH` of `web/src/layout.ts`) is written from its names (`view::layout::TOOLS`).
//! What a tool means as edits lives in the core (`World::meteors`, `World::plant_edits`, `World::rain_edits`); the shell
//! keeps strokes and undo only. It lives in the shell, not in the core, because a code is the page's word for a tool,
//! and the core's laws and edits have no tools, only acts (`pcore::edit::Act`).

use crate::give;
use pcore::edit::{Act, Edit, Source};
use serde_json::json;

/// A tool of the brush, by its code (the page's `GodTool.code`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Tool {
    /// Raise or lower the ground (`Act::Ground`)
    Shape = 0,
    /// A lake dug and filled (`Act::Basin`)
    Lake = 1,
    /// A clearing planted with a grown stand when the stroke ends (`World::plant_edits`)
    Plant = 2,
    /// Heat added to the remains (`Act::Heat`), lighting them when the stroke ends
    Burn = 3,
    /// Waves from the open liquid at the coast nearest (`Act::Surge`, `Source::Open`)
    Surge = 4,
    /// A meteor's crater and heat (`World::meteors`)
    Impact = 5,
    /// A deluge fallen when the stroke ends (`Act::Rain`)
    Rain = 6,
    /// Waves from the body of liquid at the place, along its shore (`Act::Surge`, `Source::Ring`)
    RingSurge = 7,
}

/// Every tool, by code.
pub(crate) const ALL: [Tool; 8] =
    [Tool::Shape, Tool::Lake, Tool::Plant, Tool::Burn, Tool::Surge, Tool::Impact, Tool::Rain, Tool::RingSurge];

impl Tool {
    /// The tool of the code `code`; none where there is none.
    pub(crate) fn of(code: u32) -> Option<Tool> {
        ALL.into_iter().find(|t| t.code() == code)
    }

    /// The tool's code.
    pub(crate) fn code(self) -> u32 {
        self as u32
    }

    /// The tool's name, the key of the page's table of codes (`view::layout::TOOLS`, which `ew-shade` writes as `BRUSH`).
    pub(crate) fn name(self) -> &'static str {
        view::layout::TOOLS[self as usize]
    }

    /// Whether the page paints it with the brush (`brush`): all but the waves, which go by their course
    /// (`course_begin`) and the forecast of their run-up (`run_up`).
    pub(crate) fn paints(self) -> bool {
        self.source().is_none()
    }

    /// Where the waves of the tool come ashore from (`Source`); none for a tool that makes none.
    pub(crate) fn source(self) -> Option<Source> {
        match self {
            Tool::Surge => Some(Source::Open),
            Tool::RingSurge => Some(Source::Ring),
            _ => None,
        }
    }

    /// The edit of the flood of the tool at `place` (squares), of radius `radius` m and amount `amount` (a wave's
    /// height, a deluge's depth at its centre, m); none for a tool that floods nothing.
    pub(crate) fn flood_edit(self, place: [f64; 2], radius: f64, amount: f64) -> Option<Edit> {
        let act = match (self, self.source()) {
            (_, Some(source)) => Act::Surge { radius_m: radius, depth_m: amount, source },
            (Tool::Rain, _) => Act::Rain { radius_m: radius, depth_m: amount },
            _ => return None,
        };
        Some(Edit { place, act })
    }
}

/// The tools, as JSON: each its code, its name (`Tool::name`), whether the brush paints it (`Tool::paints`) and whether
/// it makes a flood (`Tool::flood_edit`).
#[no_mangle]
pub extern "C" fn tools() -> *const u8 {
    let list: Vec<_> = ALL
        .iter()
        .map(|t| json!({"code": t.code(), "name": t.name(), "paints": t.paints(), "floods": t.flood_edit([0.0; 2], 1.0, 1.0).is_some()}))
        .collect();
    give(serde_json::Value::Array(list).to_string().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The names of the page's table of codes (`view::layout::TOOLS`) are those of the tools, in the order of their codes.
    #[test]
    fn the_pages_names_are_the_tools() {
        let named: Vec<String> = ALL.iter().map(|t| format!("{t:?}").to_lowercase()).collect();
        let written: Vec<String> = ALL.iter().map(|t| t.name().replace('_', "")).collect();
        assert_eq!(named, written);
        assert_eq!(view::layout::TOOLS.len(), ALL.len());
    }

    /// Every code names one tool.
    #[test]
    fn a_code_names_one_tool() {
        assert!(ALL.iter().all(|&t| Tool::of(t.code()) == Some(t)));
    }
}
