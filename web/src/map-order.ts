// Support work that can run is ordered by its effect on the view. Waiting work eventually takes a turn.
export type JobKind = 'plate' | 'beat' | 'ground' | 'detail' | 'animals' | 'readback';
export interface Candidate { kind: JobKind; priority: number }

/** Support admissions a candidate can wait before it outranks fresh candidates. */
const WAIT_JOBS = 6;

export class SupportOrder {
  private readonly waits = new Map<JobKind, number>();

  /** Try each candidate in order until one runs. Some are waiting for an asset or a free plate slot. */
  send<T>(candidates: Candidate[], run: (kind: JobKind) => T | null): T | null {
    for (const kind of this.waits.keys()) if (!candidates.some(c => c.kind === kind)) this.waits.delete(kind);
    const age = (kind: JobKind): number => {
      const waited = this.waits.get(kind) ?? 0;
      return waited >= WAIT_JOBS ? waited : 0;
    };
    candidates.sort((a, b) => age(b.kind) - age(a.kind) || a.priority - b.priority);
    for (const c of candidates) {
      const job = run(c.kind);
      if (!job) continue;
      for (const { kind } of candidates) this.waits.set(kind, kind === c.kind ? 0 : (this.waits.get(kind) ?? 0) + 1);
      return job;
    }
    return null;
  }

  clear(): void { this.waits.clear(); }
}
