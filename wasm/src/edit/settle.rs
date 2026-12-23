//! The settling and the undo of a stroke.

use super::{Answer, Settling};
use crate::work::{self, WORKING};
use crate::{give, with, Live};
use pcore::job::Entry;
use serde_json::json;

/// The relief the world's samples will be built from when its stroke settles (`view::Ground::settled_relief_bytes`),
/// the ground its edits shaped worn first, as settling does (`World::wear_edits`), for the page's ground to be made
/// again while the world settles; nothing (`out_len` 0) where none can be told before.
#[no_mangle]
pub extern "C" fn settled_relief() -> *const u8 {
    let bytes = with(|l| {
        l.world.wear_edits();
        view::Ground::settled_relief_bytes(&l.world).unwrap_or_default()
    });
    give(bytes)
}

/// End the brush's stroke and run at once, with no time on the world's clock, what its edits start that takes no time
/// (`World::settle`), as a job (`Settling`; it answers `{"work": true}`, and its answer comes from `work_answer` when
/// the job ends): the samples built again over the ground it shaped and the liquid settled over them (`ground`
/// true: the page asks for the new version's relief), and the strikes burnt. The answer, as JSON: whether the ground was
/// built again, each cell the flames reached and when, s after its strike (`burnt`: [cell, s] pairs), each cell a flood stands over and its depth, m (`flooded`: [cell, m] pairs), the takers the edits
/// and their flames killed since the last settling (`slain`: of each cell and group of takers one record, `{cell, group, root, members, cause, lies}`:
/// the group's number among a cell's `GROUPS` (its slot's adults from 0, its young from 8: slot = group mod 8), the starting kind
/// of its slot, the members that died, a real count, the cause as a word ("broken": an impact or its blast, "flame", "drowned"), and
/// the place in squares from the map's north-west corner [x, y] where the bodies lie (carried by a flood or a flick), null for the
/// others, whose bodies lie in their cell), the squares whose
/// centre lies in one of those cells (`squares`), of its planting why it placed nothing (`unplanted`: "" where it placed
/// some), of its rain why none fell (`unrained`: "NoLand" where all fell on open liquid; "" where some fell on land, or
/// it had none), the ground it planted, m² (`planted`), and what its roots held last month (`roots`, a share, or null), whether
/// the stroke can be undone (`undo`: one of its edits was made), the open liquid it filled, m² (`filled`; all as
/// `Ended`), and whether the page is to be sent a frame (`frame`: the world changed since the last, `Live::unframed`,
/// or as it settled).
#[no_mangle]
pub extern "C" fn settle() -> *const u8 {
    work::begin(with(|l| Settling::begin(l, Answer::Stroke)));
    give(WORKING.to_string().into_bytes())
}

/// Settle what the edits of the stroke under way start that takes no time (as `settle`), the stroke going on: a fire lit
/// while its event still goes on burns at once. A course under way lives on. Answers `{"work": true}`; the job's answer,
/// as JSON, is `{cells: [], changed: false, preview, frame, burnt, slain, squares}`.
#[no_mangle]
pub extern "C" fn settle_within() -> *const u8 {
    work::begin(with(|l| Settling::begin(l, Answer::Within)));
    give(WORKING.to_string().into_bytes())
}

/// Put the world back as it was before the last stroke of the brush that changed it began, once (one level). Its
/// samples take a new version (`Relief::version`, above every one before, so no version names two grounds), and the
/// page asks for its relief as after a build. The cells' table follows them as a job (`work::follow`; the call answers
/// `{"work": true}`, and its answer comes from `work_answer` when the job ends), then what the stroke moved is moved
/// back ("undone"). Answers, as JSON, whether there was a stroke to undo (`done`).
#[no_mangle]
pub extern "C" fn undo() -> *const u8 {
    let out = with(|l| {
        let Some((mut before, moved, touched)) = l.before.take() else { return json!({"done": false}) };
        l.replaced();
        // (Its samples kept as those of its new version: none are built again.)
        let version = l.world.relief.version + 1;
        before.terrain.rename_built(before.relief.version, version);
        before.relief.version = version;
        l.world = before;
        (l.touched, l.reread) = (touched, true);
        // (A copy holds what Flow built, and not the tables of the map: they are built again.)
        pcore::flow::ensure(&mut l.world);
        l.stroke = None;
        let undone = Entry::stage("undone", move |answer: &mut serde_json::Value, l: &mut Live| {
            // (It moves back what the stroke moved.)
            let last = l.since.last_mut().expect("a version");
            last.moved = last.moved.or(moved);
            *answer = json!({"done": true});
        });
        work::answer(l, vec![work::follow(l), undone])
    });
    give(out.to_string().into_bytes())
}
