import { useEffect, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { windowPlatform } from "@/lib/platform"
import { cn } from "@/lib/utils"
import { closeWindow, minimizeWindow, onMaximizeChange, toggleMaximizeWindow } from "@/lib/window"

function useWindowActions() {
  const t = useT()
  const [maximized, setMaximized] = useState(false)
  useEffect(() => onMaximizeChange(setMaximized), [])

  return [
    { key: "minimize", label: t("Topbar", "MinimizeTooltip"), run: minimizeWindow },
    {
      key: "maximize",
      label: maximized ? t("Topbar", "RestoreTooltip") : t("Topbar", "MaximizeTooltip"),
      run: toggleMaximizeWindow,
      maximized,
    },
    { key: "close", label: t("Topbar", "CloseTooltip"), run: closeWindow },
  ] as const
}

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
            "no-drag grid place-items-center text-ink-3 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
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

/** The macOS lights at the window's left edge. Draws nothing on other platforms. */
export function TrafficLights({ className }: { className?: string }) {
  const platform = windowPlatform()
  const actions = useWindowActions()
  const [hovered, setHovered] = useState(false)
  if (platform !== "mac") return null

  const colours = { close: "#ff5f57", minimize: "#febc2e", maximize: "#28c840" }
  const glyphs = { close: "✕", minimize: "−", maximize: "+" }
  const ordered = [actions[2], actions[0], actions[1]]

  return (
    <div
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={cn("no-drag flex shrink-0 items-center gap-2 self-center pl-3 pr-2", className)}
    >
      {ordered.map((action) => (
        <button
          key={action.key}
          type="button"
          aria-label={action.label}
          title={action.label}
          onClick={action.run}
          className="grid size-3 place-items-center rounded-full"
          style={{ backgroundColor: colours[action.key] }}
        >
          <span
            className={`text-[7px] font-bold leading-none text-black/55 transition-opacity ${hovered ? "opacity-100" : "opacity-0"}`}
            style={{ transitionDuration: "var(--duration-fast)" }}
            aria-hidden
          >
            {action.key === "maximize" && action.maximized ? "–" : glyphs[action.key]}
          </span>
        </button>
      ))}
    </div>
  )
}
