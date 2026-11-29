// Reads from process.cwd() because import.meta.url is not a file URL under jsdom.
import { readFileSync } from "node:fs"
import path from "node:path"

function read(...segments: string[]): Record<string, string> {
  const file = path.resolve(process.cwd(), "..", "Mnemo.Infrastructure", ...segments)
  return (JSON.parse(readFileSync(file, "utf8")) as { Mindmap: Record<string, string> }).Mindmap
}

export function englishMindmap(): Record<string, string> {
  return { ...read("Languages", "en.json"), ...read("Modules", "Mindmap", "Translations", "en.json") }
}
