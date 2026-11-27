import { useEffect, useRef, useState } from "react"

import { BrandLogo } from "@/components/brand/BrandLogo"
import { AppIcon } from "@/components/icon/AppIcon"
import { TrafficLights } from "@/components/shell/chrome/TrafficLights"
import { WindowControls } from "@/components/shell/chrome/WindowControls"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { onTitlebarPointerDown } from "@/lib/window"
import { Z_LAYERS } from "@/lib/z-layers"
import { useSettingValue, useSettingsStore } from "@/settings/store"
import { useDialogStore } from "@/stores/dialog"

import { completeOnboarding, useNeedsFirstRun } from "./first-run"
import { nextStep, previousStep, questionIndex, QUESTIONS, type OnboardingStep } from "./steps"
import { AppearanceStep } from "./steps/AppearanceStep"
import { DoneStep } from "./steps/DoneStep"
import { IdentityStep } from "./steps/IdentityStep"
import { WelcomeStep } from "./steps/WelcomeStep"

/**
 * First-time setup.
 *
 * Not a dialog. A dialog implies something behind it worth going back to, and on a genuine
 * first launch there is nothing there. So this is the window for as long as it runs, which
 * means it has to carry its own titlebar: a takeover that swallows the drag region is one
 * you cannot move, minimize or close.
 *
 * There is no Save button anywhere in it. Every answer writes as it is given, exactly as it
 * would on the settings page it was borrowed from, which is what lets skipping be a real
 * exit instead of an abandoned job.
 */
export function OnboardingWizard() {
  const t = useT()
  const needsFirstRun = useNeedsFirstRun()
  const setValue = useSettingsStore((s) => s.setValue)
  const savedName = useSettingValue("User.DisplayName", "")
  // Dim and disable onboarding while a queued dialog is active.
  const dialogPending = useDialogStore((s) => s.queue.length > 0)

  const [step, setStep] = useState<OnboardingStep>("welcome")
  // Null until the field is touched, so the box picks up the stored name whenever the
  // snapshot lands rather than keeping whatever was loaded at mount, which is nothing.
  const [typed, setTyped] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const exiting = useRef(false)
  const stepBox = useRef<HTMLDivElement>(null)
  const shownStep = useRef(step)
  const [announced, setAnnounced] = useState("")
  const wasLeaving = useRef(false)

  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    const box = stepBox.current
    if (!box) return
    // The name step takes focus itself, so its heading is announced instead.
    if (box.contains(document.activeElement)) {
      setAnnounced(box.querySelector("h1")?.textContent ?? "")
      return
    }
    setAnnounced("")
    box.querySelector<HTMLElement>("h1")?.focus()
  }, [step])

  useEffect(() => {
    if (leaving) {
      wasLeaving.current = true
      return
    }
    if (!wasLeaving.current) return
    wasLeaving.current = false
    if (document.activeElement !== document.body) return
    stepBox.current?.querySelector<HTMLElement>("h1")?.focus()
  }, [leaving])

  if (!needsFirstRun) return null

  const name = typed ?? savedName

  /** The one thing every way out of the name step has in common, forwards, back or skip. */
  async function commitName() {
    if (typed === null) return
    const trimmed = typed.trim()
    if (trimmed.length > 0 && trimmed !== savedName) await setValue("User.DisplayName", trimmed)
  }

  async function go(next: OnboardingStep | null) {
    if (next === null || exiting.current) return
    await commitName()
    if (exiting.current) return
    setStep(next)
  }

  /**
   * The way out, taken by finishing and by skipping alike. Nothing navigates: the shell is
   * already mounted on its landing route behind this, so recording completion is the whole
   * of it, and steering the hash from here would override where the app was told to open.
   */
  async function exit() {
    if (exiting.current) return
    exiting.current = true
    setLeaving(true)
    await commitName()
    await completeOnboarding()
    // The write is optimistic and rolls itself back on failure, and a rolled-back
    // completion leaves this screen up. It has to keep its way out when that happens.
    exiting.current = false
    setLeaving(false)
  }

  const at = questionIndex(step)

  return (
    <div
      aria-hidden={dialogPending}
      className="animate-fade-in fixed inset-0 flex flex-col bg-canvas transition-opacity"
      style={{
        zIndex: Z_LAYERS.onboarding,
        transitionDuration: "var(--duration-normal)",
        opacity: dialogPending ? 0 : 1,
        pointerEvents: dialogPending ? "none" : undefined,
      }}
    >
      <header
        onPointerDown={onTitlebarPointerDown}
        className="drag-region flex shrink-0 items-center justify-between bg-frame pl-3.5"
        style={{ height: "var(--topbar-h)" }}
      >
        <div className="flex items-center">
          <TrafficLights className="-ml-2 mr-1" />
          {/* The icon, not the wordmark: the wordmark is on the welcome screen two inches
              below, and saying it twice makes the second one look like a header that forgot
              it had already introduced itself. */}
          <BrandLogo variant="icon" width={20} height={17} className="pointer-events-none" />
        </div>

        <div className="flex h-full items-center">
          <WindowControls />
        </div>
      </header>

      <div role="status" className="sr-only">
        {announced}
      </div>

      <main className="scroll-thin relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto">
        {at !== -1 && (
          <div
            role="progressbar"
            aria-label={t("Onboarding", "WelcomeSetUp")}
            aria-valuemin={1}
            aria-valuemax={QUESTIONS.length}
            aria-valuenow={at + 1}
            className="mt-[34px] flex h-1 flex-none gap-1.5"
          >
            {QUESTIONS.map((question, index) => (
              <i
                key={question}
                className={cn(
                  "h-1 w-[34px] rounded-[2px] transition-colors duration-[var(--duration-panel)]",
                  index <= at ? "bg-ink" : "bg-frame-active",
                )}
              />
            ))}
          </div>
        )}

        {/* Keyed on the step so each screen animates in rather than swapping in place. */}
        <div
          key={step}
          ref={stepBox}
          className={cn(
            "flex w-[680px] max-w-[calc(100%-64px)] flex-1 animate-[fade-in_var(--duration-fast)_var(--ease-out)] flex-col justify-center pt-10",
            at === -1 ? "pb-[110px]" : "pb-[90px]",
          )}
        >
          {step === "welcome" && (
            <WelcomeStep leaving={leaving} onSetUp={() => void go("you")} onSkip={() => void exit()} />
          )}
          {step === "you" && <IdentityStep name={name} onNameChange={setTyped} onSubmit={() => void go("look")} />}
          {step === "look" && <AppearanceStep />}
          {step === "done" && <DoneStep name={name.trim()} leaving={leaving} onStart={() => void exit()} />}

          {at !== -1 && (
            <div className="mt-9 flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                icon={<AppIcon name="arrow-left" size={15} />}
                className="text-[14px] font-normal text-ink-3"
                onClick={() => void go(previousStep(step))}
              >
                {t("Common", "Back")}
              </Button>
              <span className="flex-1" />
              <Button size="lg" className="rounded-[10px] px-5 text-[15px]" onClick={() => void go(nextStep(step))}>
                {t("Common", "Continue")}
              </Button>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
