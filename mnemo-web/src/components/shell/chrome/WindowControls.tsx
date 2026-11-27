import { AppIcon } from "@/components/icon/AppIcon"
import { windowPlatform } from "@/lib/platform"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"

import { useWindowActions } from "./useWindowActions"

/**
 * The window buttons for the platform, drawn by us because the window has no OS titlebar.
 *
 * Windows gets square buttons and Linux round ones, both on the right with close in the
 * corner. macOS keeps its buttons on the left, drawn by TrafficLights, so this draws nothing there.
 */
export function WindowControls() {
  const platform = windowPlatform()
  const actions = useWindowActions()
  if (platform === "mac") return null
  const round = platform === "linux"

  return (
    <div className={cn("flex shrink-0", round ? "items-center gap-2 self-center pl-2 pr-3.5" : "items-stretch self-stretch")}>
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          aria-label={action.label}
          title={action.label}
          onClick={action.run}
          className={cn(
            "no-drag grid place-items-center text-ink-3",
            FOCUS_INSET,
            round && "size-6 rounded-full bg-frame-hover transition-colors hover:bg-frame-active hover:text-ink",
            !round && "w-[46px]",
            !round && (action.key === "close"
              ? "hover:bg-[var(--caption-close)] hover:text-[var(--caption-close-fg)]"
              : "transition-colors hover:bg-frame-hover hover:text-ink"),
          )}
          style={action.key === "close" && !round ? undefined : { transitionDuration: "var(--duration-fast)" }}
        >
          <AppIcon
            name={action.key === "minimize" ? "minus" : action.key === "close" ? "x" : action.maximized ? "copy" : "square"}
            size={round ? 13 : 15}
          />
        </button>
      ))}
    </div>
  )
}
