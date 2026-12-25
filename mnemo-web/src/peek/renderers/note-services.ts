import { databaseReadServices } from "@/databases/editor-services"
import { readCachedIsDatabasePage, readCachedNoteEmoji, readCachedNoteTitle } from "@/notes/api"
import { noteAssetFault, noteAssetRequestPath } from "@/notes/assets/api"
import type { EditorServices } from "@/notes/editor/registry/types"

// Read-only services. The page's own services can write and are not used here.
export const peekNoteServices: Partial<EditorServices> = {
  resolveNoteTitle: readCachedNoteTitle,
  resolveNoteEmoji: readCachedNoteEmoji,
  isDatabasePage: readCachedIsDatabasePage,
  databases: databaseReadServices,
  assetUrl: noteAssetRequestPath,
  assetFault: noteAssetFault,
}
