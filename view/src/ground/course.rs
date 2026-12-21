//! A downstream camera course on the ground's own channel lines and sample links.
use super::Ground;
use pcore::space::network::NONE;

/// Greatest displacement of an outlet from its requested place, in map squares.
const OUTLET_REACH_SQ: f64 = 1.0;
/// Largest omitted bend, m, and the tolerated join error of two channel pieces, m.
const COURSE_TOLERANCE_M: f64 = 0.5;
const JOIN_TOLERANCE_M: f64 = 0.1;
/// Distinct points closer than this, m, do not add to the course.
const MIN_STEP_M: f64 = 0.01;

type Point = [f64; 2];

/// Trim a drawn piece at the projection of its sample centre.
pub(super) fn trim(points: &[Point], centre: Point, start: bool) -> Vec<Point> {
    if points.len() < 2 {
        return points.to_vec();
    }
    let (mut best, mut index, mut foot) = (f64::INFINITY, 1, points[0]);
    for i in 1..points.len() {
        let (a, b) = (points[i - 1], points[i]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let t = (((centre[0] - a[0]) * dx + (centre[1] - a[1]) * dy) / (dx * dx + dy * dy).max(1e-9)).clamp(0.0, 1.0);
        let p = [a[0] + t * dx, a[1] + t * dy];
        let d = (p[0] - centre[0]).hypot(p[1] - centre[1]);
        if d < best {
            best = d;
            index = i;
            foot = p;
        }
    }
    if start {
        std::iter::once(foot).chain(points[index..].iter().copied()).collect()
    } else {
        points[..index].iter().copied().chain(std::iter::once(foot)).collect()
    }
}

impl Ground {
    /// Follow the nearest inland outlet to open low water, on the very lines the ground draws.
    /// Coordinates are map squares east and south, followed by distance in metres.
    pub fn channel_course(&self, at: Point) -> Result<Vec<[f64; 3]>, &'static str> {
        if !at.iter().all(|x| x.is_finite()) {
            return Err("invalid outlet");
        }
        let s = &self.samples;
        let centre = |k: usize| {
            [
                (k % s.across) as f64 * self.map.w as f64 / s.across as f64 + 0.5 * self.map.w as f64 / s.across as f64,
                (k / s.across) as f64 * self.map.h as f64 / s.down as f64 + 0.5 * self.map.h as f64 / s.down as f64,
            ]
        };
        let distance = |a: Point, b: Point| (a[0] - b[0]).hypot(a[1] - b[1]);
        let (pond, outlet) = s
            .ponds
            .iter()
            .enumerate()
            .filter(|(_, p)| p.level.is_finite() && p.pass != NONE && (p.pass as usize) < s.h.len())
            .map(|(q, p)| (q, p.pass as usize))
            .min_by(|a, b| distance(centre(a.1), at).total_cmp(&distance(centre(b.1), at)))
            .filter(|(_, k)| distance(centre(*k), at) <= OUTLET_REACH_SQ)
            .ok_or("no nearby outlet")?;
        if !self.shore.at_pass(s, pond) {
            return Err("the lake does not reach its outlet");
        }
        let (mut k, mut samples) = (outlet, Vec::new());
        let mut open = false;
        for _ in 0..s.h.len() {
            if k >= s.h.len() {
                break;
            }
            samples.push(k);
            if s.h[k] < 0.0 && s.ponds.get(s.pond[k] as usize).is_some_and(|p| p.pass == NONE) {
                open = true;
                break;
            }
            if s.to[k] == NONE {
                break;
            }
            k = s.to[k] as usize;
        }
        if !open || samples.len() < 2 {
            return Err("outlet does not reach open water");
        }
        let mut course: Vec<[f64; 3]> = Vec::new();
        let mut travelled = 0.0;
        for (i, &sample) in samples.iter().enumerate() {
            let mut points = self.channel_points(sample, COURSE_TOLERANCE_M);
            if points.is_empty() {
                return Err("channel is not drawn");
            }
            if i == 0 {
                points = trim(&points, centre(sample), true);
            }
            if i + 1 == samples.len() {
                points = trim(&points, centre(sample), false);
            }
            if let (Some(last), Some(first)) = (course.last(), points.first()) {
                if distance([last[0], last[1]], *first) * self.map.side > JOIN_TOLERANCE_M {
                    return Err("channel pieces do not meet");
                }
            }
            for point in points.into_iter().skip(usize::from(!course.is_empty())) {
                if let Some(last) = course.last() {
                    let step = distance([last[0], last[1]], point) * self.map.side;
                    if step < MIN_STEP_M {
                        continue;
                    }
                    travelled += step;
                }
                course.push([point[0], point[1], travelled]);
            }
        }
        if course.len() < 2 {
            Err("channel is too short")
        } else {
            Ok(course)
        }
    }
}
