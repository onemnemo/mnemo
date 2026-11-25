import { useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { ApiError } from "@/api/client"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Modal } from "@/components/ui/modal"
import { useT } from "@/i18n/useT"
import { windowPlatform } from "@/lib/platform"
import { PROOFING_STATUS_KEY, proofingClient } from "@/notes/proofing/status"
import type { ProofingLanguage } from "@/notes/proofing/types"
import { useLanguageNamer } from "@/notes/proofing/useLanguageNamer"
import { useSettingsStore } from "@/settings/store"
import { toast } from "@/stores/toast"

import { dictionaryPair, filterRows, languageRows, toggled, type LanguageRowModel } from "./language-list"

const NS = "Settings"

/**
 * Which languages are checked, as one searchable tick list.
 *
 * The list is held locally while a write is outstanding and writes go out one at
 * a time, each carrying the list as it stands when it runs, so ticking two rows
 * quickly cannot store the first one away. Once nothing is outstanding the host's
 * status takes back over.
 */
export function ProofingLanguagesDialog({
  onClose,
  languages,
  active,
}: {
  onClose: () => void
  languages: readonly ProofingLanguage[]
  active: readonly string[]
}) {
  const t = useT()
  const st = (key: string, params?: Record<string, string | number>) => t(NS, key, params)
  const namer = useLanguageNamer()
  const queryClient = useQueryClient()
  const setValue = useSettingsStore((state) => state.setValue)

  // Fixed at open, so a row stays where it is when it is ticked.
  const [pinned] = useState(active)
  const [held, setHeld] = useState<readonly string[] | null>(null)
  const [query, setQuery] = useState("")
  const outstanding = useRef(0)
  const latest = useRef<readonly string[]>(active)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const fileInput = useRef<HTMLInputElement>(null)

  const list = held ?? active
  const rows = filterRows(languageRows(languages, pinned, list, namer), query)

  function enqueue(task: () => Promise<void>) {
    outstanding.current += 1
    queue.current = queue.current
      .then(task)
      .catch(() => {})
      .finally(async () => {
        outstanding.current -= 1
        await queryClient.invalidateQueries({ queryKey: PROOFING_STATUS_KEY })
        if (outstanding.current === 0) setHeld(null)
      })
  }

  /** The list as the person has left it, which is the host's until a write is outstanding. */
  function current(): readonly string[] {
    return outstanding.current > 0 ? latest.current : active
  }

  function hold(next: readonly string[]) {
    latest.current = next
    setHeld(next)
  }

  function toggle(id: string) {
    hold(toggled(current(), id))
    enqueue(() => setValue("Proofing.Languages", latest.current))
  }

  function remove(row: LanguageRowModel) {
    const { id } = row.language
    hold(current().filter((entry) => entry !== id))
    enqueue(async () => {
      try {
        await proofingClient.removeDictionary(id)
        toast.info(st("ProofingLanguageRemovedFormat", { 0: row.label }))
      } catch {
        toast.warning(t("Common", "Error"))
      }
    })
  }

  function importFailure(error: unknown): string {
    const code = error instanceof ApiError ? error.code : undefined
    if (code === "proofing_dictionary_exists") return st("ProofingDictionaryExists")
    if (code === "proofing_dictionary_unreadable") return st("ProofingDictionaryUnreadable")
    if (code === "proofing_dictionary_too_large") return st("ProofingDictionaryTooLarge")
    return t("Common", "Error")
  }

  function pick(files: readonly File[]) {
    const pair = dictionaryPair(files)
    if (!pair) {
      toast.warning(st("ProofingDictionaryUnreadable"))
      return
    }
    hold(current())
    enqueue(async () => {
      try {
        const added = await proofingClient.importDictionary(pair)
        // The host appends the new language itself, so a later write from this list must carry it.
        if (!latest.current.includes(added.id)) hold([...latest.current, added.id])
      } catch (error) {
        toast.warning(importFailure(error))
      }
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={st("ProofingLanguagesTitle")}
      closeLabel={t("Common", "Close")}
      width={520}
      footer={
        <div className="flex items-center gap-2">
          <Button variant="quiet" onClick={() => fileInput.current?.click()}>
            {st("ProofingLanguagesAddFile")}
          </Button>
          {windowPlatform() === "windows" && (
            <Button
              variant="quiet"
              onClick={() => {
                void proofingClient.openLanguageSettings().catch(() => toast.warning(t("Common", "Error")))
              }}
            >
              {st("ProofingLanguagesWindowsSettings")}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex min-h-0 w-full flex-1 flex-col">
        <div className="flex shrink-0 px-5 pb-1 pt-1">
          <div className="flex h-[34px] flex-1 items-center gap-2 rounded-lg bg-frame-hover px-2.5 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]">
            <AppIcon name="search" size={15} className="shrink-0 text-ink-icon" strokeWidth={1.7} />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={st("ProofingLanguagesSearch")}
              aria-label={st("ProofingLanguagesSearch")}
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
            />
          </div>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-1">
          {rows.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-ink-3">
              {st("ProofingLanguagesNoMatchFormat", { 0: query.trim() })}
            </p>
          ) : (
            <div role="list" className="[&>*+*]:border-t [&>*+*]:border-line">
              {rows.map((row) => (
                <div
                  key={row.language.id}
                  role="listitem"
                  onClick={() => toggle(row.language.id)}
                  className="group flex h-[46px] cursor-pointer items-center gap-3"
                >
                  <Checkbox checked={row.ticked} onToggle={() => toggle(row.language.id)} label={row.label} />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-[550] text-ink">{row.label}</span>
                  {row.language.removable && (
                    <button
                      type="button"
                      aria-label={st("ProofingLanguageRemoveFormat", { 0: row.label })}
                      onClick={(event) => {
                        event.stopPropagation()
                        remove(row)
                      }}
                      className="grid size-7 shrink-0 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity hover:bg-frame-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <AppIcon name="trash-2" size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <input
          ref={fileInput}
          type="file"
          multiple
          accept=".aff,.dic"
          hidden
          onChange={(event) => {
            const files = [...(event.target.files ?? [])]
            event.target.value = ""
            if (files.length > 0) pick(files)
          }}
        />
      </div>
    </Modal>
  )
}
