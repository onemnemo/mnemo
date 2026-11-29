export const STRIP_CARDS = 5

export function stripFrameless(size: { rows: number }, renderColumns: number): boolean {
  return size.rows < 2 && renderColumns >= 4
}
