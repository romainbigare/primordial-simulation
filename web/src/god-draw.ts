// What god mode draws over the map (god.ts `draw`): the round brush at its true size, the sight on a phone, the heat
// it holds as a ring that fills (its fire is air-fire.ts's), a lake's water as it is dug, the brush's size beside it,
// and the reason a tool cannot act there.
import type { Projection } from './map-surface';

/** The width of the ring that shows the heat held under the brush, css px. */
const PROGRESS_PX = 5;

/** Subdivide a ground circle at the mesh spacing. Angles and radius stay in the plan. */
function groundArc(ctx: CanvasRenderingContext2D, mesh: Projection | null | undefined, cx: number, y: number, radius: number, start: number, end: number): void {
  if (!mesh) { ctx.arc(cx, y, radius, start, end); return; }
  const steps = Math.max(24, Math.min(512, Math.ceil(radius * (end - start) / 5)));
  for (let i = 0; i <= steps; i++) {
    const a = start + (end - start) * i / steps;
    const x = cx + radius * Math.cos(a), py = mesh.row(x, y + radius * Math.sin(a));
    if (i) ctx.lineTo(x, py); else ctx.moveTo(x, py);
  }
}
/** A dug lake's water fills its ring over this long, ms, as strong as this; then a ripple runs out every this long, ms. */
const FILL_MS = 450, FILL_ALPHA = 0.55, RIPPLE_MS = 1100;
/** The widest line of the box that says why a tool cannot act, css px, and its gap to the brush. */
const LABEL_PX = 220, LABEL_GAP_PX = 10;
/** How strong a planting's trail is drawn (`drawTrail`). */
const TRAIL_ALPHA = 0.35;
const SIGHT_PX = 11, SIGHT_GAP_PX = 4;

/** The brush at (cx, cy), `r` css px: a disc of `ink` (`held`: while a stroke is under way, stronger; `rim`: none,
 * its rim alone), its rim, its centre; the heat it holds (`progress`, 0 to 1; less than 0: none asked) as a ring that
 * fills, glowing hotter as it does (`HEAT_GLOW_PX` blur at the full ring, whitening) and a disc that reddens under it. */
export function drawBrush(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, ink: string, held: boolean, rim: boolean, progress: number, mesh?: Projection | null, y = cy): void {
  ctx.save();
  ctx.beginPath(); groundArc(ctx, mesh, cx, y, r, 0, 2 * Math.PI);
  ctx.globalAlpha = rim ? 0 : held ? 0.3 : 0.15; ctx.fillStyle = ink; ctx.fill();
  if (progress > 0) {
    const p = Math.min(progress, 1), heat = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    heat.addColorStop(0, `rgba(255,${200 - 90 * p},60,${0.5 * p})`); heat.addColorStop(1, `rgba(255,70,10,${0.15 * p})`);
    ctx.globalAlpha = 1; ctx.fillStyle = heat; ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke();
  ctx.lineWidth = 1.5; ctx.strokeStyle = ink; ctx.stroke();
  if (progress > 0) {
    const p = Math.min(progress, 1);
    ctx.lineWidth = PROGRESS_PX * (1 + 0.5 * p); ctx.strokeStyle = `rgb(255,${Math.round(138 + 100 * p * p)},${Math.round(61 + 150 * p * p)})`; ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(255,120,30,.9)'; ctx.shadowBlur = HEAT_GLOW_PX * p;
    ctx.beginPath(); groundArc(ctx, mesh, cx, y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * p); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = ink; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** The brush's heat glows at its ring as wide as this at the full ring, css px (`drawBrush`). */
const HEAT_GLOW_PX = 16;

/** The water of a lake dug, at (cx, cy) in a ring of `r` css px, `ms` after the tap: it rises from the centre to the
 * ring over `FILL_MS`, then ripples softly while the world builds its ground (the map shows the lake once its tiles
 * come). */
export function drawFill(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, ink: string, ms: number, mesh?: Projection | null): void {
  const t = Math.min(ms / FILL_MS, 1), grown = r * (1 - (1 - t) ** 3);
  ctx.save();
  ctx.beginPath(); groundArc(ctx, mesh, cx, cy, grown, 0, 2 * Math.PI);
  ctx.globalAlpha = FILL_ALPHA; ctx.fillStyle = ink; ctx.fill();
  if (t >= 1) {
    const ripple = (ms / RIPPLE_MS) % 1;
    ctx.globalAlpha = FILL_ALPHA * (1 - ripple); ctx.lineWidth = 2; ctx.strokeStyle = '#fff';
    ctx.beginPath(); groundArc(ctx, mesh, cx, cy, r * ripple, 0, 2 * Math.PI); ctx.stroke();
  }
  ctx.restore();
}

/** The trail of a stroke whose making waits for its end (a planting): a disc of `ink` at each of `at` (css px) of its
 * radius `r` (css px), drawn as one shape, so where they overlap it is no stronger. */
export function drawTrail(ctx: CanvasRenderingContext2D, at: [number, number][], r: number[], ink: string, mesh?: Projection | null): void {
  ctx.save();
  ctx.beginPath();
  at.forEach(([x, y], k) => { if (!mesh) ctx.moveTo(x + r[k], y); groundArc(ctx, mesh, x, y, r[k], 0, 2 * Math.PI); });
  ctx.globalAlpha = TRAIL_ALPHA; ctx.fillStyle = ink; ctx.fill('nonzero');
  ctx.restore();
}

/** The sight at (cx, cy): a small white cross with a dark edge, where the brush acts on a phone. */
/** A ring of radius `r` css px at (cx, cy) in `ink`, edged dark. */
export function drawRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, ink: string): void {
  ctx.save();
  for (const [width, colour] of [[5, 'rgba(0,0,0,.45)'], [2.5, ink]] as const) {
    ctx.lineWidth = width; ctx.strokeStyle = colour;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.stroke();
  }
  ctx.restore();
}

/** The sight's arms reach this far from its centre, from this gap, css px. */
export function drawSight(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  for (const [width, colour] of [[4, 'rgba(0,0,0,.5)'], [2, '#fff']] as const) {
    ctx.lineWidth = width; ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(cx - SIGHT_PX, cy); ctx.lineTo(cx - SIGHT_GAP_PX, cy); ctx.moveTo(cx + SIGHT_GAP_PX, cy); ctx.lineTo(cx + SIGHT_PX, cy);
    ctx.moveTo(cx, cy - SIGHT_PX); ctx.lineTo(cx, cy - SIGHT_GAP_PX); ctx.moveTo(cx, cy + SIGHT_GAP_PX); ctx.lineTo(cx, cy + SIGHT_PX);
    ctx.stroke();
  }
  ctx.restore();
}

/** A tag's pill: its height, the room about its words, and how far it stands under what it names, css px. */
const TAG_PX = 22, TAG_PAD_PX = 16, TAG_GAP_PX = 6, TAG_FONT = '600 12px system-ui, sans-serif';
/** The room a pill of `text` takes across, css px. */
const tagWidth = (ctx: CanvasRenderingContext2D, text: string): number => { ctx.font = TAG_FONT; return ctx.measureText(text).width + TAG_PAD_PX; };

/** The brush's size `text` under the brush at (cx, cy), `r` css px, on a dark pill. */
export function drawSizeTag(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, text: string): void {
  ctx.save();
  const w = tagWidth(ctx, text), h = TAG_PX, x = cx - w / 2, y = cy + r + TAG_GAP_PX;
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, h / 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.fillText(text, cx, y + 15);
  ctx.restore();
}

/** The width of the frame drawn at the view's edge where the brush is wider than the view, css px. */
const WIDE_FRAME_PX = 4;

/** The brush at (cx, cy) whose rim lies wholly out of the view: a frame of `ink` at the view's edge, so it shows the
 * whole view is under it, and a tag under its centre that says so with its size `size` (`drawSizeTag`). */
export function drawWide(ctx: CanvasRenderingContext2D, cx: number, cy: number, ink: string, size: string): void {
  const W = ctx.canvas.clientWidth || ctx.canvas.width, H = ctx.canvas.clientHeight || ctx.canvas.height;
  ctx.save();
  ctx.lineWidth = WIDE_FRAME_PX; ctx.strokeStyle = ink; ctx.globalAlpha = 0.8;
  ctx.strokeRect(WIDE_FRAME_PX / 2, WIDE_FRAME_PX / 2, W - WIDE_FRAME_PX, H - WIDE_FRAME_PX);
  ctx.restore();
  drawSizeTag(ctx, cx, cy, 8, `Brush ${size}: wider than the view`);
}

/** Why a tool cannot act, `text`, in a box over the brush at (cx, cy), `r` css px (under it where there is no room
 * above), its words wrapped at `LABEL_PX`: a finger on the brush does not hide it. */
export function drawReason(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, text: string): void {
  ctx.save();
  ctx.font = '12px system-ui, sans-serif';
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.length - 1;
    if (last >= 0 && ctx.measureText(`${lines[last]} ${word}`).width <= LABEL_PX) lines[last] += ` ${word}`;
    else lines.push(word);
  }
  const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + 16, h = lines.length * 16 + 10;
  const W = ctx.canvas.clientWidth || ctx.canvas.width;
  const bx = Math.min(Math.max(cx - w / 2, 4), W - w - 4), above = cy - r - LABEL_GAP_PX - h, by = above >= 4 ? above : cy + r + LABEL_GAP_PX;
  ctx.fillStyle = 'rgba(35,39,43,.9)';
  ctx.beginPath(); ctx.roundRect(bx, by, w, h, 6); ctx.fill();
  ctx.fillStyle = '#fff';
  lines.forEach((l, k) => ctx.fillText(l, bx + 8, by + 18 + 16 * k));
  ctx.restore();
}

/** The width of an aim's lines, css px, over a dark edge as much wider. */
const AIM_PX = 1.5, AIM_EDGE_PX = 2;
/** The head of an aim's arrow is this long, css px. */
const HEAD_PX = 7;

/** A thin line of `ink` through `points` (css px), edged dark; `dashed`, broken. */
export function drawLine(ctx: CanvasRenderingContext2D, points: [number, number][], ink: string, dashed = false): void {
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = 0.85;
  for (const [width, colour] of [[AIM_PX + AIM_EDGE_PX, 'rgba(0,0,0,.45)'], [AIM_PX, ink]] as const) {
    ctx.lineWidth = width; ctx.strokeStyle = colour; ctx.setLineDash(dashed ? [6, 6] : []);
    ctx.beginPath();
    points.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.restore();
}

/** Where the middle of a pill `w` by `h` css px goes that names the arrow from `tail` to `head` in a view of `W` by `H`:
 * past the tail, beside the arrow's middle on either side or past its head, each brought into the view, the first of
 * these that leaves the arrow clear, so both are read; past the tail where none does. */
export function tagPlace(tail: [number, number], head: [number, number], [w, h]: [number, number], [W, H]: [number, number]): [number, number] {
  const length = Math.hypot(tail[0] - head[0], tail[1] - head[1]) || 1;
  const ux = (tail[0] - head[0]) / length, uy = (tail[1] - head[1]) / length;
  const within = (v: number, half: number, most: number) => Math.min(Math.max(v, half), most - half);
  // The middle of the pill that clears the point `at` the way (x, y), in the view.
  const past = (at: [number, number], x: number, y: number, gap: number): [number, number] => {
    const d = (Math.abs(x) * w + Math.abs(y) * h) / 2 + gap;
    return [within(at[0] + x * d, w / 2, W), within(at[1] + y * d, h / 2, H)];
  };
  const mid: [number, number] = [(tail[0] + head[0]) / 2, (tail[1] + head[1]) / 2];
  const places = [past(tail, ux, uy, TAG_GAP_PX), past(mid, -uy, ux, HEAD_PX + TAG_GAP_PX), past(mid, uy, -ux, HEAD_PX + TAG_GAP_PX), past(head, -ux, -uy, TAG_GAP_PX)];
  // (The arrow's line looked at every few px, its barbs' room about it.)
  const clear = ([x, y]: [number, number]) => Array.from({ length: Math.ceil(length / 2) + 1 }, (_, k) => (k * 2) / length)
    .every(t => Math.abs(tail[0] + (head[0] - tail[0]) * t - x) >= w / 2 + HEAD_PX / 2 || Math.abs(tail[1] + (head[1] - tail[1]) * t - y) >= h / 2 + HEAD_PX / 2);
  return places.find(clear) ?? places[0];
}

/** The tag `text` of the arrow from `tail` to `head` (css px), where `tagPlace` puts it. */
export function drawArrowTag(ctx: CanvasRenderingContext2D, tail: [number, number], head: [number, number], text: string): void {
  const view: [number, number] = [ctx.canvas.clientWidth || ctx.canvas.width, ctx.canvas.clientHeight || ctx.canvas.height];
  const [x, y] = tagPlace(tail, head, [tagWidth(ctx, text), TAG_PX], view);
  drawSizeTag(ctx, x, y - TAG_PX / 2 - TAG_GAP_PX, 0, text);
}

/** An arrow from `from` to `to` (css px) in `ink`. */
export function drawArrow(ctx: CanvasRenderingContext2D, from: [number, number], to: [number, number], ink: string): void {
  const way = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const barb = (turn: number): [number, number] => [to[0] - HEAD_PX * Math.cos(way + turn), to[1] - HEAD_PX * Math.sin(way + turn)];
  drawLine(ctx, [from, to], ink);
  drawLine(ctx, [barb(0.6), to, barb(-0.6)], ink);
}

