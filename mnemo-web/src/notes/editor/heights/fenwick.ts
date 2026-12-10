// Prefix sums over block pitches. Built in O(n), updated and searched in O(log n).
export class Fenwick {
  private tree: Float64Array;
  private values: Float64Array;
  private top: number;

  constructor(values: ArrayLike<number>) {
    const n = values.length;
    this.values = Float64Array.from(values);
    this.tree = new Float64Array(n + 1);
    for (let i = 1; i <= n; i += 1) {
      this.tree[i] += this.values[i - 1];
      const parent = i + (i & -i);
      if (parent <= n) this.tree[parent] += this.tree[i];
    }
    this.top = n === 0 ? 0 : 1 << (31 - Math.clz32(n));
  }

  /** A tree whose values are these with `removed` values at `start` replaced by `inserted`. */
  spliced(start: number, removed: number, inserted: ArrayLike<number>): Fenwick {
    const old = this.values;
    const next = new Float64Array(old.length - removed + inserted.length);
    next.set(old.subarray(0, start));
    next.set(inserted, start);
    next.set(old.subarray(start + removed), start + inserted.length);
    return new Fenwick(next);
  }

  get length(): number {
    return this.values.length;
  }

  get(index: number): number {
    return this.values[index];
  }

  set(index: number, value: number): void {
    const delta = value - this.values[index];
    if (delta === 0) return;
    this.values[index] = value;
    for (let i = index + 1; i < this.tree.length; i += i & -i) this.tree[i] += delta;
  }

  // The sum of the first count values.
  prefix(count: number): number {
    let sum = 0;
    for (let i = Math.min(count, this.values.length); i > 0; i -= i & -i) sum += this.tree[i];
    return sum;
  }

  total(): number {
    return this.prefix(this.values.length);
  }

  // The largest count whose prefix does not exceed the offset, which is the index of the value that contains it.
  indexAt(offset: number): number {
    let position = 0;
    let remaining = offset;
    for (let step = this.top; step > 0; step >>= 1) {
      const next = position + step;
      if (next <= this.values.length && this.tree[next] <= remaining) {
        position = next;
        remaining -= this.tree[next];
      }
    }
    return Math.min(position, Math.max(0, this.values.length - 1));
  }
}
