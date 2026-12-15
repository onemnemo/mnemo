// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useSettingsStore } from "@/settings/store"

import { useProfilePictureUpload } from "./useProfilePictureUpload"

const uploadProfilePicture = vi.hoisted(() => vi.fn((_file: File) => Promise.resolve("asset:abc")))
vi.mock("./assets", async (original) => ({ ...(await original<object>()), uploadProfilePicture }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let upload: ReturnType<typeof useProfilePictureUpload>
const setValue = vi.fn((_key: string, _value: unknown) => Promise.resolve())

function Probe() {
  upload = useProfilePictureUpload()
  return null
}

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  setValue.mockClear()
  uploadProfilePicture.mockClear()
  useSettingsStore.setState({ values: {}, loaded: true, failed: false, setValue })
  act(() =>
    root.render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function picture(name = "me.png", size = 1000): File {
  const file = new File(["x"], name, { type: "image/png" })
  Object.defineProperty(file, "size", { value: size })
  return file
}

describe("the profile picture upload", () => {
  it("saves the uploaded picture", async () => {
    await act(() => upload.accept(picture()))
    expect(setValue).toHaveBeenCalledWith("User.ProfilePicture", "asset:abc")
    expect(upload.problem).toBeNull()
    expect(upload.uploading).toBe(false)
  })

  it("rejects a file that is too large without uploading it", async () => {
    await act(() => upload.accept(picture("big.png", 50 * 1024 * 1024)))
    expect(uploadProfilePicture).not.toHaveBeenCalled()
    expect(upload.problem).not.toBeNull()
  })

  it("says so when the upload fails", async () => {
    uploadProfilePicture.mockRejectedValueOnce(new Error("offline"))
    await act(() => upload.accept(picture()))
    expect(setValue).not.toHaveBeenCalled()
    expect(upload.problem).toBe("ProfilePictureUploadFailed")
    expect(upload.uploading).toBe(false)
  })
})
