type Kind = 'textures' | 'buffers' | 'shaders' | 'programs' | 'framebuffers' | 'syncs' | 'queries' | 'samplers';
interface Count { live: number; peak: number; created: number; deleted: number; lost: number }
interface Sized extends Count { bytes: number; peakBytes: number }
export interface ResourceStats {
  textures: Sized; buffers: Sized;
  shaders: Count; programs: Count; framebuffers: Count; syncs: Count; queries: Count; samplers: Count;
  bytes: number; peakBytes: number;
}

/** Tracks objects owned by one context without querying the driver. */
export class ResourceTracker {
  private objects: Record<Kind, WeakMap<object, number>> = {
    textures: new WeakMap(), buffers: new WeakMap(), shaders: new WeakMap(), programs: new WeakMap(),
    framebuffers: new WeakMap(), syncs: new WeakMap(), queries: new WeakMap(), samplers: new WeakMap(),
  };
  private stats: ResourceStats = {
    textures: this.sized(), buffers: this.sized(), shaders: this.count(), programs: this.count(),
    framebuffers: this.count(), syncs: this.count(), queries: this.count(), samplers: this.count(), bytes: 0, peakBytes: 0,
  };
  private count(): Count { return { live: 0, peak: 0, created: 0, deleted: 0, lost: 0 }; }
  private sized(): Sized { return { ...this.count(), bytes: 0, peakBytes: 0 }; }

  create(kind: Kind, object: object | null): void {
    if (!object || this.objects[kind].has(object)) return;
    this.objects[kind].set(object, 0);
    const stat = this.stats[kind];
    stat.created++; stat.live++; stat.peak = Math.max(stat.peak, stat.live);
  }
  allocate(kind: 'textures' | 'buffers', object: object | null, bytes: number): void {
    if (!object || !this.objects[kind].has(object)) return;
    const delta = bytes - this.objects[kind].get(object)!;
    if (!delta) return;
    if (delta === 0) return;
    this.objects[kind].set(object, bytes);
    const stat = this.stats[kind];
    stat.bytes += delta; stat.peakBytes = Math.max(stat.peakBytes, stat.bytes);
    this.stats.bytes += delta; this.stats.peakBytes = Math.max(this.stats.peakBytes, this.stats.bytes);
  }
  delete(kind: Kind, object: object | null): void {
    if (!object || !this.objects[kind].has(object)) return;
    if (kind === 'textures' || kind === 'buffers') this.allocate(kind, object, 0);
    this.objects[kind].delete(object);
    const stat = this.stats[kind]; stat.live--; stat.deleted++;
  }
  lose(): void {
    for (const kind of Object.keys(this.objects) as Kind[]) {
      const stat = this.stats[kind]; stat.lost += stat.live; stat.live = 0;
      this.objects[kind] = new WeakMap();
    }
    this.stats.textures.bytes = 0; this.stats.buffers.bytes = 0; this.stats.bytes = 0;
  }
  snapshot(): ResourceStats {
    const s = this.stats;
    return { ...s, textures: { ...s.textures }, buffers: { ...s.buffers }, shaders: { ...s.shaders },
      programs: { ...s.programs }, framebuffers: { ...s.framebuffers }, syncs: { ...s.syncs },
      queries: { ...s.queries }, samplers: { ...s.samplers } };
  }
}
