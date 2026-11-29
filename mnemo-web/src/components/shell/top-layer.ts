import { Z_LAYERS } from "@/lib/z-layers"

let layer: HTMLDivElement | null = null

// Unsized so it does not intercept pointer events outside its children.
export function getTopLayer(): HTMLDivElement {
  if (layer) return layer
  const node = document.createElement("div")
  node.style.position = "relative"
  node.style.zIndex = String(Z_LAYERS.dialog)
  document.body.appendChild(node)
  layer = node
  return layer
}
