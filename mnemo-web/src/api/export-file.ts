import { dialog } from "@/stores/dialog"
import { toast } from "@/stores/toast"

import { apiFetch, ApiError, apiToken } from "./client"

// A browser download cannot report where the file went.

export type ExportOutcome =
  | { status: "saved"; path: string }
  | { status: "downloaded" }
  | { status: "cancelled" }

export interface ExportRequest {
  readonly fileName: string
  readonly dialogTitle: string
  // Shared through exportSaveOptions so every dialog words it alike.
  readonly overwrite: OverwritePrompt
}

export type ExportSaveOptions = Omit<ExportRequest, "fileName">

// The {0} in the message is replaced with the path.
export interface OverwritePrompt {
  readonly title: string
  readonly message: string
  readonly confirmLabel: string
  readonly cancelLabel: string
}

export function exportSaveOptions(common: (key: string) => string): ExportSaveOptions {
  return {
    dialogTitle: common("ExportSaveDialogTitle"),
    overwrite: {
      title: common("ExportOverwriteTitle"),
      message: common("ExportOverwriteMessage"),
      confirmLabel: common("ExportOverwriteConfirm"),
      cancelLabel: common("Cancel"),
    },
  }
}

// The C# host keeps its own copy. The two must agree.
const RESERVED_DEVICE_NAMES = new Set([
  "con",
  "conin$",
  "conout$",
  "prn",
  "aux",
  "nul",
  "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
  "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
])

function isReservedDeviceName(name: string): boolean {
  const dot = name.indexOf(".")
  const stem = dot < 0 ? name : name.slice(0, dot)
  // Windows trims trailing spaces too. A padded CON still opens the console.
  return RESERVED_DEVICE_NAMES.has(stem.trim().toLowerCase())
}

// The host binds the write to the grant. This name only needs to be a valid file name.
export function exportFileName(title: string | null, fallback: string, extension: string): string {
  // Trim order matches the host. A space after a trailing dot would hide the dot from the strip.
  const stem = (title ?? "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .trim()
  const name = stem || fallback
  return `${isReservedDeviceName(name) ? fallback : name}${extension}`
}

export interface ExportFolders {
  readonly available: boolean
  readonly folders: string[]
}

export function fetchExportFolders(): Promise<ExportFolders> {
  return apiFetch<ExportFolders>("/app/export-folders")
}

interface SaveTarget {
  available: boolean
  path: string | null
  grant: string | null
  confirmOverwrite: boolean
}

// Only the two mind map pictures use this because the host cannot reach their bytes.
// Dismissing the chooser returns cancelled rather than throwing.
export async function saveExport(blob: Blob, request: ExportRequest): Promise<ExportOutcome> {
  const target = await chooseExportTarget(request)
  if (target.status !== "chosen") {
    if (target.status === "unavailable") saveBlob(blob, request.fileName)
    return target.outcome
  }

  // Multipart sends the bytes as they are. Base64 would add a third to a large picture.
  const form = new FormData()
  form.append("grant", target.grant)
  form.append("file", blob, request.fileName)

  const saved = await apiFetch<{ path: string }>("/app/export-file", { method: "POST", body: form })
  return { status: "saved", path: saved.path }
}

// The grant is null when there is no window to choose with.
export async function saveServerExport(
  request: ExportRequest,
  send: (grant: string | null) => Promise<Response>,
  settled?: ChosenTarget | null,
): Promise<ExportOutcome> {
  const target = settled ?? (await chooseExportTarget(request))

  if (target.status === "unavailable") {
    const response = await ok(await send(null))
    const disposition = response.headers.get("Content-Disposition")
    saveBlob(await response.blob(), disposition ? fileNameFromDisposition(disposition) : request.fileName)
    return { status: "downloaded" }
  }

  if (target.status !== "chosen") return target.outcome

  let response: Response
  try {
    response = await ok(await send(target.grant))
  } catch (error) {
    // The grant can lapse while the dialog sits open. Ask again once instead of failing.
    if (!settled || !(error instanceof ApiError) || error.code !== "unknown_grant") throw error
    return saveServerExport(request, send)
  }

  const saved = (await response.json()) as { path: string }
  return { status: "saved", path: saved.path }
}

export function announceExport(
  outcome: ExportOutcome,
  strings: { readonly title: string; readonly downloaded: string },
  progressToastId?: string,
): boolean {
  const description = exportReport(outcome, strings.downloaded)
  if (description === null) {
    if (progressToastId) toast.dismiss(progressToastId)
    return false
  }

  if (progressToastId) toast.update(progressToastId, { type: "success", title: strings.title, description })
  else toast.success(strings.title, { description })
  return true
}

// Only this function decides. No dialog can claim a file it did not get.
function exportReport(outcome: ExportOutcome, downloadedText: string): string | null {
  switch (outcome.status) {
    case "saved":
      return outcome.path
    case "downloaded":
      return downloadedText
    case "cancelled":
      return null
  }
}

export function exportRequest(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  const token = apiToken()
  if (token) headers.set("Authorization", `Bearer ${token}`)
  return fetch(`/api${path}`, { ...init, headers })
}

export type ChosenTarget =
  | { status: "chosen"; grant: string; path: string }
  | { status: "unavailable"; outcome: ExportOutcome }
  | { status: "declined"; outcome: ExportOutcome }

// Public because a dialog that names the destination must settle it before it writes.
export async function chooseExportTarget(request: ExportRequest): Promise<ChosenTarget> {
  const target = await apiFetch<SaveTarget>("/app/export-file/target", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: request.dialogTitle, fileName: request.fileName }),
  })

  // No window means a browser tab on the dev server. The browser download is the only option.
  if (!target.available) return { status: "unavailable", outcome: { status: "downloaded" } }
  if (!target.path || !target.grant) return { status: "declined", outcome: { status: "cancelled" } }

  // The host appended an extension. The replacement is not yet confirmed.
  if (target.confirmOverwrite) {
    const replace = await dialog.confirm({
      title: request.overwrite.title,
      message: request.overwrite.message.replace("{0}", target.path),
      destructive: true,
      confirmLabel: request.overwrite.confirmLabel,
      cancelLabel: request.overwrite.cancelLabel,
    })
    if (!replace) return { status: "declined", outcome: { status: "cancelled" } }
  }

  return { status: "chosen", grant: target.grant, path: target.path }
}

// Failures come back as JSON even from file routes. The message is read from that body.
async function ok(response: Response): Promise<Response> {
  if (response.ok) return response

  const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null
  throw new ApiError(
    body?.message ?? body?.error ?? response.statusText ?? `Request failed with status ${response.status}`,
    response.status,
    body?.error,
  )
}

// Prefers the RFC 5987 filename* form. It keeps non-Latin names intact.
function fileNameFromDisposition(header: string | null): string {
  if (!header) return "download"

  const encoded = /(?:^|;)\s*filename\*=(?:UTF-8|utf-8)''([^;]+)/i.exec(header)
  if (encoded?.[1]) {
    try {
      return decodeURIComponent(encoded[1])
    } catch {
      // A malformed encoding must not fail the export.
    }
  }

  // Anchored to a parameter boundary so it does not match inside filename*.
  const plain = /(?:^|;)\s*filename\s*=\s*"?([^";]+)"?/i.exec(header)
  return plain?.[1]?.trim() || "download"
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = fileName
  // Firefox only respects a click on a link that is in the document.
  document.body.append(link)
  link.click()
  link.remove()
  // Revoking synchronously can cancel the download in some engines.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
