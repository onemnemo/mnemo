import { useEffect, useId, useRef, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { passphraseProblem } from "@/sync/presentation"

const FIELD = cn(
  "h-8 w-[260px] max-w-full rounded-lg bg-canvas-sunken px-2.5",
  "text-[13px] text-ink outline-none placeholder:text-ink-3",
  "focus:shadow-[0_0_0_1px_var(--line)]",
)

/**
 * A passphrase form. The text lives in this component's state only, goes to `onSubmit`, and is
 * cleared whatever the answer, so it never outlives the request it was typed for.
 *
 * `choose` asks for it twice and checks the length, for a new library. `onSubmit` resolves to the
 * sentence to show under the fields when the host refused it, or undefined when it was taken.
 */
export function SyncPassphraseFields({
  choose,
  submitLabel,
  destructive,
  disabled,
  autoFocus,
  onSubmit,
}: {
  choose: boolean
  submitLabel: string
  destructive?: boolean
  disabled?: boolean
  /** Takes the focus on mount, for a form the user just asked to open. */
  autoFocus?: boolean
  onSubmit: (passphrase: string) => Promise<string | undefined>
}) {
  const t = useT()
  const id = useId()
  const firstRef = useRef<HTMLInputElement>(null)
  const [first, setFirst] = useState("")
  const [second, setSecond] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (autoFocus) firstRef.current?.focus()
  }, [autoFocus])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (sending) return
    const problem = choose ? passphraseProblem(first, second) : first.length === 0 ? "PassphraseEmpty" : null
    if (problem) {
      setError(t("Sync", problem))
      return
    }
    const passphrase = first
    setSending(true)
    try {
      setError((await onSubmit(passphrase)) ?? null)
    } finally {
      setFirst("")
      setSecond("")
      setSending(false)
    }
  }

  return (
    <form className="mt-3 flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
      <label htmlFor={`${id}-first`} className="text-[12.5px] text-ink-2">
        {t("Sync", "Passphrase")}
      </label>
      <input
        ref={firstRef}
        id={`${id}-first`}
        type="password"
        value={first}
        autoComplete={choose ? "new-password" : "current-password"}
        spellCheck={false}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => setFirst(event.target.value)}
        className={FIELD}
      />
      {choose ? (
        <>
          <label htmlFor={`${id}-second`} className="text-[12.5px] text-ink-2">
            {t("Sync", "PassphraseRepeat")}
          </label>
          <input
            id={`${id}-second`}
            type="password"
            value={second}
            autoComplete="new-password"
            spellCheck={false}
            onChange={(event) => setSecond(event.target.value)}
            className={FIELD}
          />
        </>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="submit" size="sm" variant={destructive ? "danger" : "solid"} disabled={disabled || sending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
