import { databaseReadServices } from "@/databases/editor-services"
import { readCachedIsDatabasePage, readCachedNoteEmoji, readCachedNoteTitle } from "@/notes/api"
import { noteAssetFault, noteAssetRequestPath } from "@/notes/assets/api"
import type { EditorServices } from "@/notes/editor/registry/types"

// Read-only services. The writable pane bag is deliberately not used.
export const peekNoteServices: Partial<EditorServices> = {
  resolveNoteTitle: readCachedNoteTitle,
  resolveNoteEmoji: readCachedNoteEmoji,
  isDatabasePage: readCachedIsDatabasePage,
  databases: databaseReadServices,
  assetUrl: noteAssetRequestPath,
  assetFault: noteAssetFault,
}
