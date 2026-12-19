import type { TransferFormatDto } from "@/api/types"

/** The only format that holds more than one deck's structure. */
const PACKAGE_FORMAT = "flashcards.mnemo"

export function exportKind(wholeCollection: boolean | undefined): string {
  return wholeCollection === true ? "backup" : "export"
}

/** Wider selections and folders get only the package format. That format keeps subfolders. */
export function exportFormats(
  formats: readonly TransferFormatDto[],
  deckCount: number,
  hasFolders = false,
): TransferFormatDto[] {
  const exportable = formats.filter((format) => format.supportsExport)
  return deckCount === 1 && !hasFolders
    ? exportable
    : exportable.filter((format) => format.formatId === PACKAGE_FORMAT)
}
