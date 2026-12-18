import { useEffect, useId, useRef, useState, type FormEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { TextField } from "@/components/ui/text-field"
import { useT } from "@/i18n/useT"
import { NOT_SENT, passphraseProblem } from "@/sync/presentation"

import { StepForm } from "./SyncKit"

/**
 * The typed text lives in the form's state only, goes to `onSubmit`, and is cleared once a request
 * was sent, whatever the answer, so it never outlives the request it was typed for. `onSubmit`
 * resolves to the sentence to show when the host refused it, undefined when it was taken, or
 * `NOT_SENT` when the user backed out before anything was sent, which keeps the typed text.
 */
type Submit = (passphrase: string) => Promise<string | undefined | typeof NOT_SENT>

function useSubmit(onSubmit: Submit) {
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  async function send(passphrase: string, clear: () => void) {
    setSending(true)
    let answer: Awaited<ReturnType<Submit>> = undefined
    try {
      answer = await onSubmit(passphrase)
      if (answer !== NOT_SENT) setError(answer ?? null)
    } finally {
      if (answer !== NOT_SENT) clear()
      setSending(false)
    }
  }
  return { error, setError, sending, send }
}

/** Why the host or the form refused the passphrase, in the same box as the page's notices with the glyph in red. */
function FormError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="mt-3 flex w-fit max-w-[520px] items-center gap-2.5 rounded-lg bg-frame-hover px-3.5 py-2.5 text-[13.5px] text-ink-2">
      <AppIcon name="circle-alert" size={17} className="flex-none text-danger" />
      {children}
    </p>
  )
}

/** The passphrase of an existing library: one field and its button on a line. */
export function PassphraseForm({
  submitLabel,
  disabled,
  autoFocus,
  onSubmit,
}: {
  submitLabel: string
  disabled?: boolean
  /** Takes the focus on mount, for a form the user just asked to open. */
  autoFocus?: boolean
  onSubmit: Submit
}) {
  const t = useT()
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState("")
  const { error, setError, sending, send } = useSubmit(onSubmit)

  useEffect(() => {
    if (autoFocus) field.current?.focus()
  }, [autoFocus])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (sending) return
    if (value.length === 0) {
      setError(t("Sync", "PassphraseEmpty"))
      return
    }
    void send(value, () => setValue(""))
  }

  return (
    <form onSubmit={submit}>
      <StepForm>
        <TextField
          ref={field}
          type="password"
          aria-label={t("Sync", "Passphrase")}
          placeholder={t("Sync", "Passphrase")}
          value={value}
          autoComplete="current-password"
          spellCheck={false}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => setValue(event.target.value)}
          className="w-[300px] max-w-full"
        />
        <Button type="submit" disabled={disabled || sending}>
          {submitLabel}
        </Button>
      </StepForm>
      {error ? <FormError id={`${id}-error`}>{error}</FormError> : null}
    </form>
  )
}

/**
 * A new passphrase, typed twice. With `confirmSaved` the button waits for the box that says it was
 * written down, because nobody can recover it.
 */
export function NewPassphraseForm({
  submitLabel,
  confirmSaved,
  destructive,
  disabled,
  autoFocus,
  onSubmit,
}: {
  submitLabel: string
  confirmSaved?: boolean
  destructive?: boolean
  disabled?: boolean
  autoFocus?: boolean
  onSubmit: Submit
}) {
  const t = useT()
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [first, setFirst] = useState("")
  const [second, setSecond] = useState("")
  const [saved, setSaved] = useState(false)
  const { error, setError, sending, send } = useSubmit(onSubmit)

  useEffect(() => {
    if (autoFocus) field.current?.focus()
  }, [autoFocus])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (sending) return
    const problem = passphraseProblem(first, second)
    if (problem) {
      setError(t("Sync", problem))
      return
    }
    void send(first, () => {
      setFirst("")
      setSecond("")
    })
  }

  return (
    <form onSubmit={submit}>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-first`} className="text-[13px] text-ink-2">
          {t("Sync", "Passphrase")}
        </label>
        <TextField
          ref={field}
          id={`${id}-first`}
          type="password"
          value={first}
          autoComplete="new-password"
          spellCheck={false}
          aria-describedby={error ? `${id}-error` : `${id}-warning`}
          onChange={(event) => setFirst(event.target.value)}
          className="w-[300px] max-w-full"
        />
        <label htmlFor={`${id}-second`} className="mt-1.5 text-[13px] text-ink-2">
          {t("Sync", "PassphraseRepeat")}
        </label>
        <TextField
          id={`${id}-second`}
          type="password"
          aria-describedby={error ? `${id}-error` : undefined}
          value={second}
          autoComplete="new-password"
          spellCheck={false}
          onChange={(event) => setSecond(event.target.value)}
          className="w-[300px] max-w-full"
        />
      </div>
      {error ? <FormError id={`${id}-error`}>{error}</FormError> : null}
      <p id={`${id}-warning`} className="mt-4 max-w-[520px] rounded-lg bg-frame px-[18px] py-3.5 text-[13.5px] leading-snug text-ink-2">
        {t("Sync", "PassphraseWarning")}
      </p>
      {confirmSaved ? (
        <label className="mt-5 flex cursor-pointer items-center gap-2.5 font-medium text-ink">
          <Checkbox checked={saved} onToggle={() => setSaved((value) => !value)} label={t("Sync", "PassphraseSaved")} />
          {t("Sync", "PassphraseSaved")}
        </label>
      ) : null}
      <StepForm>
        <Button type="submit" variant={destructive ? "danger" : "solid"} disabled={disabled || sending || (confirmSaved && !saved)}>
          {submitLabel}
        </Button>
      </StepForm>
    </form>
  )
}
