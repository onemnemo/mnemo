import { Fragment, useEffect, useState } from "react"

import { ApiError } from "@/api/client"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button, type ButtonVariant } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"
import { describeSyncError, renderSyncCopy } from "@/sync/copy"
import { describeSync, NOT_SENT, type SyncAction, type SyncCopy, type SyncView } from "@/sync/presentation"
import { useSyncStore } from "@/sync/store"

import { SettingRowList } from "../SettingRowList"
import { SettingRowShell } from "../SettingRowShell"
import { BackLink, Choice, DevicesArt, GroupTitle, ItemRow, StatusCard, StepForm, StepHeader } from "./SyncKit"
import { NewPassphraseForm, PassphraseForm } from "./SyncPassphrase"

/** Relative times on the page ("Last synced 3 minutes ago") are redrawn this often. */
const CLOCK_TICK_MS = 30_000

const ACTION_LABELS: Record<SyncAction, string> = {
  syncNow: "SyncNow",
  retry: "TryAgain",
  resume: "Resume",
  becomeNewDevice: "BecomeNewDevice",
  connectGoogle: "SignInAgain",
}

/**
 * Sync. Before it is on: what it does, Google Drive as the way to run it, and joining from another
 * device. Signing in and choosing or entering the passphrase are steps of their own with a way
 * back. Once on: the status with its one action, devices, encryption, pausing and turning it off.
 */
export function SyncPage() {
  const status = useSyncStore((state) => state.status)

  useEffect(() => {
    void useSyncStore.getState().refresh()
  }, [])

  if (!status) return null
  const view = describeSync(status)
  // Keyed by step, so a typed passphrase or an open sub-step never carries over into a different state.
  // A new pause reason resets only the forms under the card, which stays mounted so the change is announced.
  const pauseKey = status.state === "paused" ? (status.pause?.reason ?? "") : ""
  return <SyncStep key={[view.step, status.cloud].join(":")} view={view} pauseKey={pauseKey} />
}

function SyncStep({ view, pauseKey }: { view: SyncView; pauseKey: string }) {
  const t = useT()
  const busy = useSyncStore((state) => state.busy)
  const store = useSyncStore.getState

  const header = <StepHeader title={t("Settings", "SyncCategoryTitle")} />

  switch (view.step) {
    case "message":
      return (
        <>
          {header}
          <Notice>{t("Sync", view.notice.key)}</Notice>
        </>
      )

    case "choose":
      return (
        <>
          {header}
          <div className="mt-1 grid place-items-center rounded-[14px] bg-frame px-5 pb-[22px] pt-7">
            <DevicesArt />
          </div>
          {view.notices.map((copy) => (
            <Notice key={copy.key}>{t("Sync", copy.key)}</Notice>
          ))}
          <div className="mb-2.5 mt-3 grid grid-cols-2 gap-3">
            <Choice
              icon="cloud"
              title={t("Sync", "GoogleDrive")}
              detail={t("Sync", "GoogleDriveDetail")}
              note={t("Sync", "GoogleDriveNote")}
              disabled={busy}
              onClick={() => run(() => store().connect())}
            />
          </div>
          <SettingRowShell title={t("Sync", "AlreadySyncingTitle")} description={t("Sync", "AlreadySyncingBody")} />
        </>
      )

    case "signingIn":
      return (
        <>
          <BackLink label={t("Settings", "SyncCategoryTitle")} disabled={busy} onClick={() => run(() => store().cancelSignIn())} />
          <StepHeader title={t("Sync", "SignInTitle")} description={t("Sync", "SigningIn")} />
          <StepForm>
            <span className="inline-flex items-center gap-2 text-[14px] text-ink-2">
              <AppIcon name="loader-circle" size={15} className="animate-spin-slow motion-reduce:animate-none" />
              {t("Sync", "WaitingForGoogle")}
            </span>
            <Button variant="outline" disabled={busy} onClick={() => run(() => store().cancelSignIn())}>
              {t("Common", "Cancel")}
            </Button>
          </StepForm>
        </>
      )

    case "cloudUnknown":
      return (
        <>
          <BackLink label={t("Settings", "SyncCategoryTitle")} disabled={busy} onClick={() => run(() => store().disconnectGoogle())} />
          <StepHeader title={t("Sync", "GoogleDrive")} description={t("Sync", "CloudUnknown")} />
          <StepForm>
            <Button disabled={busy} onClick={() => run(() => store().probe())}>
              {t("Sync", "TryAgain")}
            </Button>
          </StepForm>
        </>
      )

    case "create":
      return (
        <>
          <BackLink label={t("Settings", "SyncCategoryTitle")} disabled={busy} onClick={() => run(() => store().disconnectGoogle())} />
          <StepHeader title={t("Sync", "CreateTitle")} description={t("Sync", "CreateDescription")} />
          <NewPassphraseForm
            submitLabel={t("Sync", "TurnOnSync")}
            confirmSaved
            disabled={busy}
            onSubmit={(passphrase) => sendFor(t, () => store().enable("create", passphrase))}
          />
        </>
      )

    case "join":
      return <JoinStep />

    case "on":
      return <OnStep view={view} pauseKey={pauseKey} />
  }

  function run(work: () => Promise<void>) {
    void work().catch((error: unknown) => report(t, error))
  }
}

function report(t: ReturnType<typeof useT>, error: unknown) {
  toast.warning(t("Sync", "ActionFailed"), { description: describeSyncError(t, error) })
}

/** A line about why the page looks the way it does: sync went off after a restore, a sign-in failed. */
function Notice({ children }: { children: string }) {
  return (
    <div className="mt-3 flex items-center gap-2.5 rounded-[10px] bg-frame-hover px-3.5 py-2.5 text-[13.5px] text-ink-2">
      <AppIcon name="circle-alert" size={17} className="flex-none text-ink-3" />
      {children}
    </div>
  )
}

/** The Google account has a library: its passphrase, or replacing it when the passphrase is lost. */
function JoinStep() {
  const t = useT()
  const busy = useSyncStore((state) => state.busy)
  const [replacing, setReplacing] = useState(false)

  if (replacing) return <ReplaceStep onBack={() => setReplacing(false)} />

  return (
    <>
      <BackLink
        label={t("Settings", "SyncCategoryTitle")}
        disabled={busy}
        onClick={() => void useSyncStore.getState().disconnectGoogle().catch((error: unknown) => report(t, error))}
      />
      <StepHeader title={t("Sync", "JoinTitle")} description={t("Sync", "JoinBody")} />
      <PassphraseForm
        submitLabel={t("Sync", "JoinLibrary")}
        disabled={busy}
        onSubmit={(passphrase) => sendFor(t, () => useSyncStore.getState().enable("join", passphrase))}
      />
      <Button variant="ghost" className="-ml-2 mt-4" disabled={busy} onClick={() => setReplacing(true)}>
        {t("Sync", "ForgotPassphrase")}
      </Button>
    </>
  )
}

/**
 * "Forgot the passphrase?": the only way back into a library whose passphrase is lost. It deletes
 * the cloud copy and uploads this device's library under a new passphrase, so it sends
 * `confirm: true` only after the destructive confirmation.
 */
function ReplaceStep({ onBack }: { onBack: () => void }) {
  const t = useT()
  const busy = useSyncStore((state) => state.busy)

  async function replace(passphrase: string): Promise<string | undefined | typeof NOT_SENT> {
    const confirmed = await dialog.confirm({
      title: t("Sync", "ReplaceTitle"),
      message: t("Sync", "ReplaceBody"),
      confirmLabel: t("Sync", "ReplaceLibrary"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
      initialFocus: "cancel",
    })
    if (!confirmed) return NOT_SENT
    const problem = await sendFor(t, () =>
      useSyncStore.getState().resolve({ action: "replaceCloudLibrary", passphrase, confirm: true }),
    )
    if (!problem) onBack()
    return problem
  }

  return (
    <>
      <BackLink label={t("Common", "Back")} disabled={busy} onClick={onBack} />
      <StepHeader title={t("Sync", "ReplaceTitle")} description={t("Sync", "ReplaceBody")} />
      <NewPassphraseForm submitLabel={t("Sync", "ReplaceLibrary")} destructive confirmSaved autoFocus disabled={busy} onSubmit={replace} />
    </>
  )
}

async function sendFor(t: ReturnType<typeof useT>, work: () => Promise<void>): Promise<string | undefined> {
  try {
    await work()
    return undefined
  } catch (error) {
    return describeSyncError(t, error)
  }
}

function CardFor({ view }: { view: Extract<SyncView, { step: "on" }> }) {
  const t = useT()
  const language = useI18nStore((state) => state.language)
  const busy = useSyncStore((state) => state.busy)
  const now = useNow()
  const card = view.card
  const render = (copy: SyncCopy) => renderSyncCopy(copy, t, language, now)

  async function act(action: SyncAction): Promise<void> {
    const store = useSyncStore.getState()
    switch (action) {
      case "syncNow":
      case "retry":
        return store.syncNow()
      case "resume":
        return store.setPaused(false)
      case "becomeNewDevice":
        return store.resolve({ action: "becomeNewDevice" })
      case "connectGoogle":
        return store.connect()
    }
  }

  const action = card.action
  const variant: ButtonVariant = action === "syncNow" ? "outline" : "solid"
  return (
    <StatusCard
      tone={card.tone}
      title={render(card.title)}
      progress={card.progress}
      progressLabel={t("Sync", "SyncProgress")}
      detail={card.detail.map(render).join(" ")}
      action={
        action ? (
          <Button variant={variant} disabled={busy} onClick={() => void act(action).catch((error: unknown) => report(t, error))}>
            {t("Sync", ACTION_LABELS[action])}
          </Button>
        ) : null
      }
    />
  )
}

function OnStep({ view, pauseKey }: { view: Extract<SyncView, { step: "on" }>; pauseKey: string }) {
  const t = useT()
  const busy = useSyncStore((state) => state.busy)
  const [adding, setAdding] = useState(false)
  // Each holds the pause it was opened for, so it closes by itself when the pause changes.
  const [replacingFor, setReplacingFor] = useState<string | null>(null)
  const [askingFor, setAskingFor] = useState<string | null>(null)
  const askPassphrase = askingFor === pauseKey

  if (replacingFor === pauseKey) return <ReplaceStep onBack={() => setReplacingFor(null)} />

  const store = useSyncStore.getState
  const run = (work: () => Promise<void>) => void work().catch((error: unknown) => report(t, error))
  const addLabel = tPlural(t, "Sync", { one: "AddItemsOne", many: "AddItemsMany" }, view.addItems ?? 0)

  // Adding this device's items to a different library first tries the key ring this device holds;
  // the host answers `passphrase_required` when that ring does not open the new library, and only
  // then is the passphrase asked for.
  function addToLibrary() {
    void store()
      .resolve({ action: "addToLibrary" })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "passphrase_required") setAskingFor(pauseKey)
        else report(t, error)
      })
  }

  async function confirmDeletes() {
    const confirmed = await dialog.confirm({
      title: t("Sync", "ConfirmDeletesTitle"),
      message: t("Sync", "ConfirmDeletesBody"),
      confirmLabel: t("Sync", "ConfirmDeletes"),
      cancelLabel: t("Common", "Cancel"),
      destructive: true,
      initialFocus: "cancel",
    })
    if (confirmed) await store().resolve({ action: "confirmDeletes" })
  }

  async function turnOff() {
    const confirmed = await dialog.confirm({
      title: t("Sync", "TurnOffConfirmTitle"),
      message: t("Sync", "TurnOffConfirmBody"),
      confirmLabel: t("Sync", "TurnOff"),
      cancelLabel: t("Common", "Cancel"),
      initialFocus: "cancel",
    })
    // Signs out as well, so the page goes back to the start and nothing of the account is kept here.
    if (confirmed) await store().turnOff(true)
  }

  return (
    <>
      <StepHeader title={t("Settings", "SyncCategoryTitle")} />
      <CardFor view={view} />

      <Fragment key={pauseKey}>
        {view.below === "unlock" ? (
          <>
            <PassphraseForm
              submitLabel={t("Sync", "Unlock")}
              disabled={busy}
              onSubmit={(passphrase) => sendFor(t, () => store().resolve({ action: "unlock", passphrase }))}
            />
            <Button variant="ghost" className="-ml-2 mt-4" disabled={busy} onClick={() => setReplacingFor(pauseKey)}>
              {t("Sync", "ForgotPassphrase")}
            </Button>
          </>
        ) : null}
        {view.below === "confirmDeletes" ? (
          <StepForm>
            <Button disabled={busy} onClick={() => run(confirmDeletes)}>
              {t("Sync", "ConfirmDeletes")}
            </Button>
          </StepForm>
        ) : null}
        {view.below === "addToLibrary" ? (
          askPassphrase ? (
            <>
              <p className="mt-5 text-[13.5px] text-ink-2">{t("Sync", "AddItemsPassphrase")}</p>
              <PassphraseForm
                submitLabel={addLabel}
                autoFocus
                disabled={busy}
                onSubmit={(passphrase) => sendFor(t, () => store().resolve({ action: "addToLibrary", passphrase }))}
              />
            </>
          ) : (
            <StepForm>
              <Button disabled={busy} onClick={addToLibrary}>
                {addLabel}
              </Button>
            </StepForm>
          )
        ) : null}

      </Fragment>

      <GroupTitle>{t("Sync", "Devices")}</GroupTitle>
      {view.quarantined > 0 ? (
        <ItemRow
          icon="circle-alert"
          title={tPlural(t, "Sync", { one: "QuarantinedOne", many: "QuarantinedMany" }, view.quarantined)}
          description={t("Sync", "QuarantinedDetail")}
          control={
            <Button variant="outline" disabled={busy} onClick={() => run(() => store().resolve({ action: "retryQuarantined" }))}>
              {t("Sync", "RetryQuarantined")}
            </Button>
          }
        />
      ) : null}
      <Button variant="ghost" icon={<AppIcon name="plus" size={15} />} className="-ml-2 mt-2" onClick={() => setAdding(true)}>
        {t("Sync", "AddDevice")}
      </Button>

      <GroupTitle>{t("Sync", "Encryption")}</GroupTitle>
      <ItemRow icon="lock" title={t("Sync", "EncryptedTitle")} description={t("Sync", "EncryptedBody")} />

      <div className="h-[22px]" />
      <SettingRowList>
        {view.userPaused || view.held ? null : (
          <SettingRowShell title={t("Sync", "PauseSync")} description={t("Sync", "PauseBody")}>
            <Button variant="outline" disabled={busy} onClick={() => run(() => store().setPaused(true))}>
              {t("Sync", "Pause")}
            </Button>
          </SettingRowShell>
        )}
        <SettingRowShell title={t("Sync", "TurnOff")} description={t("Sync", "TurnOffBody")}>
          <Button variant="outline" disabled={busy} onClick={() => run(turnOff)}>
            {t("Sync", "TurnOffButton")}
          </Button>
        </SettingRowShell>
      </SettingRowList>

      <AddDeviceDialog open={adding} onClose={() => setAdding(false)} />
    </>
  )
}

/** How another device joins. There is no pairing code: the account and the passphrase are the pairing. */
function AddDeviceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("Sync", "AddDevice")}
      closeLabel={t("Common", "Close")}
      size="sm"
      footer={
        <Button size="sm" className="ml-auto" onClick={onClose}>
          {t("Common", "Done")}
        </Button>
      }
    >
      <ol className="flex list-decimal flex-col gap-2 px-5 pb-5 pl-10 text-[14px] text-ink-2 marker:text-ink-3">
        <li>{t("Sync", "AddDeviceStep1")}</li>
        <li>{t("Sync", "AddDeviceStep2")}</li>
        <li>{t("Sync", "AddDeviceStep3")}</li>
      </ol>
    </Modal>
  )
}

/** Read on every render, so a new status is never worded against a clock up to a tick old. */
function useNow(): number {
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), CLOCK_TICK_MS)
    return () => window.clearInterval(timer)
  }, [])
  return Date.now()
}
