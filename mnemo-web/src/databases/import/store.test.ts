import { beforeEach, describe, expect, it } from "vitest"

import { useToastStore } from "@/stores/toast"

import { useCsvImport, warnPasteTooManyRows } from "./store"

const t = (_ns: string, key: string) => key

beforeEach(() => {
  useToastStore.setState({ toasts: [] })
  useCsvImport.setState({ target: null })
})

describe("warnPasteTooManyRows", () => {
  it("offers the CSV import into the folder it was given", () => {
    warnPasteTooManyRows(t, "f1")

    const [toast] = useToastStore.getState().toasts
    expect(toast.title).toBe("DatabasePasteTooManyRowsImport")
    expect(toast.primary?.label).toBe("DatabaseCsvImportAction")
    toast.primary?.onClick()
    expect(useCsvImport.getState().target).toEqual({ folderId: "f1" })
  })
})
