// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { InboxButton } from "./InboxButton"
import type { InboxItem } from "./types"

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown[]>,
  markRead: vi.fn(),
  archive: vi.fn(),
  markAllRead: vi.fn(),
  archiveRead: vi.fn(),
  apply: vi.fn(),
  openSettings: vi.fn(),
  views: [] as string[],
}))

vi.mock("./api", () => ({
  useInboxEvents: () => {},
  useInboxQuery: (view: string) => {
    mocks.views.push(view)
    return { data: mocks.data[view] ?? [] }
  },
  useMarkRead: () => ({ mutate: mocks.markRead }),
  useArchive: () => ({ mutate: mocks.archive }),
  useMarkAllRead: () => ({ mutate: mocks.markAllRead }),
  useArchiveRead: () => ({ mutate: mocks.archiveRead }),
}))
vi.mock("@/i18n/useT", () => ({
  useT: () => (ns: string, key: string, params?: Record<string, string | number>) => `${ns}.${key}${params ? `:${Object.values(params).join(",")}` : ""}`,
}))
vi.mock("@/settings/dialog-store", () => ({ openSettings: mocks.openSettings }))
vi.mock("@/updates/store", () => ({ useUpdateStore: { getState: () => ({ apply: mocks.apply }) } }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (id: string, kind: string, over: Partial<InboxItem> = {}): InboxItem => ({
  id,
  kind,
  title: id,
  detail: null,
  action: null,
  actionArg: null,
  createdAt: new Date(Date.now() - 2 * 60_000).toISOString(),
  readAt: null,
  archivedAt: null,
  ...over,
})

const update = item("u", "update-ready", { detail: "0.9.0", action: "restart", actionArg: "0.9.0" })
const failed = item("f", "backup-failed", { detail: "Folder not reachable" })
const readItem = item("r", "import-failed", { detail: "bad file", readAt: new Date().toISOString() })

let host: HTMLDivElement
let root: Root

function show() {
  act(() => {
    root.render(
      <StrictMode>
        <InboxButton />
      </StrictMode>,
    )
  })
}

const trigger = () => host.querySelector<HTMLButtonElement>('button[aria-label^="Inbox.Title"]')!
const open = () => act(() => trigger().click())
const panel = () => document.querySelector<HTMLElement>('[role="dialog"]')
const rows = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] [data-inbox-row]'))
const header = (label: string) => document.querySelector<HTMLElement>(`[role="dialog"] button[aria-label="${label}"]`)!

function openMenu(button: HTMLElement) {
  act(() => {
    button.focus()
    button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
  })
}

const menuItems = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]'))

beforeEach(() => {
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
  mocks.data = {}
  mocks.views = []
  vi.clearAllMocks()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe("the inbox icon", () => {
  it("names the unread count for a screen reader", () => {
    mocks.data = { unread: [failed, update] }
    show()
    expect(trigger().getAttribute("aria-label")).toBe("Inbox.TitleUnread:2")
  })

  it("is plain Inbox when nothing is unread", () => {
    show()
    expect(trigger().getAttribute("aria-label")).toBe("Inbox.Title")
  })

  it("shows a count of unread items that need action", () => {
    mocks.data = { unread: [failed, update, item("g", "import-failed")] }
    show()
    expect(host.querySelector('[data-testid="inbox-count"]')!.textContent).toBe("2")
    expect(host.querySelector('[data-testid="inbox-dot"]')).toBeNull()
  })

  it("shows a quiet dot when only an update waits", () => {
    mocks.data = { unread: [update] }
    show()
    expect(host.querySelector('[data-testid="inbox-count"]')).toBeNull()
    expect(host.querySelector('[data-testid="inbox-dot"]')).not.toBeNull()
  })

  it("shows nothing when nothing waits", () => {
    show()
    expect(host.querySelector('[data-testid="inbox-count"]')).toBeNull()
    expect(host.querySelector('[data-testid="inbox-dot"]')).toBeNull()
  })
})

describe("the popover", () => {
  it("opens over the page with a header, a filter button and a more button", () => {
    mocks.data = { all: [failed] }
    show()
    open()
    expect(panel()).not.toBeNull()
    expect(panel()!.textContent).toContain("Inbox.Title")
    expect(header("Inbox.Filter")).not.toBeNull()
    expect(header("Inbox.More")).not.toBeNull()
  })

  it("shows the faint icon and one line when there is nothing", () => {
    show()
    open()
    expect(panel()!.textContent).toContain("Inbox.Empty")
    expect(rows()).toHaveLength(0)
  })

  it("lists unread rows, a hairline, then read rows", () => {
    mocks.data = { all: [update, failed, readItem] }
    show()
    open()
    expect(rows().map((row) => row.dataset.unread)).toEqual(["true", "true", undefined])
    const separator = panel()!.querySelector('[role="separator"]')
    expect(separator).not.toBeNull()
    const order = Array.from(panel()!.querySelectorAll('[data-inbox-row], [role="separator"]'))
    expect(order.indexOf(separator!)).toBe(2)
  })

  it("draws no hairline when everything is unread", () => {
    mocks.data = { all: [update, failed] }
    show()
    open()
    expect(panel()!.querySelector('[role="separator"]')).toBeNull()
  })

  it("gives a row an icon, a one line title and detail and at most one quiet button", () => {
    mocks.data = { all: [update, failed] }
    show()
    open()
    const [updateRow, failedRow] = rows()
    expect(updateRow.textContent).toContain("Inbox.TitleUpdateReady:0.9.0")
    expect(updateRow.textContent).toContain("Inbox.DetailUpdateReady")
    expect(updateRow.textContent).toContain("Inbox.Restart")
    expect(updateRow.querySelector("svg")).not.toBeNull()
    expect(failedRow.textContent).toContain("Inbox.DetailBackupFailed")
    // The raw host text never reaches the row.
    expect(failedRow.textContent).not.toContain("Folder not reachable")
    expect(failedRow.textContent).not.toContain("Inbox.Restart")
  })

  it("clicking the update row restarts and closes the popover", () => {
    mocks.data = { all: [update] }
    show()
    open()
    act(() => rows()[0].click())
    expect(mocks.apply).toHaveBeenCalledOnce()
  })

  it("makes the title the one button of a row and Restart a real button", () => {
    mocks.data = { all: [update] }
    show()
    open()
    const buttons = Array.from(rows()[0].querySelectorAll("button"), (el) => el.textContent?.trim() || el.getAttribute("aria-label"))
    expect(rows()[0].getAttribute("role")).toBeNull()
    expect(rows()[0].getAttribute("tabindex")).toBeNull()
    expect(buttons[0]).toBe("Inbox.TitleUpdateReady:0.9.0")
    expect(buttons).toContain("Inbox.Restart")
    const restart = Array.from(rows()[0].querySelectorAll("button")).find((el) => el.textContent === "Inbox.Restart")!
    act(() => restart.click())
    expect(mocks.apply).toHaveBeenCalledOnce()
  })

  it("opens the updates page from an offered update", () => {
    const offered = item("o", "update-available", { detail: "0.9.0", action: "open-updates", actionArg: "0.9.0" })
    mocks.data = { all: [offered] }
    show()
    open()
    expect(rows()[0].textContent).toContain("Inbox.TitleUpdateAvailable:0.9.0")
    act(() => rows()[0].click())
    expect(mocks.openSettings).toHaveBeenCalledWith("Updates")
    expect(mocks.markRead).toHaveBeenCalledWith("o")
  })

  it("clicking a failure marks it read", () => {
    mocks.data = { all: [failed] }
    show()
    open()
    act(() => rows()[0].click())
    expect(mocks.markRead).toHaveBeenCalledWith("f")
    expect(mocks.apply).not.toHaveBeenCalled()
  })

  it("keeps Mark read and Archive on the row for the hover swap", () => {
    mocks.data = { all: [failed] }
    show()
    open()
    const markRead = rows()[0].querySelector<HTMLElement>('button[aria-label="Inbox.MarkRead"]')!
    const archive = rows()[0].querySelector<HTMLElement>('button[aria-label="Inbox.Archive"]')!
    act(() => markRead.click())
    act(() => archive.click())
    expect(mocks.markRead).toHaveBeenCalledWith("f")
    expect(mocks.archive).toHaveBeenCalledWith("f")
    expect(mocks.apply).not.toHaveBeenCalled()
  })

  it("offers only Archive on a row that is already read", () => {
    mocks.data = { all: [readItem] }
    show()
    open()
    expect(rows()[0].querySelector('button[aria-label="Inbox.MarkRead"]')).toBeNull()
    expect(rows()[0].querySelector('button[aria-label="Inbox.Archive"]')).not.toBeNull()
  })
})

describe("the menus", () => {
  it("filters by All, Unread or Archived with a tick on the chosen one", () => {
    mocks.data = { all: [failed], unread: [failed], archived: [readItem] }
    show()
    open()
    openMenu(header("Inbox.Filter"))
    const choices = menuItems()
    expect(choices.map((choice) => choice.textContent)).toEqual(["Inbox.FilterAll", "Inbox.FilterUnread", "Inbox.FilterArchived"])
    expect(choices.map((choice) => choice.getAttribute("aria-checked"))).toEqual(["true", "false", "false"])

    act(() => choices[2].click())
    expect(mocks.views).toContain("archived")
    expect(rows()[0].textContent).toContain("Inbox.DetailImportFailed_one")
    // An archived row has nothing left to archive.
    expect(rows()[0].querySelector('button[aria-label="Inbox.Archive"]')).toBeNull()
  })

  it("marks everything read or archives what is read", () => {
    mocks.data = { all: [failed] }
    show()
    open()
    openMenu(header("Inbox.More"))
    expect(menuItems().map((entry) => entry.textContent)).toEqual(["Inbox.MarkAllRead", "Inbox.ArchiveAllRead"])
    act(() => menuItems()[0].click())
    expect(mocks.markAllRead).toHaveBeenCalledOnce()

    openMenu(header("Inbox.More"))
    act(() => menuItems()[1].click())
    expect(mocks.archiveRead).toHaveBeenCalledOnce()
  })
})


