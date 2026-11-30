import type {
  CanvasBackground,
  EdgeStyle,
  ElementContent,
  ElementKind,
  ElementStyle,
  LayoutOptions,
} from "./document"

export interface NodeSpec {
  ref?: string
  t?: string
  content?: ElementContent
  c?: NodeSpec[]
  xy?: [number, number]
  pin?: boolean
  style?: ElementStyle
  edge_style?: EdgeStyle
  edge_label?: string
  collapsed?: boolean
}

export type MindmapOp =
  | AddNodesOp
  | SetOp
  | MoveOp
  | DeleteOp
  | LinkOp
  | UnlinkOp
  | SetEdgeOp
  | StyleSubtreeOp
  | LayoutOp
  | AddElementOp
  | FrameOp

export interface AddNodesOp {
  op: "add"
  under?: string
  after?: string
  nodes: NodeSpec[]
  links?: LinkSpec[]
}

export interface LinkSpec {
  a: string
  b: string
  label?: string
  style?: EdgeStyle
}

export interface SetOp {
  op: "set"
  id: string
  t?: string
  content?: ElementContent
  style?: ElementStyle
  clear_style?: boolean
  collapsed?: boolean
  pinned?: boolean
  wh?: [number, number]
  /** Drops the mark sync left when two devices changed the element's text at once. */
  clear_sync_conflict?: boolean
}

export interface MoveOp {
  op: "move"
  id: string
  under?: string
  after?: string
  xy?: [number, number]
  pin?: boolean
}

export interface DeleteOp {
  op: "del"
  ids: string[]
}

export interface LinkOp {
  op: "link"
  ref?: string
  a: string
  b: string
  label?: string
  style?: EdgeStyle
}

export interface UnlinkOp {
  op: "unlink"
  edge?: string
  a?: string
  b?: string
}

export interface SetEdgeOp {
  op: "set_edge"
  edge: string
  label?: string
  style?: EdgeStyle
  clear_style?: boolean
}

export interface StyleSubtreeOp {
  op: "style_subtree"
  root?: string
  ids?: string[]
  style: ElementStyle
}

export interface LayoutOp {
  op: "layout"
  root?: string
  algo?: string
  template?: string
  options?: LayoutOptions
  edge_defaults?: EdgeStyle
  background?: CanvasBackground
}

export interface AddElementOp {
  op: "add_el"
  ref?: string
  kind: ElementKind
  xy: [number, number]
  content: ElementContent
  wh?: [number, number]
}

export interface FrameOp {
  op: "frame"
  id: string
  add?: string[]
  remove?: string[]
}

export const op = {
  addNodes: (nodes: NodeSpec[], under?: string, after?: string, links?: LinkSpec[]): AddNodesOp =>
    prune({ op: "add", nodes, under, after, links: links && links.length > 0 ? links : undefined }),

  set: (id: string, patch: Omit<SetOp, "op" | "id">): SetOp => prune({ op: "set", id, ...patch }),

  // Places without pinning. Pinning each moved node would take it out of the next arrange.
  moveTo: (id: string, x: number, y: number): MoveOp => ({ op: "move", id, xy: [x, y], pin: false }),

  reparent: (id: string, under: string, after?: string): MoveOp => prune({ op: "move", id, under, after }),

  del: (ids: string[]): DeleteOp => ({ op: "del", ids }),

  link: (a: string, b: string, extra?: { ref?: string; label?: string; style?: EdgeStyle }): LinkOp =>
    prune({ op: "link", a, b, ...extra }),

  unlinkEdge: (edge: string): UnlinkOp => ({ op: "unlink", edge }),

  unlinkPair: (a: string, b: string): UnlinkOp => ({ op: "unlink", a, b }),

  setEdge: (edge: string, patch: Omit<SetEdgeOp, "op" | "edge">): SetEdgeOp =>
    prune({ op: "set_edge", edge, ...patch }),

  styleSubtree: (root: string, style: ElementStyle): StyleSubtreeOp => ({ op: "style_subtree", root, style }),

  styleIds: (ids: string[], style: ElementStyle): StyleSubtreeOp => ({ op: "style_subtree", ids, style }),

  layout: (patch: Omit<LayoutOp, "op">): LayoutOp => prune({ op: "layout", ...patch }),

  addElement: (
    kind: ElementKind,
    x: number,
    y: number,
    content: ElementContent,
    extra?: { ref?: string; wh?: [number, number] },
  ): AddElementOp => prune({ op: "add_el", kind, xy: [x, y], content, ...extra }),

  frame: (id: string, change: { add?: string[]; remove?: string[] }): FrameOp => prune({ op: "frame", id, ...change }),
}

function prune<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) {
    if (value[key] === undefined) {
      delete value[key]
    }
  }
  return value
}
