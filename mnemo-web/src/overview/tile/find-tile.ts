/** The element of one tile on the board, found by its instance id. */
export function findTileElement(instanceId: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>("[data-instance-id]")].find((tile) => tile.dataset.instanceId === instanceId)
}
