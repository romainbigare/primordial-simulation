// A small reload tail. The first interrupted tail stays available until it is cleared.
const KEY = 'emergent-debug-journal-v1';
/** Maximum number of ordinary events in each tail. */
const MAX_EVENTS = 32;
/** Maximum number of render events in each tail. */
const MAX_RENDER_EVENTS = 8;
/** Maximum JSON characters in a sample. */
const MAX_SAMPLE = 1024;
/** Maximum characters in a build or event kind. */
const MAX_NAME = 128;
/** Maximum characters read from storage. */
const MAX_STORED = 150000;

type Entry = { time: number; kind: string; sample: object };
type Tail = { build: string; events: Entry[]; clean?: boolean };
type Journal = { version: 1; previous: Tail | null; active: Tail | null };

function storage(): Storage | null {
  for (const name of ['sessionStorage', 'localStorage'] as const) {
    try {
      const store = globalThis[name];
      const probe = `${KEY}-probe`;
      store.setItem(probe, '1');
      store.removeItem(probe);
      return store;
    } catch { /* Storage can be disabled, including on property access. */ }
  }
  return null;
}

function validTail(value: unknown): value is Tail {
  if (!value || typeof value !== 'object') return false;
  const tail = value as Tail;
  if (typeof tail.build !== 'string' || tail.build.length > MAX_NAME || !Array.isArray(tail.events) || tail.events.length === 0 || tail.events.length > MAX_EVENTS + MAX_RENDER_EVENTS) return false;
  if (tail.clean !== undefined && typeof tail.clean !== 'boolean') return false;
  const renderCount = tail.events.filter(event => event?.kind === 'render').length;
  if (renderCount > MAX_RENDER_EVENTS || tail.events.length - renderCount > MAX_EVENTS) return false;
  return tail.events.every(event => {
    if (!event || typeof event !== 'object' || !Number.isFinite(event.time) || typeof event.kind !== 'string' || event.kind.length > MAX_NAME || !event.sample || typeof event.sample !== 'object' || Array.isArray(event.sample)) return false;
    return JSON.stringify(event.sample).length <= MAX_SAMPLE;
  });
}

function read(store: Storage | null): Journal {
  const empty: Journal = { version: 1, previous: null, active: null };
  try {
    const raw = store?.getItem(KEY);
    if (!raw || raw.length > MAX_STORED) return empty;
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object') return empty;
    const journal = data as Journal;
    if (journal.version !== 1 || (journal.previous !== null && !validTail(journal.previous)) || (journal.active !== null && !validTail(journal.active))) return empty;
    return journal;
  } catch { return empty; }
}

function clean(tail: Tail): boolean {
  const kind = tail.events.at(-1)?.kind;
  return tail.clean ?? (kind === 'pagehide' || kind === 'stop');
}

export class DebugJournal {
  private store = storage();
  private journal: Journal;
  private build: string;

  constructor(build: string) {
    this.build = build.slice(0, MAX_NAME);
    const saved = read(this.store);
    this.journal = { version: 1, previous: saved.previous ?? (saved.active && !clean(saved.active) ? saved.active : null), active: null };
    this.save();
  }

  /** Begin a separate tail without disturbing an interrupted one awaiting recovery. */
  fresh(): void { this.journal.active = null; }

  record(kind: string, sample: object): void {
    let safeSample: object = { omitted: true };
    let validSample = false;
    try {
      const json = JSON.stringify(sample);
      if (json && json.length <= MAX_SAMPLE) {
        const value: unknown = JSON.parse(json);
        if (value && typeof value === 'object' && !Array.isArray(value)) { safeSample = value; validSample = true; }
      }
    } catch { /* Unserializable samples do not stop the journal. */ }
    const tail = this.journal.active ??= { build: this.build, events: [] };
    const eventKind = kind.slice(0, MAX_NAME);
    const render = eventKind === 'render';
    const limit = render ? MAX_RENDER_EVENTS : MAX_EVENTS;
    const matching = tail.events.filter(event => (event.kind === 'render') === render);
    if (!validSample && matching.length >= limit) {
      tail.clean = eventKind === 'pagehide' || eventKind === 'stop';
      this.save();
      return;
    }
    delete tail.clean;
    tail.events.push({ time: Date.now(), kind: eventKind, sample: safeSample });
    if (matching.length >= limit) tail.events.splice(tail.events.indexOf(matching[0]), 1);
    this.save();
  }

  previous(): unknown {
    // Keep callers from changing the retained evidence.
    return this.journal.previous ? JSON.parse(JSON.stringify(this.journal.previous)) : null;
  }

  clearPrevious(): void {
    this.journal.previous = null;
    this.save();
  }

  private save(): void {
    try { this.store?.setItem(KEY, JSON.stringify(this.journal)); }
    catch { /* Quota or storage access can change at any time. */ }
  }
}
