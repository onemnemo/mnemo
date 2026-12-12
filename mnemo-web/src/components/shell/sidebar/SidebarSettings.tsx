import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { MODES, type Preferences } from "./navigation"

export function SidebarSettings({ settings, onChange }: {
  settings: Preferences
  onChange: (next: Preferences) => void
}) {
  const t = useT()
  const sb = (key: string) => t("Sidebar", key)
  const { hidden, layout } = settings
  const modules = MODES.slice(1)
  const title = sb("Customize")

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={title}
          title={title}
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-frame-hover hover:text-ink data-[state=open]:bg-frame-active",
            FOCUS_INSET,
          )}
        >
          <AppIcon name="ellipsis" size={16} />
        </button>
      </PopoverTrigger>
      <PopoverContent label={title} side="right" className="w-80 max-w-[calc(100vw-16px)] overflow-y-auto p-0 text-[13.5px]">
        <div className="flex items-center justify-between gap-2 pb-2 pl-3.5 pr-2 pt-2">
          <h2 className="font-medium">{title}</h2>
          <PopoverClose asChild>
            <button
              type="button"
              aria-label={t("Common", "Close")}
              className={cn("grid size-6 place-items-center rounded-md text-ink-3 hover:bg-frame-hover hover:text-ink", FOCUS_INSET)}
            >
              <AppIcon name="x" size={14} />
            </button>
          </PopoverClose>
        </div>
        <Segmented<Preferences["layout"]>
          className="mx-3 mb-3 [&_button]:flex-auto [&_button]:px-2"
          label={sb("ModesLabel")}
          value={layout}
          options={[
            { value: "dropdown", label: sb("Dropdown") },
            { value: "list", label: sb("List") },
            { value: "compact", label: t("Settings", "Compact") },
          ]}
          onChange={(next) => onChange({ ...settings, layout: next })}
        />
        <div className="border-t border-line px-3.5 pb-3 pt-2" role="group" aria-label={sb("Modules")}>
          {modules.map(({ value, icon, label }) => {
            const visible = !hidden.includes(value)
            return (
              <div key={value} className="flex h-9 items-center gap-2.5">
                <AppIcon name={icon} size={16} className="text-ink-3" />
                <span className="flex-1">{sb(label)}</span>
                <Switch
                  checked={visible}
                  disabled={visible && hidden.length === modules.length - 1}
                  label={sb(label)}
                  onChange={(show) => onChange({
                    ...settings,
                    hidden: show ? hidden.filter((item) => item !== value) : [...hidden, value],
                  })}
                />
              </div>
            )
          })}
          <p className="mt-2 text-[12px] leading-[17px] text-ink-3">{sb("VisibilityHint")}</p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
