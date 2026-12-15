import type { PdfDatabaseView } from "@/databases/export/pdf-views"

export interface PdfOptions {
  paper: PaperId
  landscape: boolean
  margin: MarginId
  fontSize: FontSizeId
  pageNumbers: "none" | "left" | "center" | "right"
  pageNumberStyle: "current" | "currentAndTotal" | "worded"
  includeTitle: boolean
  includeTags: boolean
  renderColors: boolean
  renderImages: boolean
  renderSubpages: boolean
  // Blank rows stay while editing and are never sent.
  headerFields: HeaderField[]
  skipFirstPage: boolean
  equationAlign: "centre" | "left"
}

export type HeaderPosition = "left" | "center" | "right"

export interface HeaderField {
  // Keeps a row input mounted while its position changes.
  id: number
  text: string
  position: HeaderPosition
}

export const HEADER_POSITIONS: readonly HeaderPosition[] = ["left", "center", "right"]
export const MAX_HEADER_FIELDS = 3
export const MAX_HEADER_TEXT = 120

export interface PdfHeaderBody {
  headerFields: { text: string; position: string }[]
  skipFirstPage: boolean
}

let nextFieldId = 1

export function newHeaderField(position: HeaderPosition, text = ""): HeaderField {
  return { id: nextFieldId++, text, position }
}

export function firstFreePosition(fields: readonly HeaderField[]): HeaderPosition | null {
  return HEADER_POSITIONS.find((position) => !fields.some((field) => field.position === position)) ?? null
}

export function headerBody(options: Pick<PdfOptions, "headerFields" | "skipFirstPage">): PdfHeaderBody {
  return {
    headerFields: options.headerFields
      .filter((field) => field.text.trim().length > 0)
      .map((field) => ({ text: field.text.trim(), position: field.position })),
    skipFirstPage: options.skipFirstPage,
  }
}

export type PaperId = "a4" | "letter" | "legal" | "a5"
export type MarginId = "narrow" | "normal" | "wide"
export type FontSizeId = "small" | "medium" | "large" | "xlarge"

export const MARGIN_MM: Record<MarginId, number> = {
  narrow: 12.7,
  normal: 20,
  wide: 31.8,
}

export const FONT_SIZE_PT: Record<FontSizeId, number> = {
  small: 10,
  medium: 11,
  large: 12,
  xlarge: 14,
}

export const DEFAULT_PDF_OPTIONS: PdfOptions = {
  paper: "a4",
  landscape: false,
  margin: "normal",
  fontSize: "medium",
  pageNumbers: "center",
  pageNumberStyle: "currentAndTotal",
  includeTitle: true,
  includeTags: true,
  renderColors: true,
  renderImages: true,
  renderSubpages: true,
  headerFields: [],
  skipFirstPage: false,
  equationAlign: "centre",
}

// Supplied by the caller so the document follows the reader's language.
export interface PdfDocumentText {
  // Uses {0} for the page and {1} for the total.
  wordedPageNumber: string
  missingSubpageTitle: string
}

// Unknown string tokens fall back on the server.
export interface PdfRequestBody {
  paper: string
  landscape: boolean
  margin: string
  includeNoteTitle: boolean
  includeTags: boolean
  baseFontSizePt: number
  pageNumberAlignment: string
  pageNumberFormat: string
  pageNumberWordedFormat: string
  renderColors: boolean
  renderImages: boolean
  renderSubpageLinks: boolean
  missingSubpageTitle: string
  headerFields: { text: string; position: string }[]
  skipFirstPage: boolean
  equationAlign: string
  /** The rows and columns each database shows, by database id. A database left out prints as stored. */
  databases?: Readonly<Record<string, PdfDatabaseView>>
}

export function toRequestBody(
  options: PdfOptions,
  text: PdfDocumentText,
  databases?: Readonly<Record<string, PdfDatabaseView>>,
): PdfRequestBody {
  return {
    paper: options.paper,
    landscape: options.landscape,
    margin: options.margin,
    includeNoteTitle: options.includeTitle,
    includeTags: options.includeTags,
    baseFontSizePt: FONT_SIZE_PT[options.fontSize],
    pageNumberAlignment: options.pageNumbers,
    pageNumberFormat: options.pageNumberStyle,
    pageNumberWordedFormat: text.wordedPageNumber,
    renderColors: options.renderColors,
    renderImages: options.renderImages,
    renderSubpageLinks: options.renderSubpages,
    missingSubpageTitle: text.missingSubpageTitle,
    equationAlign: options.equationAlign,
    ...headerBody(options),
    ...(databases ? { databases } : {}),
  }
}

export function pageNumberSample(
  style: PdfOptions["pageNumberStyle"],
  page: number,
  total: number,
  worded: string,
): string {
  if (style === "current") return String(page)
  if (style === "currentAndTotal") return `${String(page)} / ${String(total)}`
  return worded.replace("{0}", String(page)).replace("{1}", String(total))
}

export function sanitizeFileStem(value: string): string {
  return value.replace(/[\\/:*?"<>|]/g, "")
}

function lastSeparator(path: string): number {
  return Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"))
}

export function folderOf(path: string): string {
  const cut = lastSeparator(path)
  return cut < 0 ? "" : path.slice(0, cut)
}

export function stemOf(path: string): string {
  return path.slice(lastSeparator(path) + 1).replace(/\.pdf$/i, "")
}
