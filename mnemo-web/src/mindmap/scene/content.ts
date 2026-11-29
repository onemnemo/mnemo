// Code and formatted labels need a rendering to measure so this runs before layout.

import type { ImageCrop } from "@/components/ui/image-editor/geometry"
import { readCrop } from "@/notes/model/image-crop"
import type { InlineSpan } from "@/notes/model/types"
import { parseSpans } from "@/notes/model/wire"

import type {
  CanvasImageContent,
  ElementContent,
  FlashcardContent,
  ImageContent,
  LinkContent,
  MathContent,
  NoteContent,
} from "../model/document"
import { contentText } from "../model/document"

export type ContentBody = "label" | "code" | "rich"

export function bodyOf(content: ElementContent): ContentBody {
  if (content.$type === "code") {
    return "code"
  }
  return runsOf(content) ? "rich" : "label"
}

// Runs go through the notes span parser because storage JSON omits default style fields.
export function runsOf(content: ElementContent): readonly InlineSpan[] | null {
  switch (content.$type) {
    case "text":
    case "task":
    case "shape":
    case "freeText": {
      const runs = (content as { runs?: unknown }).runs
      return Array.isArray(runs) ? parseSpans(runs) : null
    }
    case "math":
      return [{ kind: "equation", latex: (content as MathContent).latex ?? "", style: { ...defaultStyle } }]
    default:
      return null
  }
}

const defaultStyle: InlineSpan["style"] = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  code: false,
  highlight: false,
  backgroundColor: null,
  foregroundColor: null,
  linkUrl: null,
  suppressAutoLink: false,
  subscript: false,
  superscript: false,
}

export const REF_GLYPH: Record<string, string> = {
  link: "external-link",
  note: "sidebar/notes",
  flashcard: "sidebar/flashcard",
}

export function refGlyphOf(content: ElementContent): string | null {
  return REF_GLYPH[content.$type] ?? null
}

export function isRef(content: ElementContent): boolean {
  return content.$type in REF_GLYPH
}

export interface ImageRef {
  readonly assetId: string
  readonly caption: string | null
  readonly crop: ImageCrop | null
}

export function imageRefOf(content: ElementContent): ImageRef | null {
  switch (content.$type) {
    case "canvasImage":
      return {
        assetId: (content as CanvasImageContent).assetId,
        caption: null,
        crop: readCrop((content as CanvasImageContent).crop),
      }
    case "image": {
      const image = content as ImageContent
      return { assetId: image.assetId, caption: image.caption ?? null, crop: null }
    }
    default:
      return null
  }
}

export function labelEditable(content: ElementContent): boolean {
  return content.$type !== "note" && content.$type !== "flashcard" && !imageRefOf(content)
}

// A missing entry means the lookup is still out and draws nothing. A missing flag means it found nothing.
export interface RefInfo {
  readonly label: string
  readonly badge?: string
  readonly missing?: boolean
}

// Keyed by target so nodes pointing at one deck share a single lookup.
export function refKey(content: ElementContent): string | null {
  switch (content.$type) {
    case "note":
      return `note:${(content as NoteContent).noteId}`
    case "flashcard":
      return `deck:${(content as FlashcardContent).deckId}`
    default:
      return null
  }
}

// An untitled link shows its address because a blank node would look broken.
export function displayText(content: ElementContent): string {
  if (content.$type === "link") {
    const link = content as LinkContent
    return link.title?.trim() ? link.title : (link.url ?? "")
  }
  return contentText(content) ?? ""
}

// Free elements are absent because they are not in the tree.
export const NODE_KINDS = ["text", "task", "code", "link", "note", "flashcard"] as const

export type NodeKind = (typeof NODE_KINDS)[number]

export const KIND_ICON: Record<NodeKind, string> = {
  text: "notes/text",
  task: "notes/todo",
  code: "notes/code",
  link: "external-link",
  note: "sidebar/notes",
  flashcard: "sidebar/flashcard",
}

export const KIND_LABEL: Record<NodeKind, string> = {
  text: "KindText",
  task: "KindTask",
  code: "KindCode",
  link: "KindLink",
  note: "KindNote",
  flashcard: "KindFlashcard",
}

export function nodeKindOf(content: ElementContent): NodeKind | null {
  return (NODE_KINDS as readonly string[]).includes(content.$type) ? (content.$type as NodeKind) : null
}
