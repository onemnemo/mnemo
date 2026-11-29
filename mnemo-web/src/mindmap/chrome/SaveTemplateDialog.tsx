import { useEffect, useState } from "react"

import { describeError } from "@/api/error-copy"
import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { toast } from "@/stores/toast"

import { useMindmapCaptureInfo, useSaveMindmapTemplate } from "../api"

export interface SaveTemplateDialogProps {
  mapId: string
  rootId: string | null
  onClose: () => void
}

export function SaveTemplateDialog({ mapId, rootId, onClose }: SaveTemplateDialogProps) {
  const t = useT()
  const mm = (key: string) => t("Mindmap", key)

  const info = useMindmapCaptureInfo(mapId, rootId)
  const save = useSaveMindmapTemplate()

  const [name, setName] = useState("")
  const [levels, setLevels] = useState(1)

  useEffect(() => {
    setName("")
  }, [rootId])

  const available = info.data?.availableLevels ?? 0
  useEffect(() => {
    setLevels(Math.max(1, available))
  }, [available])

  const trimmed = name.trim()
  const nothingStyled = info.isSuccess && available <= 0
  const canSave = trimmed.length > 0 && available > 0 && !save.isPending

  async function commit() {
    if (!rootId || !canSave) {
      return
    }
    try {
      await save.mutateAsync({ mapId, rootId, name: trimmed, levels })
      toast.success(mm("TemplateSaved"), { description: trimmed })
      onClose()
    } catch (error) {
      toast.warning(mm("ErrorTitle"), {
        description: describeError(t, error),
      })
    }
  }

  return (
    <Modal
      open={rootId != null}
      onClose={onClose}
      title={mm("SaveTemplateTitle")}
      subtitle={nothingStyled ? undefined : mm("SaveTemplateDescription")}
      closeLabel={t("Common", "Close")}
      size="sm"
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              {nothingStyled ? t("Common", "Close") : mm("Cancel")}
            </Button>
            {!nothingStyled && (
              <Button disabled={!canSave} onClick={() => void commit()}>
                {mm("Save")}
              </Button>
            )}
          </div>
        </>
      }
    >
      {nothingStyled ? (
        <p className="min-w-0 flex-1 px-5 pb-4 pt-1 text-[13px] text-ink-2">{mm("NothingToCapture")}</p>
      ) : (
        <div className="min-w-0 flex-1 px-5 pb-4 pt-1">
          <div className="flex h-9 items-center rounded-lg bg-frame-hover px-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]">
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={mm("TemplateNamePlaceholder")}
              aria-label={mm("TemplateNamePlaceholder")}
              onKeyDown={(event) => {
                if (event.key === "Enter") void commit()
              }}
              className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
            />
          </div>

          {available > 0 && (
            <div className="mt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[12.5px] font-medium text-ink-2">{mm("LevelsToCapture")}</span>
                <span className="text-[12px] text-ink-3">
                  {tPlural(t, "Mindmap", "LevelsCount", levels)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Array.from({ length: available }, (_, index) => index + 1).map((level) => (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={level === levels}
                    onClick={() => setLevels(level)}
                    className={cn(
                      "h-8 min-w-[42px] rounded-lg px-2 text-[13px] tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
                      level === levels
                        ? "bg-solid text-solid-fg"
                        : "bg-frame-hover text-ink-2 hover:bg-frame-active hover:text-ink",
                    )}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
