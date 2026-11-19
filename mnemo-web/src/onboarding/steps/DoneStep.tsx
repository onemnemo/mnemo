import { Button } from "@/components/ui/button"
import { Keycap } from "@/components/ui/keycap"
import { useT } from "@/i18n/useT"
import { firstChord, useKeybindStore } from "@/keybinds/store"

/** The shortcuts shown, in order. Each label is the action's own name in the keyboard settings. */
const KEYS = ["global.search", "tabs.new", "global.commands"] as const

function Keys() {
  const t = useT()
  const byAction = useKeybindStore((s) => s.byAction)
  const rows = KEYS.map((action) => [action, firstChord(byAction[action])] as const).filter(
    (row): row is readonly [(typeof KEYS)[number], string] => row[1] !== undefined,
  )
  if (rows.length === 0) return null

  return (
    <div className="flex w-[380px] max-w-full flex-col gap-1 text-left">
      <p className="mb-1.5 text-[12.5px] font-medium text-ink-3">{t("Onboarding", "KeysTitle")}</p>
      {rows.map(([action, chord]) => (
        <div key={action} className="flex h-[46px] items-center gap-3.5 rounded-[11px] bg-frame px-4 font-medium text-ink">
          <Keycap chord={chord} className="min-w-[106px]" />
          {t("Keybinds", action)}
        </div>
      ))}
    </div>
  )
}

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

      <Keys />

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
