import { MAX_QUEUED, type PickedFile } from "./import-queue"

export type Root = FileSystemEntry | File

/** Read during the drop event since the browser hands out entries only while it is live. */
export function dropRoots(data: DataTransfer): Root[] {
  const roots: Root[] = []
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file") continue
    const entry = item.webkitGetAsEntry?.()
    const file = item.getAsFile()
    if (entry?.isDirectory) roots.push(entry)
    else if (file) roots.push(file)
  }
  return roots
}

const VAULT_IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i

/** Stops one past the queue limit so the queue can tell it is full. Images found in a folder go to `images`. */
export async function walkDrop(
  roots: readonly Root[],
  accepts: (name: string) => boolean,
  images?: PickedFile[],
): Promise<PickedFile[]> {
  const found: PickedFile[] = []
  const visit = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (found.length > MAX_QUEUED || entry.name.startsWith(".")) return
    if (entry.isFile) {
      const into = accepts(entry.name) ? found : VAULT_IMAGE.test(entry.name) ? images : undefined
      if (!into) return
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)).catch(
        () => null,
      )
      if (file) into.push({ file, path })
      return
    }
    const folder = path ? `${path}/${entry.name}` : entry.name
    for (const child of await readAll(entry as FileSystemDirectoryEntry)) await visit(child, folder)
  }

  for (const root of roots) {
    if (root instanceof File) found.push({ file: root, path: "" })
    else await visit(root, "")
  }
  return found
}

export function pickedFolder(
  files: readonly File[],
  accepts: (name: string) => boolean,
  images?: PickedFile[],
): PickedFile[] {
  const found: PickedFile[] = []
  for (const file of files) {
    const segments = (file.webkitRelativePath || file.name).split("/")
    if (segments.some((segment) => segment.startsWith("."))) continue
    const path = segments.slice(0, -1).join("/")
    if (accepts(file.name)) {
      if (found.length <= MAX_QUEUED) found.push({ file, path })
    } else if (VAULT_IMAGE.test(file.name)) {
      images?.push({ file, path })
    }
  }
  return found
}

async function readAll(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader()
  const all: FileSystemEntry[] = []
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject)).catch(
      () => [],
    )
    if (batch.length === 0) return all.sort((a, b) => a.name.localeCompare(b.name))
    all.push(...batch)
  }
}
