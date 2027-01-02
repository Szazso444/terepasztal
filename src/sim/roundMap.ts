/**
 * A tile key -> value map that is emptied and filled again every tick, and allocates nothing doing
 * it: `Map.clear` drops its table, to be grown again from nothing. Here `clear` only starts a new
 * round; an entry counts while it was set in the round running. Entries are never dropped, so it
 * suits keys from a bounded set (tiles).
 */
export class RoundMap<V> {
  private readonly at = new Map<number, { round: number; value: V }>();
  /** the keys set this round, in the order first set: the first `size` of the array */
  private readonly used: number[] = [];
  private size = 0;
  private round = 0;

  clear() {
    this.round++;
    this.size = 0;
  }
  get(key: number): V | undefined {
    const e = this.at.get(key);
    return e && e.round === this.round ? e.value : undefined;
  }
  has(key: number): boolean {
    return this.at.get(key)?.round === this.round;
  }
  set(key: number, value: V) {
    const e = this.at.get(key);
    if (!e) this.at.set(key, { round: this.round, value });
    else {
      e.value = value;
      if (e.round === this.round) return;
      e.round = this.round;
    }
    this.used[this.size++] = key;
  }
  /** The keys as a `Map` would list them after the same `clear` and `set` calls. */
  *keys(): IterableIterator<number> {
    for (let i = 0; i < this.size; i++) yield this.used[i];
  }
}
