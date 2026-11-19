/** How many rows a tile has room for: four at one row tall, eight at two, or two columns of four. */
export function leechRowCount(rows: number): number {
  return rows >= 2 ? 8 : 4
}
