type RovingItem = HTMLButtonElement;

export interface RovingFocus {
  /** Called on each availability change so the entry point is never disabled. */
  sync(): void;
  focus(): boolean;
  reset(): void;
  handleKey(event: KeyboardEvent): boolean;
}

// Rows are read through a callback since the controls change with the selection.
type Rows = () => readonly (readonly RovingItem[])[];

function isAvailable(item: RovingItem): boolean {
  return !item.disabled;
}

function nearest(line: readonly RovingItem[], start: number): number {
  for (let step = 0; step < line.length; step++) {
    const after = start + step;
    if (after < line.length && isAvailable(line[after])) return after;
    const before = start - step;
    if (before >= 0 && isAvailable(line[before])) return before;
  }
  return -1;
}

export function createRovingFocus(rows: Rows): RovingFocus {
  let row = 0;
  let col = 0;

  // Empty rows are dropped so an unpopulated group cannot become a dead stop.
  function grid(): readonly (readonly RovingItem[])[] {
    return rows().filter((line) => line.length > 0);
  }

  function applyTabStops(g: readonly (readonly RovingItem[])[]): void {
    g.forEach((line, r) => {
      line.forEach((item, c) => {
        item.tabIndex = r === row && c === col ? 0 : -1;
      });
    });
  }

  function settle(g: readonly (readonly RovingItem[])[]): boolean {
    if (g.length === 0) return false;
    row = Math.min(row, g.length - 1);
    col = Math.min(col, g[row].length - 1);

    for (let step = 0; step < g.length; step++) {
      const r = (row + step) % g.length;
      const found = nearest(g[r], step === 0 ? col : 0);
      if (found >= 0) {
        row = r;
        col = found;
        return true;
      }
    }
    return false;
  }

  function move(nextRow: number, nextCol: number, g: readonly (readonly RovingItem[])[]): boolean {
    row = nextRow;
    col = nextCol;
    applyTabStops(g);
    g[row][col].focus();
    return true;
  }

  function stepAcross(delta: number): boolean {
    const g = grid();
    const line = g[row] as readonly RovingItem[] | undefined;
    if (!line) return false;
    for (let step = 1; step <= line.length; step++) {
      const next = (((col + delta * step) % line.length) + line.length) % line.length;
      if (isAvailable(line[next])) return move(row, next, g);
    }
    return false;
  }

  function stepDown(delta: number): boolean {
    const g = grid();
    if (g.length < 2) return false;
    for (let step = 1; step <= g.length; step++) {
      const r = (((row + delta * step) % g.length) + g.length) % g.length;
      const line = g[r];
      const found = nearest(line, Math.min(col, line.length - 1));
      if (found >= 0) return move(r, found, g);
    }
    return false;
  }

  function stepToEnd(end: 'first' | 'last'): boolean {
    const g = grid();
    const line = g[row] as readonly RovingItem[] | undefined;
    if (!line) return false;
    const found = nearest(line, end === 'first' ? 0 : line.length - 1);
    return found >= 0 ? move(row, found, g) : false;
  }

  return {
    sync(): void {
      const g = grid();
      if (settle(g)) applyTabStops(g);
    },

    focus(): boolean {
      const g = grid();
      if (!settle(g)) return false;
      applyTabStops(g);
      g[row][col].focus();
      return true;
    },

    reset(): void {
      row = 0;
      col = 0;
      const g = grid();
      if (settle(g)) applyTabStops(g);
    },

    handleKey(event): boolean {
      // Modifier chords belong to other bindings so only bare keys move focus.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
      switch (event.key) {
        case 'ArrowRight':
          return stepAcross(1);
        case 'ArrowLeft':
          return stepAcross(-1);
        case 'ArrowDown':
          return stepDown(1);
        case 'ArrowUp':
          return stepDown(-1);
        case 'Home':
          return stepToEnd('first');
        case 'End':
          return stepToEnd('last');
        default:
          return false;
      }
    },
  };
}
