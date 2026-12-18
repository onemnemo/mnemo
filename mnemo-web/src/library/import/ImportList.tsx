import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { packageTooNew } from "@/components/transfer/import-queue"
import { ImportPanel } from "@/components/transfer/ImportPanel"
import { FOCUS } from "@/components/ui/interaction"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { describeImport } from "./describe"
import { PAYLOAD_OF } from "./route"
import type { ImportRow, LibraryImport } from "./useLibraryImport"

const KIND_KEY: Record<"database" | "cards", string> = { database: "ImportAsDatabase", cards: "ImportAsFlashcards" }

export function ImportList({
  imports,
  locked,
  dropCount,
  reading,
  folders,
  marked,
  onBrowse,
  conflict,
}: {
  imports: LibraryImport
  locked: boolean
  dropCount: number | null
  reading?: boolean
  folders?: boolean
  /** A note for rows that collide with what is already here. */
  marked?: (row: ImportRow) => string | null
  onBrowse: () => void
  conflict?: ReactNode
}) {
  const t = useT()

  return (
    <ImportPanel
      queue={imports.rows}
      describe={(row) => [describeImport(t, row), marked?.(row) ?? null].filter(Boolean).join(" · ") || null}
      lead={(row) =>
        row.switchable === "database" || row.switchable === "cards" ? (
          <KindMenu kind={row.switchable} disabled={locked} onSwitch={() => imports.switchKind(row.key)} />
        ) : null
      }
      warning={(row) =>
        row.status === "rejected" && !row.notes && row.parts.some(({ sink, row: part }) => sink !== "database" && packageTooNew(part, PAYLOAD_OF[sink]))
          ? t("Common", "TransferEvidenceTooNew")
          : null
      }
      refused={imports.refused}
      overflow={imports.overflow}
      empty={imports.empty}
      locked={locked}
      dropCount={dropCount}
      reading={reading}
      folders={folders}
      onBrowse={onBrowse}
      onRemove={(key) => !locked && imports.remove(key)}
      conflict={conflict}
    />
  )
}

function KindMenu({ kind, disabled, onSwitch }: { kind: "database" | "cards"; disabled: boolean; onSwitch: () => void }) {
  const t = useT()
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={t("Common", "ImportAsFormat", { 0: t("Common", KIND_KEY[kind]) })}
          className={cn(
            "-mx-1 inline-flex h-5 shrink-0 items-center gap-0.5 rounded px-1 text-text-secondary transition-colors",
            "hover:bg-frame-hover hover:text-text-primary data-[state=open]:bg-frame-hover data-[state=open]:text-text-primary",
            "disabled:pointer-events-none",
            FOCUS,
          )}
        >
          {t("Common", KIND_KEY[kind])}
          <AppIcon name="common/chevron-down" size={12} className="text-text-tertiary" />
        </button>
      </MenuTrigger>
      <MenuContent align="start">
        <MenuRadioGroup value={kind} onValueChange={(next) => next !== kind && onSwitch()}>
          <MenuRadioItem value="database">{t("Common", "ImportAsDatabase")}</MenuRadioItem>
          <MenuRadioItem value="cards">{t("Common", "ImportAsFlashcards")}</MenuRadioItem>
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}
