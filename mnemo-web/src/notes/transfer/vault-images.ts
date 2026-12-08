import type { PickedFile } from "@/components/transfer/import-queue"

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const POOL = 4

const topFolder = (path: string) => path.split("/")[0]
const searchable = (text: string) => text.normalize("NFC").toLowerCase()

// A wide net on purpose since the host does the real matching.
async function namedIn(notes: readonly File[]): Promise<(imageName: string) => boolean> {
  const texts = await Promise.all(notes.map((note) => note.text().catch(() => null)))
  // A UTF-16 note reads here as text full of NULs though the host reads it correctly.
  if (texts.some((text) => text === null || text.includes("\0"))) return () => true
  const all = texts.join("\n")
  const decoded = all.replace(/(%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run)
    } catch {
      return run
    }
  })
  const haystack = `${searchable(all)}\n${searchable(decoded)}`
  return (imageName) => haystack.includes(searchable(imageName))
}

export function addVaultImages(into: Map<string, File>, images: readonly PickedFile[]) {
  for (const { file, path } of images) into.set(`${path}/${file.name}`, file)
}

/**
 * Stages the images that the notes of a folder name and returns staged id to path. An image that cannot be
 * staged is left out so the host reports the notes that link to it.
 */
export async function stageVaultImages(
  images: ReadonlyMap<string, File>,
  notes: readonly { path: string; file: File | undefined }[],
  upload: (file: File) => Promise<{ uploadId: string }>,
): Promise<Record<string, string>> {
  const folders = new Set(notes.map((note) => topFolder(note.path)).filter(Boolean))
  if (folders.size === 0 || images.size === 0) return {}
  const files = notes.flatMap((note) => (note.file ? [note.file] : []))
  const named = files.length === notes.length ? await namedIn(files) : () => true
  const waiting = [...images].filter(
    ([path, file]) => folders.has(topFolder(path)) && file.size <= MAX_IMAGE_BYTES && named(file.name),
  )
  const staged: Record<string, string> = {}
  const work = async () => {
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [path, file] = next
      try {
        staged[(await upload(file)).uploadId] = path
      } catch {
        // The import summary counts it as missing.
      }
    }
  }
  await Promise.all(Array.from({ length: POOL }, work))
  return staged
}
