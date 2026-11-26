import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { DIALOG_WIDTH } from "@/components/ui/dialog-size"
import { IconButton } from "@/components/ui/icon-button"
import { FOCUS } from "@/components/ui/interaction"
import { Modal } from "@/components/ui/modal"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { ChangelogRelease } from "./changelog"
import { HighlightHero } from "./HighlightHero"
import { baseVersion, type Highlight } from "./highlights"
import { ReleaseNotesView } from "./ReleaseNotesView"

const MAX_HEIGHT = "min(680px, 88vh)"
const NOTES_HEIGHT = 480

type SlideState = "active" | "before" | "after"

function slideState(index: number, step: number): SlideState {
  return index === step ? "active" : index < step ? "before" : "after"
}

interface WhatsNewDialogProps {
  version: string
  highlights: readonly Highlight[]
  notes: ChangelogRelease | null
  /** Another surface owns the window for now, so the dialog sits out and ignores keys. */
  suspended?: boolean
  /** Called once however the dialog closes. */
  onClose: () => void
}

/**
 * The highlights of one release, one step at a time. "See release notes" swaps the contents for
 * the notes and Back returns, so there is only ever one dialog on screen.
 */
export function WhatsNewDialog({ version, highlights, notes, suspended = false, onClose }: WhatsNewDialogProps) {
  const t = useT()
  const [step, setStep] = useState(0)
  const [view, setView] = useState<"update" | "notes">("update")
  const [height, setHeight] = useState<number | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)

  const many = highlights.length > 1
  const last = step >= highlights.length - 1
  const hasMedia = highlights.some((h) => h.media)
  const shown = baseVersion(version)

  const go = useCallback(
    (to: number) => setStep(Math.max(0, Math.min(highlights.length - 1, to))),
    [highlights.length],
  )

  function showNotes() {
    setHeight(body.current?.offsetHeight ?? null)
    setView("notes")
    // Two frames, so the browser has painted the measured height before it is asked to change.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setHeight(Math.min(NOTES_HEIGHT, window.innerHeight - 64))),
    )
  }

  function showUpdate() {
    setView("update")
    setHeight(null)
  }

  // A task later, so the Modal has taken note of the control that opened the dialog first. Not
  // while suspended, when the dialog is invisible and should not hold focus.
  useEffect(() => {
    if (suspended || view !== "update") return
    const timer = window.setTimeout(() => primary.current?.focus({ preventScroll: true }), 0)
    return () => window.clearTimeout(timer)
  }, [suspended, view])

  useEffect(() => {
    if (suspended) return
    function onKeyDown(e: KeyboardEvent) {
      if (view !== "update" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target instanceof HTMLElement ? e.target : null
      if (e.key === "ArrowRight") {
        e.preventDefault()
        go(step + 1)
      } else if (e.key === "ArrowLeft") {
        e.preventDefault()
        go(step - 1)
      } else if (e.key === "Enter" && !target?.closest("button, a")) {
        e.preventDefault()
        primary.current?.click()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [view, step, go, suspended])

  return (
    <Modal
      open
      bare
      closeButton={false}
      // Escape in the notes goes back to the highlights, as the Back button's own press does.
      onClose={view === "notes" ? showUpdate : onClose}
      onBackdropClick={onClose}
      title={t("App", "WhatsNewTitle", { version: shown })}
      suspended={suspended}
      surface={{
        style: {
          width: DIALOG_WIDTH.md,
          maxHeight: MAX_HEIGHT,
          height: height ?? undefined,
          transition: "height var(--duration-panel) ease-out",
        },
      }}
    >
      {view === "notes" ? (
        <ReleaseNotesView version={shown} notes={notes} onBack={showUpdate} onClose={onClose} />
      ) : (
        <div
          ref={body}
          className="flex min-h-0 flex-1 animate-[fade-in_var(--duration-normal)_ease-out] flex-col"
          key="update"
        >
          {hasMedia ? (
            <div
              className="relative aspect-video flex-none overflow-hidden bg-canvas-sunken"
              style={{
                backgroundImage:
                  "radial-gradient(110% 90% at 50% -10%, color-mix(in oklab, var(--accent) 15%, transparent), transparent 70%)",
              }}
            >
              {highlights.map((h, i) => (
                <Slide key={h.id} state={slideState(i, step)} axis="x">
                  {h.media ? <HighlightHero media={h.media} active={i === step} /> : null}
                </Slide>
              ))}
              <span className="pointer-events-none absolute left-3.5 top-3.5 inline-flex h-6 items-center rounded-full bg-black/45 px-2.5 text-[12px] font-medium text-white backdrop-blur-md">
                {t("App", "WhatsNewBadge", { version: shown })}
              </span>
              <button
                type="button"
                aria-label={t("Common", "Close")}
                onClick={onClose}
                className={cn(
                  "absolute right-3 top-3 grid size-8 place-items-center rounded-full bg-black/45 text-white backdrop-blur-md transition-[background-color,transform] duration-[var(--duration-fast)] hover:bg-black/65 active:scale-95",
                  FOCUS,
                )}
              >
                <AppIcon name="x" size={16} />
              </button>
            </div>
          ) : null}

          <div className={cn("relative px-6", hasMedia ? "pt-5" : "pt-6")}>
            {hasMedia ? null : (
              <>
                <div className="mb-2 text-[12.5px] text-ink-3">{t("App", "WhatsNewEyebrow", { version: shown })}</div>
                <IconButton
                  label={t("Common", "Close")}
                  icon="x"
                  onClick={onClose}
                  className="absolute right-3.5 top-3.5"
                />
              </>
            )}
            <div className="grid" aria-live="polite">
              {highlights.map((h, i) => (
                <Slide key={h.id} state={slideState(i, step)} axis="y" className="[grid-area:1/1]">
                  <HighlightText highlight={h} hasMedia={hasMedia} />
                </Slide>
              ))}
            </div>
          </div>

          <footer className="relative mt-auto flex items-center gap-3 px-6 pb-5 pt-5">
            <button
              type="button"
              onClick={showNotes}
              className={cn(
                "group/link -ml-1.5 inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[14px] text-ink-2 transition-colors duration-[var(--duration-fast)] hover:text-ink active:text-ink-3",
                FOCUS,
              )}
            >
              {t("App", "WhatsNewSeeNotes")}
              <AppIcon
                name="arrow-right"
                size={14}
                className="-ml-1 -translate-x-1 opacity-0 transition-[opacity,transform] duration-[var(--duration-fast)] group-focus-visible/link:translate-x-0 group-focus-visible/link:opacity-100 group-hover/link:translate-x-0 group-hover/link:opacity-100"
              />
            </button>
            {many ? (
              <div
                role="group"
                aria-label={t("App", "WhatsNewHighlights")}
                className="absolute left-1/2 flex -translate-x-1/2 items-center"
              >
                {highlights.map((h, i) => (
                  <button
                    key={h.id}
                    type="button"
                    aria-current={i === step || undefined}
                    aria-label={t("App", "WhatsNewStep", { index: i + 1, total: highlights.length, title: h.title })}
                    tabIndex={-1}
                    onClick={() => go(i)}
                    className={cn("group/dot grid h-6 place-items-center rounded-full px-[3px]", FOCUS)}
                  >
                    <span
                      className={cn(
                        "h-1.5 rounded-full transition-[width,background-color] duration-[var(--duration-normal)] ease-out",
                        i === step ? "w-[18px] bg-ink" : "w-1.5 bg-ink-4 group-hover/dot:bg-ink-3",
                      )}
                    />
                  </button>
                ))}
              </div>
            ) : null}
            <span className="flex-1" />
            {many ? (
              <Button
                variant="ghost"
                size="lg"
                onClick={() => go(step - 1)}
                tabIndex={step === 0 ? -1 : 0}
                aria-hidden={step === 0 || undefined}
                className={cn(
                  "transition-[opacity,transform] duration-[var(--duration-normal)]",
                  step === 0 && "pointer-events-none translate-x-1 opacity-0",
                )}
              >
                {t("Common", "Back")}
              </Button>
            ) : null}
            <Button
              ref={primary}
              size="lg"
              className="min-w-[84px]"
              trailing={many && !last ? <AppIcon name="arrow-right" size={14} /> : undefined}
              onClick={() => (last ? onClose() : go(step + 1))}
            >
              {last ? t("App", "WhatsNewGotIt") : t("Common", "Next")}
            </Button>
          </footer>
        </div>
      )}
    </Modal>
  )
}

function Slide({
  state,
  axis,
  children,
  className,
}: {
  state: SlideState
  axis: "x" | "y"
  children: ReactNode
  className?: string
}) {
  const off =
    axis === "x"
      ? state === "before"
        ? "-translate-x-6"
        : "translate-x-6"
      : state === "before"
        ? "-translate-y-1"
        : "translate-y-1"
  return (
    <div
      aria-hidden={state !== "active" || undefined}
      inert={state !== "active"}
      className={cn(
        "transition-[opacity,transform] duration-[var(--duration-slow)] ease-out",
        axis === "x" && "absolute inset-0",
        state === "active" ? "opacity-100" : cn("pointer-events-none opacity-0", off),
        className,
      )}
    >
      {children}
    </div>
  )
}

function HighlightText({ highlight, hasMedia }: { highlight: Highlight; hasMedia: boolean }) {
  return (
    <div>
      <h2 className="text-[20px] font-semibold leading-[26px] tracking-[-0.015em]">{highlight.title}</h2>
      {highlight.description ? (
        <p className={cn("mt-1.5 max-w-[470px] text-[14px] leading-[21px] text-ink-3", hasMedia && "min-h-[42px]")}>
          {highlight.description}
        </p>
      ) : null}
      {highlight.bullets?.length ? (
        <ul className="mt-4 flex flex-col gap-2">
          {highlight.bullets.map((bullet) => (
            <li key={bullet} className="flex items-baseline gap-2.5 text-[14px] leading-5 text-ink-2">
              <span aria-hidden className="mt-[7px] size-1 flex-none rounded-full bg-ink-4" />
              {bullet}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
