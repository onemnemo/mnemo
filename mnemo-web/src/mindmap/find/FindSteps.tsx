import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"

import { barIconButton } from "@/components/shell/pagebar/bar-button"
import { keepCanvasFocus } from "../chrome/keep-canvas-focus"
import type { MindmapFind } from "./useMindmapFind"

/** Previous and next. A press leaves the keyboard in the field. */
export function FindSteps({ find }: { find: MindmapFind }) {
  const t = useT()
  return (
    <>
      <button
        type="button"
        {...keepCanvasFocus}
        disabled={find.count === 0}
        onClick={find.previous}
        aria-label={t("Mindmap", "FindPrevious")}
        title={t("Mindmap", "FindPrevious")}
        className={barIconButton()}
      >
        <AppIcon name="common/chevron-up" size={16} />
      </button>
      <button
        type="button"
        {...keepCanvasFocus}
        disabled={find.count === 0}
        onClick={find.next}
        aria-label={t("Mindmap", "FindNext")}
        title={t("Mindmap", "FindNext")}
        className={barIconButton()}
      >
        <AppIcon name="common/chevron-down" size={16} />
      </button>
    </>
  )
}
