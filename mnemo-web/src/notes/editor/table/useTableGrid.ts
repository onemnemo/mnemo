import { useLayoutEffect, useState } from 'react';

export interface TableGrid {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

const same = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);

export function useTableGrid(frame: HTMLElement, deps: readonly unknown[]): TableGrid {
  const [grid, setGrid] = useState<TableGrid>({ x: [0], y: [0] });

  useLayoutEffect(() => {
    const read = (): void => {
      const rows = Array.from(frame.querySelectorAll<HTMLElement>('[data-table-row]'));
      if (rows.length === 0) return;

      const firstCells = Array.from(rows[0].querySelectorAll<HTMLElement>('[data-table-cell]'));
      const x = [0];
      for (const cell of firstCells) x.push(x[x.length - 1] + cell.offsetWidth);

      const y = [0];
      for (const row of rows) {
        // Rows have no box so the tallest cell sets the height.
        const cells = Array.from(row.querySelectorAll<HTMLElement>('[data-table-cell]'));
        let tallest = 0;
        for (const cell of cells) tallest = Math.max(tallest, cell.offsetHeight);
        y.push(y[y.length - 1] + tallest);
      }

      setGrid((prev) => (same(prev.x, x) && same(prev.y, y) ? prev : { x, y }));
    };

    read();
    const observer = new ResizeObserver(read);
    observer.observe(frame);
    frame.querySelectorAll('[data-table-cell]').forEach((cell) => observer.observe(cell));
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return grid;
}
