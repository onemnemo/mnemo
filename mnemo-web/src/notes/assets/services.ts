// Block modules never import a store or client. This file supplies app data to them.

import { createHoverWarm } from "@/app/hover-warm"
import { createDatabaseBlockServices, createDatabaseCreateServices, databaseReadServices } from "@/databases/editor-services"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { toast } from "@/stores/toast"
import {
  createChildNote,
  noteListLoaded,
  readCachedIsDatabasePage,
  readCachedNoteEmoji,
  readCachedNoteTitle,
  subscribeToNoteList,
} from "../api"
import type { EditorServices } from "../editor/registry/types"
import { noteAssetFault, noteAssetRequestPath, uploadNoteAsset } from "./api"

function hostNoteFromRoute(): string {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/")
  return parts[0] === "notes" ? (parts[1] ?? "") : ""
}

export function createNoteAssetServices(hostNoteId?: string): Partial<EditorServices> {
  const host = hostNoteId ?? hostNoteFromRoute()

  return {
    resolveNoteTitle: readCachedNoteTitle,
    resolveNoteEmoji: readCachedNoteEmoji,
    isDatabasePage: readCachedIsDatabasePage,
    notes: {
      isLoaded: noteListLoaded,
      subscribe: subscribeToNoteList,
      warmOnHover: (noteId) =>
        createHoverWarm(() => {
          const id = noteId()
          return id ? `notes/${id}` : null
        }),
      createChild: async () => {
        try {
          return await createChildNote(host)
        } catch (error) {
          // Nothing is inserted on failure so warn instead of failing silently.
          toast.warning(createTranslate(useI18nStore.getState().bundle)("App", "MutationErrorTitle"))
          throw error
        }
      },
    },
    databases: databaseReadServices,
    databaseCreation: createDatabaseCreateServices(host),
    databaseBlocks: createDatabaseBlockServices(host),
    assetUrl: noteAssetRequestPath,
    assetFault: noteAssetFault,
    uploadAsset: (file) => uploadNoteAsset(file).then((asset) => asset.assetId),
  }
}
