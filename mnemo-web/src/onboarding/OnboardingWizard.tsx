import { useEffect, useRef, useState } from "react"

import { BrandLogo } from "@/components/brand/BrandLogo"
import { TrafficLights } from "@/components/shell/chrome/TrafficLights"
import { WindowControls } from "@/components/shell/chrome/WindowControls"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { onTitlebarPointerDown } from "@/lib/window"
import { Z_LAYERS } from "@/lib/z-layers"
import { useSettingValue, useSettingsStore } from "@/settings/store"
import { useDialogStore } from "@/stores/dialog"

import { completeOnboarding, useNeedsFirstRun } from "./first-run"
import { AppPreview } from "./preview/AppPreview"
import { SidebarPreview } from "./preview/SidebarPreview"
import { Stage } from "./preview/Stage"
import { nextStep, previousStep, type OnboardingStep } from "./steps"
import { AppearanceStep } from "./steps/AppearanceStep"
import { DoneStep } from "./steps/DoneStep"
import { IdentityStep } from "./steps/IdentityStep"
import { Dots, StepNav } from "./steps/kit"
import { WelcomeStep } from "./steps/WelcomeStep"

export function OnboardingWizard() {
  const t = useT()
  const needsFirstRun = useNeedsFirstRun()
  const setValue = useSettingsStore((s) => s.setValue)
  const savedName = useSettingValue("User.DisplayName", "")
  const dialogPending = useDialogStore((s) => s.queue.length > 0)

  const [step, setStep] = useState<OnboardingStep>("welcome")
  // Null until touched so the stored name shows when the snapshot arrives.
  const [typed, setTyped] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const exiting = useRef(false)
  const stepBox = useRef<HTMLDivElement>(null)
  const shownStep = useRef(step)
  const [announced, setAnnounced] = useState("")
  const [menuLayer, setMenuLayer] = useState<HTMLElement | null>(null)
  const wasLeaving = useRef(false)

  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    const box = stepBox.current
    if (!box) return
    // The name step keeps focus. Its heading is announced instead.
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

  // Only records completion because the shell is already on its start route.
  async function exit() {
    if (exiting.current) return
    exiting.current = true
    setLeaving(true)
    await commitName()
    await completeOnboarding()
    // The write is optimistic so a rollback keeps this screen up and its exit working.
    exiting.current = false
    setLeaving(false)
  }

  const split = step === "you" || step === "look"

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
          <BrandLogo variant="icon" width={20} height={16} className="pointer-events-none" />
        </div>

        <div className="flex h-full items-center">
          <WindowControls />
        </div>
      </header>

      <div role="status" className="sr-only">
        {announced}
      </div>

      <main className="relative flex min-h-0 flex-1">
        {/* Outside the keyed box so the dots slide between steps. */}
        <div
          className={cn(
            "pointer-events-none absolute top-[18px] z-[1] translate-x-1/2 transition-[right] duration-[var(--duration-panel)] ease-[var(--ease-out)]",
            split ? "right-[25.75%] max-[820px]:right-1/2" : "right-1/2",
          )}
        >
          <Dots step={step} />
        </div>
        {/* Keyed on the step so each screen animates in. */}
        <div
          key={step}
          ref={stepBox}
          className="flex min-h-0 flex-1 animate-[fade-in_var(--duration-fast)_var(--ease-out)]"
        >
          {split ? (
            <>
              <div className="relative mb-3.5 ml-3.5 mt-1 min-w-0 flex-1 overflow-hidden rounded-[14px] bg-canvas-sunken max-[820px]:hidden">
                {/* The preview is a picture, so it grows a little with the panel. Text elsewhere keeps its size. */}
                <Stage width={452} height={566} min={0.8} max={1.25}>
                  {step === "you" ? <SidebarPreview name={name} /> : <AppPreview />}
                </Stage>
              </div>
              <div className="scroll-thin flex w-[51.5%] min-w-0 flex-col items-center overflow-y-auto px-8 pt-6 max-[820px]:flex-1">
                <div className="flex flex-1 flex-col items-center justify-center py-10">
                  {step === "you" ? (
                    <IdentityStep name={name} onNameChange={setTyped} onSubmit={() => void go("look")} />
                  ) : (
                    <AppearanceStep />
                  )}
                  <StepNav
                    className="mt-[34px]"
                    nextLabel={t("Common", "Continue")}
                    onBack={() => void go(previousStep(step))}
                    onNext={() => void go(nextStep(step))}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="scroll-thin relative flex flex-1 flex-col items-center overflow-y-auto">
              <div
                className={cn(
                  "flex w-full flex-1 flex-col items-center justify-center px-8 pt-6",
                  step === "welcome" ? "pb-10" : "pb-[30px]",
                )}
              >
                {step === "welcome" ? (
                  <WelcomeStep
                    leaving={leaving}
                    menuContainer={menuLayer}
                    onSetUp={() => void go("you")}
                    onSkip={() => void exit()}
                  />
                ) : (
                  <DoneStep leaving={leaving} onBack={() => void go(previousStep(step))} onStart={() => void exit()} />
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      <div ref={setMenuLayer} />
    </div>
  )
}
