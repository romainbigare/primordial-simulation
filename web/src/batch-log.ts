// What a slow batch held, for the debug log (debug.ts; an event `slow-batch`): noted as the batch is sent, told once its fence is seen
// more than `SLOW_BATCH_MS` after its frame. No log records, no event (trace.ts).
import { total } from './cost';
import type { Batch } from './map-jobs';
import type { MapState } from './map-state';
import { trace } from './trace';

/** A batch that took longer than this to land is told to the log, ms. */
const SLOW_BATCH_MS = 50;
/** The count of the questions the tools put to the card (trees-query.ts), in cost.ts's books. */
export const TOOL_QUESTIONS = 'tool questions';

/** What is known of a batch as it is sent: the ms from its frame to the send, the questions of the tools sent since the batch before it, the live layers
 * its screen drew, and the version pending then: what it is of and its boxes of squares (null: none). */
export interface BatchNote { submitted: number; questions: number; live: string[]; pending: { of: string; boxes: number[][] | null } | null }

const tenth = (v: number): number => Math.round(10 * v) / 10;
/** The questions counted up to the latest batch sent. */
let counted = 0;

/** The note of the batch sent now: `submitted` ms after its frame, holding the screen or not. */
export function batchNote(st: MapState, submitted: number, screen: boolean): BatchNote {
  const asked = total(TOOL_QUESTIONS), questions = asked - counted, pending = st.versions.pending;
  counted = asked;
  return { submitted, questions, live: screen ? [...st.live.drawn] : [], pending: pending && { of: pending.of, boxes: pending.boxes?.map(b => b.map(tenth)) ?? null } };
}

/** The batch `batch` landed `ms` after its frame: told where that was slow. */
export function slowBatch(batch: Batch, ms: number): void {
  if (ms <= SLOW_BATCH_MS) return;
  const { note } = batch;
  trace('slow-batch', {
    ms: tenth(ms), submitted_ms: tenth(note.submitted), plate_px: batch.drawn, plates_begun: batch.begun, plates_copied: batch.copied, cells: batch.cells,
    ground_tiles: batch.tiles, ground_kb: tenth(batch.groundBytes / 1024), tool_question: note.questions > 0, screen: batch.screen,
    live: note.live, pending: note.pending,
  });
}
