/** The calculations under the columns: the chosen one per column, and Calculate on hover in an empty cell. */

import { memo } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Menu, MenuCheckItem, MenuContent, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { Property, View } from "../model/schema"
import { calcLabelKey, calculationsFor } from "./column-edits"
import { columnVar } from "./column-width"
import { formatCalcValue, shownCalcValue } from "./footer-values"

interface FooterRowProps {
  columns: readonly Property[]
  view: View
  /** The values the engine computed for the rows above this footer, by property id. */
  values: Readonly<Record<string, number | null>>
  locale: string
  rowIndex: number
  /** Null when the view is read only: the chosen calculations show, with no menu. */
  onCalculate: ((propertyId: string, calcId: string | null) => void) | null
}

function Chosen({ property, calcId, value, locale }: { property: Property; calcId: string; value: number | null; locale: string }) {
  const t = useT()
  const shown = shownCalcValue(calcId, value)
  return (
    <>
      <span className="truncate text-ink-3">{t("NotesEditor", calcLabelKey(calcId))}</span>
      {shown === null ? null : <span className="truncate tabular-nums text-ink">{formatCalcValue(calcId, shown, property, locale)}</span>}
    </>
  )
}

const CELL = "flex h-full w-full items-center gap-1.5 overflow-hidden px-2.5 text-[13px]"

export const FooterRow = memo(function FooterRow({ columns, view, values, locale, rowIndex, onCalculate }: FooterRowProps) {
  const t = useT()
  return (
    <div role="row" aria-rowindex={rowIndex} data-footer className="group/foot flex h-full">
      {columns.map((property, index) => {
        const stored = view.calcs?.[property.id]
        const offered = calculationsFor(property)
        const calcId = stored !== undefined && offered.includes(stored) ? stored : null
        const shown = calcId === null ? null : <Chosen property={property} calcId={calcId} value={values[property.id] ?? null} locale={locale} />
        return (
          <div key={property.id} role="gridcell" data-column-id={property.id} style={{ width: `var(${columnVar(index)})` }} className="shrink-0">
            {onCalculate === null ? (
              <div className={cn(CELL, property.type === "number" && "justify-end")}>{shown}</div>
            ) : (
              <Menu>
                <MenuTrigger asChild>
                  <button
                    type="button"
                    data-footer-cell
                    className={cn(
                      CELL,
                      "rounded-sm text-ink-3 hover:bg-frame-hover data-[state=open]:bg-frame-hover",
                      property.type === "number" && "justify-end",
                      FOCUS_INSET,
                    )}
                  >
                    {shown ?? (
                      <span className="flex items-center gap-1 opacity-0 transition-opacity duration-[var(--duration-fast)] group-hover/foot:opacity-100 group-focus-within/foot:opacity-100">
                        {t("NotesEditor", "DatabaseColumnCalculate")}
                        <AppIcon name="chevron-down" size={12} />
                      </span>
                    )}
                  </button>
                </MenuTrigger>
                <MenuContent className="w-[220px]">
                  <MenuCheckItem checked={calcId === null} onSelect={() => onCalculate(property.id, null)}>
                    {t("NotesEditor", "DatabaseCalcNone")}
                  </MenuCheckItem>
                  {offered.map((calc) => (
                    <MenuCheckItem key={calc} checked={calcId === calc} onSelect={() => onCalculate(property.id, calc)}>
                      {t("NotesEditor", calcLabelKey(calc))}
                    </MenuCheckItem>
                  ))}
                </MenuContent>
              </Menu>
            )}
          </div>
        )
      })}
    </div>
  )
})
