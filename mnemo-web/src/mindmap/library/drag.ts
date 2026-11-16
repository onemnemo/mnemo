export const MAP_DRAG_TYPE = "application/x-mnemo-map"

export function startMapDrag(event: { dataTransfer: DataTransfer }, mapId: string): void {
  event.dataTransfer.setData(MAP_DRAG_TYPE, mapId)
  event.dataTransfer.effectAllowed = "move"
}

export function draggedMapId(dataTransfer: DataTransfer): string {
  return dataTransfer.getData(MAP_DRAG_TYPE)
}

export function carriesMap(dataTransfer: DataTransfer): boolean {
  return Array.from(dataTransfer.types).includes(MAP_DRAG_TYPE)
}
