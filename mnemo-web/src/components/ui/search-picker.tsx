import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { PopoverContent, PopoverGroupLabel } from "@/components/ui/popover"
import { SearchField } from "@/components/ui/search-field"
import { isComposingKey } from "@/lib/composing"
import { cn } from "@/lib/utils"

export interface PickerItem {
  id: string
  label: string
  icon?: ReactNode
  /** Nesting depth, for a tree shown as an indented list. */
  depth?: number
}

export interface PickerGroup {
  key: string
  heading?: string
  items: PickerItem[]
}

/**
 * A popover that picks one item: a search field over a grouped, scrolling list, all from the
 * keyboard. The caller owns the popover root and its trigger or anchor.
 */
export function SearchPickerContent({
  side = "bottom",
  align = "start",
  label,
  onCloseAutoFocus,
  ...body
}: PickerBodyProps & {
  side?: "top" | "bottom"
  align?: "start" | "center" | "end"
  /** Preventing the default keeps the focus off the trigger, for a caller that returns it elsewhere. */
  onCloseAutoFocus?: (event: Event) => void
}) {
  const searching = useRef(false)
  return (
    <PopoverContent
      side={side}
      align={align}
      label={label}
      onCloseAutoFocus={onCloseAutoFocus}
      className="flex max-h-[min(var(--radix-popper-available-height),440px)] w-[300px] flex-col"
      // The first Escape clears the search, the next one closes the picker.
      onEscapeKeyDown={(event) => {
        if (searching.current) event.preventDefault()
      }}
    >
      {/* Mounted with the content, so every open starts with an empty search on the current item. */}
      <PickerBody {...body} label={label} searching={searching} />
    </PopoverContent>
  )
}

interface PickerBodyProps {
  /** The groups to show for a search, which is empty when nothing is typed. */
  groups: (query: string) => PickerGroup[]
  label: string
  placeholder: string
  emptyLabel: string
  /** Marked with a check and highlighted when the picker opens. */
  currentId?: string | null
  onPick: (id: string) => void
}

function PickerBody({
  groups: groupsFor,
  label,
  placeholder,
  emptyLabel,
  currentId,
  onPick,
  searching,
}: PickerBodyProps & { searching: { current: boolean } }) {
  const [query, setQuery] = useState("")
  const groups = useMemo(() => groupsFor(query), [groupsFor, query])
  const shown = useMemo(() => groups.flatMap((group) => group.items), [groups])
  const [active, setActive] = useState(() => Math.max(0, shown.findIndex((item) => item.id === currentId)))
  const list = useRef<HTMLDivElement>(null)
  const listId = useId()
  // The list can shrink under an open picker when its data refetches.
  const current = Math.min(active, shown.length - 1)

  useEffect(() => {
    searching.current = false
  }, [searching])

  useEffect(() => {
    list.current?.querySelector<HTMLElement>("[aria-selected='true']")?.scrollIntoView({ block: "nearest" })
  }, [])

  const move = (to: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, to))
    setActive(next)
    list.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" })
  }

  let index = 0
  return (
    <>
      <div
        onKeyDown={(event) => {
          if (isComposingKey(event)) return
          if (event.key === "ArrowDown") move(current + 1)
          else if (event.key === "ArrowUp") move(current - 1)
          else return
          event.preventDefault()
        }}
      >
        <SearchField
          autoFocus
          clearOnEscape
          value={query}
          onChange={(next) => {
            setQuery(next)
            searching.current = next !== ""
            setActive(0)
            if (list.current) list.current.scrollTop = 0
          }}
          onEnter={() => {
            const item = shown[current]
            if (item) onPick(item.id)
          }}
          placeholder={placeholder}
          activeDescendant={current >= 0 ? `${listId}-${current}` : undefined}
          controls={listId}
          className="m-0.5 mb-1"
        />
      </div>
      <div ref={list} id={listId} role="listbox" aria-label={label} className="scroll-thin min-h-0 overflow-y-auto">
        {groups.map((group) => (
          <div key={group.key} role="group" aria-label={group.heading}>
            {group.heading ? (
              <div aria-hidden>
                <PopoverGroupLabel>{group.heading}</PopoverGroupLabel>
              </div>
            ) : null}
            {group.items.map((item) => {
              const at = index++
              return (
                <div
                  key={item.id}
                  id={`${listId}-${at}`}
                  role="option"
                  data-index={at}
                  aria-selected={at === current}
                  aria-checked={item.id === currentId}
                  onMouseMove={() => setActive(at)}
                  onClick={() => onPick(item.id)}
                  style={item.depth ? { paddingLeft: 8 + item.depth * 16 } : undefined}
                  className={cn(
                    "flex h-8 shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13.5px] text-ink",
                    at === current && "bg-frame-hover",
                  )}
                >
                  {item.icon}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.id === currentId ? <AppIcon name="common/check" size={13} className="shrink-0 text-ink-2" /> : null}
                </div>
              )
            })}
          </div>
        ))}
        {shown.length === 0 ? <p className="m-0 px-2 py-1.5 text-[13px] text-ink-3">{emptyLabel}</p> : null}
      </div>
    </>
  )
}
