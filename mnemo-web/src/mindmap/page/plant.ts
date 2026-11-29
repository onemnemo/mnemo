import type { NodeShape, ShapeType } from "../model/document"
import { op, type MindmapOp } from "../model/ops"
import type { MindmapTool } from "../interaction/tool"

const NEW_SHAPE_SIZE: [number, number] = [148, 86]

export const IMAGE_SLOT_SIZE: [number, number] = [240, 160]

export const PLANT_LABEL: Partial<Record<MindmapTool, string>> = {
  node: "AddNode",
  text: "AddText",
  shape: "ToolShape",
  image: "ToolImage",
}

export interface PlantChoices {
  readonly shape: ShapeType
  readonly nodeStyle: NodeShape | null
}

export function plantOp(tool: MindmapTool, xy: [number, number], choices: PlantChoices): MindmapOp {
  if (tool === "shape") {
    return op.addElement("shape", xy[0], xy[1], { $type: "shape", shape: choices.shape }, {
      ref: "n",
      // Sized up front because the projector has no label to measure a shape from.
      wh: NEW_SHAPE_SIZE,
    })
  }
  if (tool === "image") {
    // Centred on the pointer because a corner anchor would sit beside it.
    const [width, height] = IMAGE_SLOT_SIZE
    return op.addElement(
      "image",
      Math.round(xy[0] - width / 2),
      Math.round(xy[1] - height / 2),
      { $type: "canvasImage", assetId: "" },
      { ref: "n", wh: IMAGE_SLOT_SIZE },
    )
  }
  if (tool === "text") {
    return op.addElement("text", xy[0], xy[1], { $type: "freeText", text: "" }, { ref: "n" })
  }
  const style = choices.nodeStyle ? { nodeShape: choices.nodeStyle } : undefined
  // Unpinned so an Arrange can still move it.
  return op.addNodes([{ ref: "n", t: "", xy, pin: false, style }])
}
