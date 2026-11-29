import type { EdgeStyle } from "../model/document"

export type BranchMaterial = "line" | "taper" | "step"

export const BRANCH_MATERIALS: readonly { value: BranchMaterial; key: string }[] = [
  { value: "line", key: "BranchLine" },
  { value: "taper", key: "BranchTaper" },
  { value: "step", key: "BranchStep" },
]

// Both fields are always written so a merge never keeps the old value.
export function edgeDefaultsFor(material: BranchMaterial): EdgeStyle {
  switch (material) {
    case "taper":
      return { widthProfile: "taper", routing: "curve" }
    case "step":
      return { widthProfile: "uniform", routing: "orthogonal" }
    default:
      return { widthProfile: "uniform", routing: "curve" }
  }
}

export function materialOf(defaults: EdgeStyle | null | undefined): BranchMaterial {
  if (defaults?.widthProfile === "taper") {
    return "taper"
  }
  if (defaults?.routing === "orthogonal") {
    return "step"
  }
  return "line"
}
