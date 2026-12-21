/** The Edit property submenu of the column menu: the settings of a number, date or status property. */

import type { EditDatabasePropertyDto } from "@/api/types"
import { MenuCheckItem, MenuSeparator, MenuSubMenu } from "@/components/ui/menu"
import { intlLocale } from "@/i18n/intl-locale"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import type { Property } from "../model/schema"
import { currencyName, currencySymbol, CURRENCIES, MAX_UNIT, unitFrom } from "./currencies"
import { currencyOf, DATE_FORMATS, dateFormatOf, decimalsOf, numberFormatOf, unitOf } from "./format"
import { MenuTextField } from "./MenuTextField"
import { liveOptions, statusDefaultId, statusGroupOf } from "./option-list"
import { STATUS_GLYPH } from "./status-glyph"

const NUMBER_LABEL = { plain: "DatabaseNumberPlain", separators: "DatabaseNumberSeparators", percent: "DatabaseNumberPercent" } as const
const PLAIN_FORMATS = ["plain", "separators", "percent"] as const
const DATE_LABEL = { medium: "DatabaseDateFormatMedium", iso: "DatabaseDateFormatIso" } as const
const DECIMALS = [0, 1, 2, 3, 4, 5] as const

/** Nothing for a type with no settings. Created and edited have none: the host takes formats on date only. */
export function PropertySettingsMenu({ property, onEdit }: { property: Property; onEdit: (change: EditDatabasePropertyDto) => void }) {
  const t = useT()
  const locale = intlLocale(useI18nStore((state) => state.language))
  const label = (key: string) => t("NotesEditor", key)
  const config = property.config
  if (property.type === "number") {
    const format = numberFormatOf(config)
    const decimals = decimalsOf(config)
    const currency = format === "currency" ? currencyOf(config) : undefined
    const unit = format === "unit" ? unitOf(config) : undefined
    const currencies = currency === undefined || CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES]
    const setUnit = (text: string) => {
      const next = unitFrom(text)
      if (next !== "") onEdit({ set: { format: "unit", unit: next } })
      else if (text === "" && unit !== undefined) onEdit({ set: { format: "plain" }, clear: ["unit"] })
    }
    const formatHint = currency !== undefined ? currencyName(currency, locale) : (unit ?? label(NUMBER_LABEL[PLAIN_FORMATS.find((plain) => plain === format) ?? "plain"]))
    return (
      <MenuSubMenu label={label("DatabaseColumnEditProperty")} icon="settings-2">
        <MenuSubMenu label={label("DatabaseNumberFormat")} hint={formatHint}>
          {PLAIN_FORMATS.map((choice) => (
            <MenuCheckItem key={choice} checked={format === choice} onSelect={() => onEdit({ set: { format: choice } })}>
              {label(NUMBER_LABEL[choice])}
            </MenuCheckItem>
          ))}
          <MenuSubMenu label={label("DatabaseNumberUnit")} hint={unit}>
            <MenuTextField
              initial={unit ?? ""}
              label={label("DatabaseNumberUnit")}
              placeholder={label("DatabaseNumberUnitExample")}
              maxLength={MAX_UNIT}
              onCommit={setUnit}
            />
          </MenuSubMenu>
          <MenuSeparator />
          {currencies.map((code) => (
            <MenuCheckItem key={code} checked={currency === code} hint={currencySymbol(code, locale)} onSelect={() => onEdit({ set: { format: "currency", currency: code } })}>
              {currencyName(code, locale)}
            </MenuCheckItem>
          ))}
        </MenuSubMenu>
        <MenuSubMenu label={label("DatabaseDecimals")} hint={decimals === undefined ? label("DatabaseDecimalsDefault") : String(decimals)}>
          <MenuCheckItem checked={decimals === undefined} onSelect={() => onEdit({ clear: ["decimals"] })}>
            {label("DatabaseDecimalsDefault")}
          </MenuCheckItem>
          {DECIMALS.map((places) => (
            <MenuCheckItem key={places} checked={decimals === places} onSelect={() => onEdit({ set: { decimals: places } })}>
              {new Intl.NumberFormat(locale, { minimumFractionDigits: places, maximumFractionDigits: places }).format(1)}
            </MenuCheckItem>
          ))}
        </MenuSubMenu>
      </MenuSubMenu>
    )
  }
  if (property.type === "date") {
    const format = dateFormatOf(config)
    const hour12 = config?.hour12
    return (
      <MenuSubMenu label={label("DatabaseColumnEditProperty")} icon="settings-2">
        <MenuSubMenu label={label("DatabaseDateFormat")} hint={label(DATE_LABEL[format])}>
          {DATE_FORMATS.map((choice) => (
            <MenuCheckItem key={choice} checked={format === choice} onSelect={() => onEdit({ set: { format: choice } })}>
              {label(DATE_LABEL[choice])}
            </MenuCheckItem>
          ))}
        </MenuSubMenu>
        <MenuSubMenu label={label("DatabaseTimeFormat")} hint={hour12 === undefined ? undefined : label(hour12 ? "DatabaseTime12" : "DatabaseTime24")}>
          <MenuCheckItem checked={hour12 === true} onSelect={() => onEdit({ set: { hour12: true } })}>
            {label("DatabaseTime12")}
          </MenuCheckItem>
          <MenuCheckItem checked={hour12 === false} onSelect={() => onEdit({ set: { hour12: false } })}>
            {label("DatabaseTime24")}
          </MenuCheckItem>
        </MenuSubMenu>
      </MenuSubMenu>
    )
  }
  if (property.type === "status") {
    const current = statusDefaultId(property)
    return (
      <MenuSubMenu label={label("DatabaseColumnEditProperty")} icon="settings-2">
        <MenuSubMenu label={label("DatabaseDefaultStatus")}>
          {liveOptions(property).map((option) => (
            <MenuCheckItem
              key={option.id}
              icon={STATUS_GLYPH[statusGroupOf(option)]}
              checked={current === option.id}
              onSelect={() => onEdit({ set: { default: option.id } })}
            >
              {option.name || label("DatabaseOptionUnnamed")}
            </MenuCheckItem>
          ))}
        </MenuSubMenu>
      </MenuSubMenu>
    )
  }
  return null
}
