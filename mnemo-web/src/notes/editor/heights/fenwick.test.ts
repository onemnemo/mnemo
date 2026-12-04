import { describe, expect, it } from 'vitest';
import { Fenwick } from './fenwick';

describe('Fenwick', () => {
  const values = [10, 20.5, 5, 0.25, 30];

  it('gives prefix sums for every count', () => {
    const tree = new Fenwick(values);
    let sum = 0;
    for (let i = 0; i <= values.length; i += 1) {
      expect(tree.prefix(i)).toBeCloseTo(sum, 9);
      sum += values[i] ?? 0;
    }
    expect(tree.total()).toBeCloseTo(65.75, 9);
  });

  it('follows a point update', () => {
    const tree = new Fenwick(values);
    tree.set(2, 15);
    expect(tree.prefix(3)).toBeCloseTo(45.5, 9);
    expect(tree.total()).toBeCloseTo(75.75, 9);
    expect(tree.get(2)).toBe(15);
  });

  it('finds the value that contains an offset', () => {
    const tree = new Fenwick(values);
    expect(tree.indexAt(0)).toBe(0);
    expect(tree.indexAt(9.99)).toBe(0);
    expect(tree.indexAt(10)).toBe(1);
    expect(tree.indexAt(30.5)).toBe(2);
    expect(tree.indexAt(35.5)).toBe(3);
    expect(tree.indexAt(1000)).toBe(4);
  });

  it('agrees with a linear scan on a large array', () => {
    const big = Array.from({ length: 4000 }, (_, i) => 20 + (i % 13) * 1.7);
    const tree = new Fenwick(big);
    for (const offset of [0, 1, 777.7, 40000, 99999]) {
      let sum = 0;
      let expected = big.length - 1;
      for (let i = 0; i < big.length; i += 1) {
        if (sum + big[i] > offset) {
          expected = i;
          break;
        }
        sum += big[i];
      }
      expect(tree.indexAt(offset)).toBe(expected);
    }
  });

  it('handles an empty tree', () => {
    const tree = new Fenwick([]);
    expect(tree.total()).toBe(0);
    expect(tree.indexAt(5)).toBe(0);
  });
});
