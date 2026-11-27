import { AppIcon } from "@/components/icon/AppIcon"
import { Keycap } from "@/components/ui/keycap"
import { useT } from "@/i18n/useT"

import { keepCanvasFocus } from "../chrome/keep-canvas-focus"
import { FindField, findCountText } from "./FindField"
import { FindSteps } from "./FindSteps"
import type { MindmapFind } from "./useMindmapFind"

/** Find in the page bar: the field takes the place of the map's tools until Escape brings them back. */
export function FindPageBarField({ find }: { find: MindmapFind }) {
  const t = useT()
  return (
    <div
      role="search"
      aria-label={t("Mindmap", "FindInMap")}
      className="flex h-8 w-[420px] max-w-full items-center gap-1.5 rounded-lg bg-frame-hover pl-2.5 pr-1 shadow-[0_0_0_2px_var(--accent)]"
    >
      <AppIcon name="common/search" size={15} className="shrink-0 text-ink-3" />
      <FindField find={find} />
      <span className="whitespace-nowrap text-[12.5px] tabular-nums text-ink-3" aria-live="polite">
        {findCountText(find, t)}
      </span>
      <FindSteps find={find} />
      <button
        type="button"
        {...keepCanvasFocus}
        onClick={find.close}
        aria-label={t("Mindmap", "FindClose")}
        title={t("Mindmap", "FindClose")}
        className="rounded-[5px] outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Keycap chord="Escape" flat />
      </button>
    </div>
  )
}
