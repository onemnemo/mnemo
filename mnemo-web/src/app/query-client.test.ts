import { beforeEach, describe, expect, it, vi } from "vitest"

const reportError = vi.hoisted(() => vi.fn())
vi.mock("@/stores/report-error", () => ({ reportError, errorText: () => "ApiError" }))

import { queryClient } from "./query-client"

beforeEach(() => {
  reportError.mockClear()
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})

async function failMutation(meta?: { silentError?: boolean }): Promise<void> {
  await queryClient
    .getMutationCache()
    .build(queryClient, { mutationFn: () => Promise.reject(new Error("boom")), meta })
    .execute(undefined)
    .catch(() => undefined)
}

describe("the mutation failure handler", () => {
  it("reports a failed mutation to the inbox with its error category", async () => {
    await failMutation()

    expect(reportError).toHaveBeenCalledWith("error", expect.any(String), { detail: "ApiError" })
  })

  it("leaves a mutation that reports its own failure alone", async () => {
    await failMutation({ silentError: true })

    expect(reportError).not.toHaveBeenCalled()
  })
})
