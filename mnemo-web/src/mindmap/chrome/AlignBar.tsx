import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"

import type { AlignOp } from "../edit/align"
import { FloatBar, Sep, Slot } from "./bits"
import { ALIGNS, DISTRIBUTES } from "./choices"

export interface AlignControl {
  canDistribute: boolean
  apply: (op: AlignOp) => void
}

// Each control is one action with no state. The bar never shows one as active.
export function AlignBar({ align, leading }: { align: AlignControl; leading?: ReactNode }) {
  const t = useT()

  return (
    <FloatBar>
      {leading ? (
        <>
          {leading}
          <Sep />
        </>
      ) : null}

      {ALIGNS.map((entry) => (
        <Slot key={entry.op} label={t("Mindmap", entry.key)} onClick={() => align.apply(entry.op)}>
          <AppIcon name={entry.icon} size={15} strokeWidth={1.7} />
        </Slot>
      ))}

      <Sep />

      {DISTRIBUTES.map((entry) => (
        <Slot
          key={entry.op}
          label={t("Mindmap", entry.key)}
          disabled={!align.canDistribute}
          onClick={() => align.apply(entry.op)}
        >
          <AppIcon name={entry.icon} size={15} strokeWidth={1.7} />
        </Slot>
      ))}
    </FloatBar>
  )
}
