import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"

import { addTag } from "../editor-state"

export function TagEditor({ tags, onChange }: { tags: string[]; onChange: (next: string[]) => void }) {
  const t = useT()
  const [draft, setDraft] = useState("")

  const commit = () => {
    const next = addTag(tags, draft)
    if (next !== tags) onChange(next)
    setDraft("")
  }

  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1.5 px-1">
      <AppIcon name="tag" size={15} className="mr-1 text-ink-4" />

      {tags.map((tag) => (
        <span key={tag} className="inline-flex h-6 items-center gap-0.5 rounded-full bg-frame pr-1 pl-2.5 text-[13px] text-ink-2">
          {tag}
          <button
            type="button"
            aria-label={`${t("Flashcards", "Remove")} ${tag}`}
            onClick={() => onChange(tags.filter((existing) => existing !== tag))}
            className="grid size-[18px] place-items-center rounded-full text-ink-4 transition-colors hover:bg-frame-hover hover:text-ink"
          >
            <AppIcon name="common/x" size={11} />
          </button>
        </span>
      ))}

      <input
        // Marks a typed tag. The dialog then leaves Escape to the tag.
        data-inline-editor={draft ? "" : undefined}
        value={draft}
        placeholder={t("Flashcards", "TagAddPlaceholder")}
        aria-label={t("Flashcards", "TagAddPlaceholder")}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          const save = event.key === "Enter" && (event.ctrlKey || event.metaKey)
          if (save && !draft.trim()) return
          if (event.key === "Enter" || event.key === ",") {
            event.stopPropagation()
            event.preventDefault()
            commit()
            // Runs after the tag is added. The save sees it.
            if (save) {
              const target = event.currentTarget
              const { ctrlKey, metaKey } = event
              window.setTimeout(
                () => target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey, metaKey, bubbles: true, cancelable: true })),
                0,
              )
            }
          } else if (event.key === "Escape" && draft) {
            setDraft("")
          } else if (event.key === "Backspace" && !draft && tags.length > 0) {
            onChange(tags.slice(0, -1))
          }
        }}
        className="h-6 min-w-[90px] flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-4"
      />
    </div>
  )
}
