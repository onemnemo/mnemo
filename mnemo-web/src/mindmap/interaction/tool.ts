export type MindmapTool = "select" | "pan" | "node" | "shape" | "text" | "connect" | "frame" | "image"

export type SelectMode = "box" | "lasso"

export const TOOL_ACTIONS: Readonly<Record<MindmapTool, string>> = {
  select: "mindmap.tool-select",
  pan: "mindmap.tool-pan",
  node: "mindmap.new-node",
  shape: "mindmap.shape-picker",
  text: "mindmap.new-text",
  connect: "mindmap.connect",
  frame: "mindmap.new-frame",
  image: "mindmap.new-image",
}

export const TOOL_OF_ACTION: Readonly<Record<string, MindmapTool>> = Object.fromEntries(
  Object.entries(TOOL_ACTIONS).map(([tool, action]) => [action, tool as MindmapTool]),
)

export const SELECT_MODE_ACTIONS: Readonly<Record<SelectMode, string>> = {
  box: "mindmap.tool-select",
  lasso: "mindmap.tool-lasso",
}

export const SELECT_MODE_OF_ACTION: Readonly<Record<string, SelectMode>> = Object.fromEntries(
  Object.entries(SELECT_MODE_ACTIONS).map(([mode, action]) => [action, mode as SelectMode]),
)

export function isOneShot(tool: MindmapTool): boolean {
  return tool !== "select"
}

export function cursorFor(tool: MindmapTool): string | undefined {
  switch (tool) {
    case "node":
    case "shape":
    case "text":
    case "image":
      return "cursor-copy"
    case "connect":
    case "frame":
      return "cursor-crosshair"
    case "pan":
      return "cursor-grab"
    default:
      return undefined
  }
}
