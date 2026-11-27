import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"

import { ShortcutList } from "./ShortcutList"

/** The closing statement. No Save button, because nothing was waiting on one. */
export function DoneStep({ name, leaving, onStart }: { name: string; leaving: boolean; onStart: () => void }) {
  const t = useT()

  return (
    <div className="flex flex-col items-center text-center">
      <h1
        tabIndex={-1}
        className="m-0 mb-9 break-words text-balance text-[34px] font-[750] leading-[1.15] tracking-[-0.025em] text-ink outline-none"
      >
        {name ? t("Onboarding", "DoneTitleNamed", { 0: name }) : t("Onboarding", "DoneTitle")}
      </h1>

      <ShortcutList />

      <Button
        size="lg"
        className="mt-[30px] h-11 rounded-[11px] px-6 text-[15.5px]"
        disabled={leaving}
        onClick={onStart}
      >
        {t("Onboarding", "DoneStart")}
      </Button>
    </div>
  )
}
