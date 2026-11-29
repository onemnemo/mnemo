import { readFileSync, readdirSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

export type Bundle = Record<string, Record<string, string>>

export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url))

export function repoFile(...segments: string[]): string {
  return path.join(REPO_ROOT, ...segments)
}

export function readRepoText(...segments: string[]): string {
  return readFileSync(repoFile(...segments), "utf8")
}

function readJsonBundle(file: string): Bundle {
  return JSON.parse(readFileSync(file, "utf8")) as Bundle
}

export function findModuleEnglishBundles(): string[] {
  const modulesDir = repoFile("Mnemo.Infrastructure", "Modules")
  const found: string[] = []

  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry)
      if (!statSync(full).isDirectory()) continue
      if (entry === "Translations") {
        const enFile = path.join(full, "en.json")
        try {
          statSync(enFile)
          found.push(enFile)
        } catch {
          // Skipped when the folder has no en.json.
        }
      } else {
        walk(full)
      }
    }
  }

  walk(modulesDir)
  return found
}

export function mergedEnglishBundle(): Bundle {
  const files = [repoFile("Mnemo.Infrastructure", "Languages", "en.json"), ...findModuleEnglishBundles()]

  const merged: Bundle = {}
  for (const file of files) {
    const data = readJsonBundle(file)
    for (const [ns, entries] of Object.entries(data)) {
      merged[ns] ??= {}
      Object.assign(merged[ns], entries)
    }
  }
  return merged
}

export function resolves(bundle: Bundle, ns: string, key: string): boolean {
  return bundle[ns]?.[key] !== undefined
}
