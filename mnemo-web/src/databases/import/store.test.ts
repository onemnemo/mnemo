import { beforeEach, describe, expect, it } from "vitest"

import { useToastStore } from "@/stores/toast"

import { useCsvImport, warnPasteTooManyRows } from "./store"

const t = (_ns: string, key: string) => key

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
  useCsvImport.setState({ target: null })
})

describe("warnPasteTooManyRows", () => {
  it("offers the CSV import where databases can be made", () => {
    warnPasteTooManyRows(t, true, "f1")

    const [toast] = useToastStore.getState().toasts
    expect(toast.title).toBe("DatabasePasteTooManyRowsImport")
    expect(toast.primary?.label).toBe("DatabaseCsvImportAction")
    toast.primary?.onClick()
    expect(useCsvImport.getState().target).toEqual({ folderId: "f1" })
  })

  it("only states the limit where databases cannot be made", () => {
    warnPasteTooManyRows(t, false)

    const [toast] = useToastStore.getState().toasts
    expect(toast.title).toBe("DatabasePasteTooManyRowsLimit")
    expect(toast.primary).toBeUndefined()
  })
})
