import { Progress as RadixProgress } from "radix-ui"
import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type Ref } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, FOCUS_INSET, PRESS } from "@/components/ui/interaction"
import { cn } from "@/lib/utils"
import type { SyncTone } from "@/sync/presentation"

export function DevicesArt() {
  const bar = (x: number, y: number, w: number, strong?: boolean) => (
    <rect x={x} y={y} width={w} height={strong ? 6 : 4} rx={strong ? 3 : 2} className={strong ? "fill-ink-3" : "fill-ink-4"} opacity={strong ? 0.9 : 0.6} />
  )
  const text = (x: number, y: number, w: number) => (
    <>
      {bar(x, y, w * 0.55, true)}
      {[0.95, 0.8, 0.9, 0.6].map((f, i) => (
        <g key={i}>{bar(x, y + 16 + i * 11, w * f)}</g>
      ))}
    </>
  )
  const arc = "fill-none stroke-accent [stroke-dasharray:3_5] [stroke-linecap:round]"
  return (
    <svg viewBox="0 0 520 156" aria-hidden className="block h-auto w-full max-w-[500px]">
      <path d="M206 64 C 226 38, 244 38, 262 58" strokeWidth="1.6" className={arc} />
      <path d="M368 86 C 384 64, 398 64, 412 82" strokeWidth="1.6" className={arc} />
      <circle cx="234" cy="44" r="4" className="fill-accent" />
      <circle cx="390" cy="69" r="4" className="fill-accent" />
      <g className="fill-canvas stroke-ink-4" strokeWidth="1.4">
        <rect x="36" y="22" width="170" height="108" rx="9" />
        <path d="M20 130 H222 L212 142 H30 Z" strokeLinejoin="round" />
        <rect x="262" y="12" width="106" height="138" rx="12" />
        <rect x="412" y="40" width="64" height="112" rx="10" />
      </g>
      <rect x="44" y="30" width="38" height="92" rx="4" className="fill-frame" />
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>{bar(50, 40 + i * 12, 22 + (i % 2) * 4)}</g>
      ))}
      {text(94, 40, 98)}
      {text(276, 30, 78)}
      {text(422, 54, 44)}
      <rect x="276" y="96" width="78" height="38" rx="5" className="fill-frame" />
      <rect x="422" y="118" width="44" height="22" rx="4" className="fill-frame" />
    </svg>
  )
}

/** A way to sync, chosen as a whole. */
export function Choice({
  icon,
  title,
  detail,
  note,
  disabled,
  onClick,
}: {
  icon: string
  title: string
  detail: string
  note: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex min-h-[156px] flex-col items-start gap-0.5 rounded-[14px] px-[18px] pb-4 pt-[18px] text-left shadow-[inset_0_0_0_1px_var(--line)] transition-colors hover:bg-frame-hover disabled:pointer-events-none disabled:opacity-45",
        PRESS,
        FOCUS,
      )}
    >
      <AppIcon name={icon} size={22} className="mb-4 text-ink-2" />
      <b className="text-[16px] font-[650] text-ink">{title}</b>
      <small className="text-[13.5px] text-ink-3">{detail}</small>
      <em className="mt-auto pt-3.5 text-[13.5px] font-[550] not-italic text-ink-2">{note}</em>
    </button>
  )
}

/** "Back" above a sub-page. */
export function BackLink({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "-ml-[7px] mb-3 inline-flex h-7 items-center gap-1.5 rounded-md px-[7px] text-[14px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink disabled:pointer-events-none disabled:opacity-45",
        FOCUS_INSET,
      )}
    >
      <AppIcon name="arrow-left" size={15} />
      {label}
    </button>
  )
}

/**
 * A step's heading. A new step unmounts the control that had the focus, which drops it on the body
 * and outside the dialog's Tab trap, so the heading takes it back.
 */
export function StepHeader({ title, description }: { title: string; description?: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (document.activeElement === document.body || document.activeElement === null) heading.current?.focus()
  }, [])
  return (
    <header className="mb-5">
      <h2 ref={heading} tabIndex={-1} className="text-[24px] font-bold tracking-[-0.015em] text-ink outline-none">
        {title}
      </h2>
      {description ? <p className="mt-0.5 text-ink-2">{description}</p> : null}
    </header>
  )
}

export function StepForm({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center gap-2.5">{children}</div>
}

/** A group heading: small grey label over a hairline, with room above it. */
export function GroupTitle({ children }: { children: ReactNode }) {
  return <h3 className="mt-[26px] border-b border-line pb-2 text-[13px] font-medium text-ink-3">{children}</h3>
}

/** A row led by an icon. */
export function ItemRow({ icon, title, description, control }: { icon: string; title: ReactNode; description?: ReactNode; control?: ReactNode }) {
  return (
    <div className="flex items-center gap-4 border-b border-line py-[13px] last:border-b-0">
      <span className="grid shrink-0 place-items-center text-ink-2">
        <AppIcon name={icon} size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <b className="block font-[550] text-ink">{title}</b>
        {description ? <small className="block text-[13px] leading-snug text-ink-3">{description}</small> : null}
      </div>
      {control}
    </div>
  )
}

const TONES: Record<SyncTone, { icon: string; className: string }> = {
  ok: { icon: "check", className: "text-tone-green" },
  busy: { icon: "refresh-cw", className: "text-ink-2 [&_svg]:animate-spin-slow [&_svg]:motion-reduce:animate-none" },
  off: { icon: "cloud-off", className: "text-tone-amber" },
  err: { icon: "circle-alert", className: "text-danger" },
  conf: { icon: "circle-alert", className: "text-tone-amber" },
  paused: { icon: "pause", className: "text-ink-2" },
}

/** A problem reads as a callout rather than a status, so it does not shout louder than the page. */
const PROBLEM: ReadonlySet<SyncTone> = new Set(["off", "err", "conf"])

/** Only the words are live, so a change of state is read out without the button beside it. */
export function StatusCard({
  tone,
  title,
  progress,
  progressLabel,
  detail,
  action,
}: {
  tone: SyncTone
  title: string
  progress?: boolean
  progressLabel: string
  detail: ReactNode
  action?: ReactNode
}) {
  const look = TONES[tone]
  if (PROBLEM.has(tone)) {
    return (
      <div className="mt-1 flex items-center gap-3 rounded-[12px] bg-frame py-3.5 pl-4 pr-3.5">
        <div role="status" aria-live="polite" className="flex min-w-0 flex-1 items-start gap-3">
          <AppIcon name={look.icon} size={18} className={cn("mt-px flex-none", look.className)} />
          <div className="min-w-0">
            <b className="block text-[14px] font-semibold text-ink">{title}</b>
            <small className="mt-0.5 block text-[13.5px] leading-snug text-ink-2">{detail}</small>
          </div>
        </div>
        {action}
      </div>
    )
  }
  return (
    <div className="mt-1 flex items-center gap-4 rounded-[14px] bg-frame py-5 pl-[22px] pr-5">
      <div role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-4">
        <span className={cn("grid size-[46px] flex-none place-items-center rounded-full bg-canvas shadow-[0_0_0_1px_var(--line)]", look.className)}>
          <AppIcon name={look.icon} size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <b className="block text-[20px] font-bold leading-[1.3] tracking-[-0.012em] text-ink">{title}</b>
          {progress ? <Progress label={progressLabel} className="my-2 max-w-[280px]" /> : null}
          <small className="block text-[13.5px] text-ink-3">{detail}</small>
        </div>
      </div>
      {action}
    </div>
  )
}

/**
 * A thin track. With no `value` it is indeterminate: a short bar that travels the track, which
 * says "working" without promising a time.
 */
export function Progress({ value, label, className }: { value?: number; label: string; className?: string }) {
  return (
    <RadixProgress.Root value={value ?? null} aria-label={label} className={cn("relative h-1 w-full overflow-hidden rounded-full bg-frame-active", className)}>
      {value == null ? (
        <RadixProgress.Indicator className="absolute inset-y-0 w-2/5 animate-indeterminate rounded-full bg-ink motion-reduce:animate-none" />
      ) : (
        <RadixProgress.Indicator
          className="h-full rounded-full bg-ink transition-[width] duration-[var(--duration-panel)] ease-[var(--ease-out)]"
          style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
        />
      )}
    </RadixProgress.Root>
  )
}

export function TextField({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return (
    <input
      className={cn(
        "h-8 rounded-lg bg-canvas px-3 text-[14px] text-ink shadow-[inset_0_0_0_1px_var(--line)] outline-none transition-shadow duration-[var(--duration-fast)]",
        "placeholder:text-ink-4 hover:shadow-[inset_0_0_0_1px_var(--ink-4)] focus:shadow-[inset_0_0_0_1.5px_var(--accent)]",
        "disabled:pointer-events-none disabled:opacity-70",
        className,
      )}
      {...props}
    />
  )
}
