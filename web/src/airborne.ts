// Things of a stroke that are in the air and land at a time of their own (the meteors of the shower, the boot of a stomp, the
// bodies a flick throws): the one place that says when each lands, whether any is still up, and what lands at once when the
// stroke is settled. What a landing does is its owner's (`land`): it is called once, with the time the thing was due.

export class Airborne<T> {
  private air: { item: T; dueS: number }[] = [];

  /** `item` is in the air and lands at `dueS` (s). */
  launch(item: T, dueS: number): void { this.air.push({ item, dueS }); }

  /** Whether anything is still in the air. */
  inAir(): boolean { return this.air.length > 0; }

  /** What was due by `nowS` (s) lands, in the order it was launched, each with its own due time. */
  tick(nowS: number, land: (item: T, atS: number) => void): void {
    const due = this.air.filter(a => nowS >= a.dueS);
    if (due.length === 0) return;
    this.air = this.air.filter(a => nowS < a.dueS);
    for (const a of due) land(a.item, a.dueS);
  }

  /** Everything in the air lands now (`nowS`), in the order it was launched. */
  flush(nowS: number, land: (item: T, atS: number) => void): void {
    for (const a of this.air.splice(0)) land(a.item, nowS);
  }

  /** Nothing is in the air any more (the world was replaced). */
  clear(): void { this.air = []; }
}
