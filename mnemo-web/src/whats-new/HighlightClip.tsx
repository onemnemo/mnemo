import { useEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { HighlightMedia } from "./highlights"

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

export function HighlightClip({ media, active }: { media: HighlightMedia; active: boolean }) {
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)

  useEffect(() => {
    const el = video.current
    if (active || !el) return
    el.pause()
    el.currentTime = 0
    setTime(0)
  }, [active])

  function toggle() {
    const el = video.current
    if (!el) return
    if (el.paused) void el.play()?.catch(() => setPlaying(false))
    else el.pause()
  }

  return (
    <div
      className="group/media relative size-full"
      onKeyDown={(e) => {
        if (e.key !== " " || !active) return
        e.preventDefault()
        e.stopPropagation()
        toggle()
      }}
    >
      <video
        ref={video}
        src={media.src}
        poster={media.poster}
        aria-label={media.alt}
        playsInline
        muted
        loop
        preload="metadata"
        className="size-full object-cover"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
      />
      <button
        type="button"
        aria-label={t("App", playing ? "WhatsNewPause" : "WhatsNewPlay")}
        tabIndex={active ? 0 : -1}
        onClick={toggle}
        className="absolute inset-0 grid place-items-center outline-none [&:focus-visible>span]:outline-2 [&:focus-visible>span]:outline-offset-2 [&:focus-visible>span]:outline-accent"
      >
        <span
          className={cn(
            "grid size-14 place-items-center rounded-full bg-media-scrim text-on-media backdrop-blur-md transition-[transform,opacity,background-color] duration-[var(--duration-normal)] ease-out group-hover/media:bg-media-scrim-hover group-active/media:scale-95",
            playing
              ? "scale-90 opacity-0 group-focus-within/media:opacity-100 group-hover/media:opacity-100"
              : "scale-100 opacity-100 group-hover/media:scale-105",
          )}
        >
          <AppIcon name={playing ? "pause" : "play"} size={22} strokeWidth={0} className="fill-current" />
        </span>
      </button>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-media-scrim to-transparent px-4 pb-3 pt-8 text-[12px] tabular-nums text-on-media-dim transition-opacity duration-[var(--duration-normal)]",
          playing ? "opacity-100" : "opacity-0",
        )}
      >
        <span className="w-8">{clock(time)}</span>
        <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-on-media-track">
          <span
            className="block h-full origin-left rounded-full bg-on-media"
            style={{ transform: `scaleX(${duration > 0 ? Math.min(1, time / duration) : 0})` }}
          />
        </span>
        <span className="w-8 text-right">{clock(duration)}</span>
      </div>
    </div>
  )
}
