import { useMemo } from "react"

import { navigate } from "@/app/router"
import { activeRoute } from "@/app/tabs/model"
import { useTabs } from "@/app/tabs/store"
import { useAggregateDueQuery, useCreateDeck, useDecksQuery } from "@/flashcards/api"
import { pickStudyDeck, sortDecks } from "@/flashcards/library/tree"
import { useT } from "@/i18n/useT"
import { THEMES, type ThemePreference } from "@/lib/themes"
import { useCreateLibraryFolder, useLibraryData } from "@/library/api"
import { useCreateMindmap } from "@/mindmap/api"
import { useCreateNote } from "@/notes/api"
import { openSettings } from "@/settings/dialog-store"
import type { Choice, CommandId } from "@/search/commands"
import { folderOfRoute } from "@/search/place"
import { dialog } from "@/stores/dialog"
import { useShellStore } from "@/stores/shell"
import { useThemeStore } from "@/stores/theme"

export interface CommandRunner {
  /** `arg` is the choice, for the commands that ask for one. */
  run: (id: CommandId, arg?: string) => void
  due: number
  choices: (source: "decks" | "theme") => Choice[]
}

const GO: Partial<Record<CommandId, string[]>> = {
  browse: ["flashcard-browse"],
  "go-home": ["overview"],
  "go-notes": ["notes"],
  "go-decks": ["flashcards"],
  "go-maps": ["mindmap"],
  "go-trash": ["trash"],
}

export function useCommandRunner(): CommandRunner {
  const t = useT()
  const decks = useDecksQuery()
  const due = useAggregateDueQuery().data?.total ?? 0
  const library = useLibraryData()
  const createNote = useCreateNote()
  const createDeck = useCreateDeck()
  const createMap = useCreateMindmap()
  const createFolder = useCreateLibraryFolder()
  const theme = useThemeStore((s) => s.preference)

  return useMemo<CommandRunner>(() => {
    // New things go in the folder of the page being looked at, else the root.
    const here = () => folderOfRoute(activeRoute(useTabs.getState()), library.items)

    const ask = (title: string, defaultValue: string, placeholder: string) =>
      dialog.prompt({ title, defaultValue, placeholder, confirmLabel: t("Common", "Create"), cancelLabel: t("Common", "Cancel") })

    async function newPage(): Promise<void> {
      const created = await createNote.mutateAsync({ folderId: here() })
      if (created && typeof created === "object" && "id" in created) navigate("notes", String(created.id))
    }

    async function newDeck(): Promise<void> {
      const name = (await ask(t("Flashcards", "NewDeck"), t("Flashcards", "DefaultDeckName"), t("Flashcards", "DeckNamePlaceholder")))?.trim()
      if (!name) return
      const created = await createDeck.mutateAsync({ name, folderId: here(), presetId: null })
      navigate("flashcard-deck", created.id)
    }

    async function newMap(): Promise<void> {
      const title = (await ask(t("Mindmap", "CreateMapTitle"), "", t("Mindmap", "CreateMapNamePlaceholder")))?.trim()
      if (!title) return
      const created = await createMap.mutateAsync({ title, folderId: here() })
      navigate("mindmap", created.id)
    }

    async function newFolder(): Promise<void> {
      const name = (await ask(t("Library", "NewFolder"), t("Library", "NewFolder"), ""))?.trim()
      if (name) await createFolder.mutateAsync({ name, parentId: here() })
    }

    function study(): void {
      const target = pickStudyDeck(decks.data ?? [])
      if (target) navigate("flashcard-session", target.id, "review", "due")
      else navigate("flashcards")
    }

    return {
      due,
      run: (id, arg) => {
        const route = GO[id]
        if (id === "go-settings") openSettings()
        else if (route) navigate(route[0], ...route.slice(1))
        else if (id === "new-page") void newPage()
        else if (id === "new-deck") void newDeck()
        else if (id === "new-map") void newMap()
        else if (id === "new-folder") void newFolder()
        else if (id === "study") study()
        else if (id === "cram" && arg) navigate("flashcard-session", arg, "cram", "due")
        else if (id === "toggle-sidebar") useShellStore.getState().toggleSidebar()
        else if (id === "theme" && arg) useThemeStore.getState().setPreference(arg as ThemePreference)
      },
      choices: (source) => {
        if (source === "decks") {
          const waiting = (decks.data ?? []).filter((deck) => deck.dueCounts.total > 0)
          return sortDecks(waiting, "due").map((deck) => ({
            value: deck.id,
            label: deck.name,
            icon: "square-stack",
            trailing: String(deck.dueCounts.total),
          }))
        }
        const named: Array<{ value: ThemePreference; label: string; swatch?: string; icon?: string }> = [
          ...THEMES.map((info) => ({
            value: info.id,
            label: t("GlobalSearch", info.id === "dark" ? "ChoiceDark" : "ChoiceLight"),
            swatch: info.surfaces.canvas,
          })),
          { value: "system", label: t("GlobalSearch", "ChoiceSystem"), icon: "monitor" },
        ]
        return named.map((entry) => ({ ...entry, current: entry.value === theme }))
      },
    }
  }, [t, decks.data, due, library.items, createNote, createDeck, createMap, createFolder, theme])
}
