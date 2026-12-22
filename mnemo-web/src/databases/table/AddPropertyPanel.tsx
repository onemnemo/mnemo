/** The content of the Add property popover: a name field over the types in two columns. Choosing a type adds the property. */

import { useEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { ICON_CLASS, itemClass } from "@/components/ui/menu-styles"
import { PopoverGroupLabel } from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"

import { specOf } from "../model/registry"
import { TYPE_CHOICES } from "./column-edits"
import { nextInColumns } from "./type-grid"

const TYPE_COLUMNS = 2

export function AddPropertyPanel({ onCreate }: { onCreate: (name: string, type: string) => void }) {
  const t = useT()
  const [name, setName] = useState("")
  // Highlighted type, -1 for none. Focus stays in the name field.
  const [active, setActive] = useState(-1)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => {
    list.current?.querySelector("[data-highlighted]")?.scrollIntoView?.({ block: "nearest" })
  }, [active])

  return (
    <div className="w-[332px]">
      <label className="mx-0.5 mb-1 flex h-8 items-center rounded-md border border-line px-2 focus-within:border-accent">
        <input
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (isComposingKey(event)) return
            if (event.key === "Enter") {
              event.preventDefault()
              onCreate(name.trim(), TYPE_CHOICES[active] ?? "text")
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault()
              const step = event.key === "ArrowDown" ? 1 : -1
              setActive((current) => nextInColumns(current, step, TYPE_CHOICES.length, TYPE_COLUMNS))
            }
          }}
          aria-label={t("NotesEditor", "DatabaseColumnName")}
          placeholder={t("NotesEditor", "DatabaseColumnName")}
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
        />
      </label>
      <PopoverGroupLabel>{t("NotesEditor", "DatabaseAddPropertyType")}</PopoverGroupLabel>
      <ul ref={list} className="m-0 grid list-none grid-cols-2 p-0">
        {TYPE_CHOICES.map((type, index) => {
          const spec = specOf(type)
          return spec ? (
            <li key={type}>
              <button
                type="button"
                data-highlighted={index === active ? "" : undefined}
                onPointerMove={() => setActive(index)}
                onClick={() => onCreate(name.trim(), type)}
                className={`${itemClass()} w-full min-w-0 text-left`}>
                <AppIcon name={spec.icon} size={15} className={ICON_CLASS} />
                <span className="flex-1 truncate">{t("NotesEditor", spec.labelKey)}</span>
              </button>
            </li>
          ) : null
        })}
      </ul>
    </div>
  )
}
