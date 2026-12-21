import { apiSend } from "@/api/client"
import { saveBeforeLeaving } from "@/lib/leaving"

// A rejection is reported and otherwise ignored so a failed save cannot keep the window open.
export type ShutdownParticipant = () => Promise<unknown>

// Guards run before participants since a cancelled exit does not flush.
export type ShutdownGuard = () => Promise<boolean>

// Must be synchronous because beforeunload cannot await a save.
export type DirtyProbe = () => boolean

const participants = new Set<ShutdownParticipant>()
const guards = new Set<ShutdownGuard>()
const probes = new Set<DirtyProbe>()
let allowControlledShutdown = false
let controlledShutdownState: "idle" | "armed" | "started" = "idle"
const controlledShutdownWaiters = new Set<(started: boolean) => void>()
// The host closes 150 ms after answering and this deadline leaves room for that event.
const controlledShutdownSignalDeadlineMs = 1_000

export function allowNextControlledShutdown(): void {
  allowControlledShutdown = true
  controlledShutdownState = "armed"
}

export function cancelControlledShutdown(): void {
  allowControlledShutdown = false
  controlledShutdownState = "idle"
  settleControlledShutdownWaiters(false)
}

export function waitForControlledShutdownStart(): Promise<boolean> {
  if (controlledShutdownState === "started") return Promise.resolve(true)
  if (controlledShutdownState !== "armed") return Promise.resolve(false)

  return new Promise((resolve) => {
    const waiter = (started: boolean) => {
      window.clearTimeout(timer)
      resolve(started)
    }
    const timer = window.setTimeout(() => {
      controlledShutdownWaiters.delete(waiter)
      resolve(false)
    }, controlledShutdownSignalDeadlineMs)
    controlledShutdownWaiters.add(waiter)
  })
}

function settleControlledShutdownWaiters(started: boolean): void {
  for (const waiter of controlledShutdownWaiters) waiter(started)
  controlledShutdownWaiters.clear()
}

export function onShutdown(participant: ShutdownParticipant): () => void {
  participants.add(participant)
  return () => {
    participants.delete(participant)
  }
}

export function onShutdownGuard(guard: ShutdownGuard): () => void {
  guards.add(guard)
  return () => {
    guards.delete(guard)
  }
}

export function onDirtyCheck(probe: DirtyProbe): () => void {
  probes.add(probe)
  return () => {
    probes.delete(probe)
  }
}

// A throwing probe counts as dirty so an error cannot suppress the leave page warning.
export function isAnythingDirty(): boolean {
  for (const probe of [...probes]) {
    try {
      if (probe()) return true
    } catch (error) {
      console.error("[shutdown] a dirty probe failed; treating it as unsaved", error)
      return true
    }
  }
  return false
}

// Concurrent because the grace period is shared.
export async function runShutdown(): Promise<void> {
  // Snapshotted first, since a field saved here can close and take its participant with it before the write is done.
  const due = [...participants]
  saveBeforeLeaving()
  const running = due.map(async (participant) => participant())
  const results = await Promise.allSettled(running)
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[shutdown] a participant failed to finish", result.reason)
    }
  }
}

// A throwing guard counts as no objection because otherwise the window could not close.
export async function runShutdownGuards(): Promise<boolean> {
  if (allowControlledShutdown) {
    allowControlledShutdown = false
    controlledShutdownState = "started"
    settleControlledShutdownWaiters(true)
    return true
  }
  for (const guard of [...guards]) {
    try {
      if (!(await guard())) return false
    } catch (error) {
      console.error("[shutdown] a guard failed; treating it as no objection", error)
    }
  }
  return true
}

let handshake: Promise<void> | null = null

// Memoized so a repeated request cannot report ready before the first run finishes saving.
export function completeShutdown(graceMs?: number): Promise<void> {
  handshake ??= negotiate(graceMs)
  return handshake
}

// A Date.now() time.
let participantsDue: number | null = null

export function shutdownTimeLeftMs(): number {
  return participantsDue === null ? Number.POSITIVE_INFINITY : participantsDue - Date.now()
}

// The ceiling is bounded because an unbounded wait would never close the window.
const participantDeadlineMs = 10_000

async function negotiate(graceMs?: number): Promise<void> {
  const graceEnds = graceMs === undefined ? null : Date.now() + graceMs
  let held = false
  // Held for saving as well as asking because the host grace period starts before the SPA serializes.
  if (guards.size > 0 || participants.size > 0) {
    // Hold first or the period expires while a dialog or commit is pending.
    held = await report("/app/shutdown-hold")
  }

  if (!(await runShutdownGuards())) {
    handshake = null
    await report("/app/shutdown-cancel")
    return
  }

  // A hold that fails to go through leaves the host's own grace running.
  const ownDeadline = Date.now() + participantDeadlineMs
  participantsDue = held || graceEnds === null ? ownDeadline : Math.min(ownDeadline, graceEnds)
  try {
    await withDeadline(runShutdown(), participantDeadlineMs)
  } finally {
    participantsDue = null
    await report("/app/shutdown-ready")
  }
}

async function withDeadline(work: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const expiry = new Promise<"expired">((resolve) => {
    timer = setTimeout(() => {
      resolve("expired")
    }, ms)
  })

  try {
    const first = await Promise.race([work.then(() => "done" as const), expiry])
    if (first === "expired") {
      console.error(`[shutdown] gave up waiting for a participant after ${String(ms)}ms`)
    }
  } finally {
    clearTimeout(timer)
  }
}

async function report(path: string): Promise<boolean> {
  try {
    await apiSend(path, { method: "POST" })
    return true
  } catch (error) {
    // The host closes on its own deadline regardless.
    console.error(`[shutdown] could not answer the host at ${path}`, error)
    return false
  }
}

export function resetShutdownForTests(): void {
  handshake = null
  participantsDue = null
  participants.clear()
  guards.clear()
  probes.clear()
  allowControlledShutdown = false
  controlledShutdownState = "idle"
  settleControlledShutdownWaiters(false)
}
