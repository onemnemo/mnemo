/** A property's name on a row's page. Where the row can be edited it opens the property's menu. */

import { useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu"
import { FOCUS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { databaseRowsQueryOptions } from "../api"
import { specOf } from "../model/registry"
import type { DatabaseSchema, Property } from "../model/schema"
import { askChangeType } from "../table/ask-change-type"
import { propertyLabel } from "../table/column-edits"
import { NameField, TypeItems } from "../table/ColumnMenu"
import { lastViewId } from "../table/open-view"
import type { PropertyActions } from "../table/use-property-actions"
import { emptyAfterConversion } from "../view/newRow"
import { PropertyTip } from "./PropertyTip"

/** A list of rows read this recently is good enough to count from. */
const COUNT_STALE_MS = 60_000

export function PropertyLabel({
  id,
  databaseId,
  schema,
  property,
  actions,
}: {
  id: string
  databaseId: string
  schema: DatabaseSchema
  property: Property
  actions: PropertyActions | null
}) {
  const t = useT()
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState<string | null>(null)
  const draft = useRef<string | null>(null)
  const opensDialog = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)

  const spec = specOf(property.type)
  const typedName = open && typed !== null ? typed.trim() : ""
  const content = (
    <>
      {spec ? <AppIcon name={spec.icon} size={15} className="shrink-0" /> : null}
      <span className="truncate">{typedName === "" ? propertyLabel(property, t) : typedName}</span>
    </>
  )
  const shape = "flex h-[34px] min-w-0 items-center gap-2 rounded-md px-2 text-left text-[14px] text-ink-3"
  if (!actions) {
    return (
      <div className="flex items-center gap-1">
        <div id={id} className={shape}>
          {content}
        </div>
        <PropertyTip property={property} />
      </div>
    )
  }

  const commitName = () => {
    const next = draft.current
    draft.current = null
    if (next !== null && next.trim() !== (property.name ?? "").trim()) actions.rename(property.id, next.trim())
  }
  // Closing from here does not report through the menu's own change handler.
  const close = () => {
    commitName()
    setOpen(false)
    setTyped(null)
  }
  const changeType = async (type: string) => {
    // This page holds one row, and the question is about all of them.
    const rows = await client.fetchQuery({ ...databaseRowsQueryOptions(databaseId), staleTime: COUNT_STALE_MS, retry: false }).catch(() => null)
    const emptied = rows === null ? null : emptyAfterConversion(rows, property, type)
    if (emptied === 0 || (await askChangeType(t, type, emptied))) actions.changeType(property.id, type)
    trigger.current?.focus({ preventScroll: true })
  }

  return (
    <div className="flex items-center gap-1">
      <Menu
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setTyped(null)
          if (next) opensDialog.current = false
          else commitName()
        }}
      >
        <MenuTrigger asChild>
          <button id={id} ref={trigger} type="button" className={cn(shape, "flex-1 transition-colors duration-[var(--duration-fast)] hover:bg-frame-hover hover:text-ink data-[state=open]:bg-frame-hover", FOCUS)}>
            {content}
          </button>
        </MenuTrigger>
        <MenuContent
          className="w-[244px]"
          opensDialog={() => opensDialog.current}
          onEscapeKeyDown={() => {
            draft.current = null
          }}
        >
          <NameField property={property} draft={draft} onType={setTyped} onBlur={commitName} onEnter={close} />
          {spec ? (
            <>
              <TypeItems
                property={property}
                onChangeType={(type) => {
                  opensDialog.current = true
                  void changeType(type)
                }}
                onSettings={(change) => actions.settings(property.id, change)}
              />
              <MenuSeparator />
              <MenuItem icon="copy" onSelect={() => actions.duplicate(property.id, lastViewId(databaseId, schema))}>
                {t("NotesEditor", "DatabaseRowDuplicate")}
              </MenuItem>
            </>
          ) : null}
          <MenuItem icon="trash-2" danger onSelect={() => actions.remove(property.id)}>
            {t("NotesEditor", "DatabaseColumnDelete")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <PropertyTip property={property} />
    </div>
  )
}
