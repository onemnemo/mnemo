import { useEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { HighlightMedia } from "./highlights"

const DRAWN_SECONDS = 12

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

/** A still, or a clip that plays in place under a thin control bar. */
export function HighlightHero({ media, active }: { media: HighlightMedia; active: boolean }) {
  if (media.kind === "image") {
    if (media.art) return <div role="img" aria-label={media.alt} className="size-full">{media.art(false)}</div>
    return <img src={media.src} alt={media.alt} className="size-full object-cover" />
  }
  return <Clip media={media} active={active} />
}

function Clip({ media, active }: { media: HighlightMedia; active: boolean }) {
  const t = useT()
  const video = useRef<HTMLVideoElement>(null)
  const drawn = media.art !== undefined
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)

  // A clip that is no longer the one on screen stops and returns to its first frame.
  useEffect(() => {
    const el = video.current
    if (active || !el) return
    el.pause()
    el.currentTime = 0
    setTime(0)
  }, [active])

  // A drawn clip has no file to play, so a timer stands in for one.
  useEffect(() => {
    if (!drawn || !playing) return
    const id = window.setInterval(() => {
      setTime((v) => {
        if (v + 0.1 < DRAWN_SECONDS) return v + 0.1
        setPlaying(false)
        return 0
      })
    }, 100)
    return () => window.clearInterval(id)
  }, [drawn, playing])

  useEffect(() => {
    if (drawn) setDuration(DRAWN_SECONDS)
  }, [drawn])

  function toggle() {
    if (drawn) {
      setPlaying((p) => !p)
      return
    }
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
      {media.art ? (
        <div role="img" aria-label={media.alt} className="size-full">
          {media.art(playing)}
        </div>
      ) : (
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
      )}
      <button
        type="button"
        aria-label={t("App", playing ? "WhatsNewPause" : "WhatsNewPlay")}
        tabIndex={active ? 0 : -1}
        onClick={toggle}
        className="absolute inset-0 grid place-items-center outline-none [&:focus-visible>span]:outline-2 [&:focus-visible>span]:outline-offset-2 [&:focus-visible>span]:outline-accent"
      >
        <span
          className={cn(
            "grid size-14 place-items-center rounded-full bg-black/55 text-white backdrop-blur-md transition-[transform,opacity,background-color] duration-[var(--duration-normal)] ease-out group-hover/media:bg-black/70 group-active/media:scale-95",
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
          "pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/45 to-transparent px-4 pb-3 pt-8 text-[12px] tabular-nums text-white/85 transition-opacity duration-[var(--duration-normal)]",
          playing ? "opacity-100" : "opacity-0",
        )}
      >
        <span className="w-8">{clock(time)}</span>
        <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
          <span
            className="block h-full origin-left rounded-full bg-white"
            style={{ transform: `scaleX(${duration > 0 ? Math.min(1, time / duration) : 0})` }}
          />
        </span>
        <span className="w-8 text-right">{clock(duration)}</span>
      </div>
    </div>
  )
}
