export type Sink = "notes" | "cards" | "maps" | "database"

/** Where the dialog was opened. All takes every format and sends each file to its own place. */
export type ImportContext = "all" | "notes" | "decks"

/** The package payload each sink reads. */
export const PAYLOAD_OF: Record<Exclude<Sink, "database">, string> = {
  notes: "notes",
  cards: "flashcards",
  maps: "mindmaps",
}

export const SINKS: readonly Sink[] = ["notes", "cards", "maps", "database"]

// Must match the formats the host accepts. Those are the adapters in
// Mnemo.Infrastructure/Services/ImportExport/Adapters. The database reader takes any delimited text.
const SINKS_BY_EXTENSION: Record<string, Record<ImportContext, readonly Sink[]>> = {
  md: { all: ["notes"], notes: ["notes"], decks: [] },
  mnemo: { all: ["notes", "cards", "maps"], notes: ["notes"], decks: ["cards"] },
  apkg: { all: ["cards"], notes: [], decks: ["cards"] },
  colpkg: { all: ["cards"], notes: [], decks: ["cards"] },
  csv: { all: ["database"], notes: ["database"], decks: ["cards"] },
  tsv: { all: ["database"], notes: ["database"], decks: [] },
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".")
  return dot < 0 ? "" : fileName.slice(dot + 1).toLowerCase()
}

/** Every sink the file is sent to. A package goes to each module and keeps the parts that can read it. */
export function sinksFor(fileName: string, context: ImportContext): readonly Sink[] {
  return SINKS_BY_EXTENSION[extensionOf(fileName)]?.[context] ?? []
}

/** A CSV can be a database or cards. Its row offers the other one. */
export function canSwitch(fileName: string): boolean {
  return extensionOf(fileName) === "csv"
}

export function switchedSink(sink: Sink): Sink {
  return sink === "database" ? "cards" : "database"
}

export function isPackage(fileName: string): boolean {
  return extensionOf(fileName) === "mnemo"
}

export function acceptedExtensions(context: ImportContext): string[] {
  return Object.entries(SINKS_BY_EXTENSION)
    .filter(([, byContext]) => byContext[context].length > 0)
    .map(([extension]) => `.${extension}`)
}

export function importsAny(fileName: string, context: ImportContext): boolean {
  return sinksFor(fileName, context).length > 0
}
