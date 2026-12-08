import { describe, expect, it, vi } from "vitest"

import { addVaultImages, stageVaultImages } from "./vault-images"

const image = (name: string, size = 1) => {
  const file = new File(["x"], name)
  Object.defineProperty(file, "size", { value: size })
  return file
}

describe("stageVaultImages", () => {
  const note = (path: string, text: string) => ({ path, file: new File([text], "n.md") })

  it("stages what the notes name and leaves out what cannot be staged", async () => {
    const images = new Map<string, File>()
    addVaultImages(images, [
      { file: image("My Cell.png"), path: "Vault/attachments" },
      { file: image("unused.png"), path: "Vault" },
      { file: image("bad.png"), path: "Vault" },
      { file: image("huge.png", 21 * 1024 * 1024), path: "Vault" },
      { file: image("other.png"), path: "Removed" },
    ])
    const upload = vi.fn(async (file: File) => {
      if (file.name === "bad.png") throw new Error("refused")
      return { uploadId: `id-${file.name}` }
    })

    const text = "![](../attachments/my%20cell.png) ![[bad.png]] ![[huge.png]] ![[other.png]]"

    const staged = await stageVaultImages(images, [note("Vault/Biology", text)], upload)

    expect(staged).toEqual({ "id-My Cell.png": "Vault/attachments/My Cell.png" })
    expect(upload).toHaveBeenCalledTimes(2)
  })

  it("uploads every image when a note cannot be searched", async () => {
    const upload = vi.fn(async (file: File) => ({ uploadId: file.name }))
    const utf16 = { path: "Vault", file: new File([new Uint8Array([0xff, 0xfe, 0x21, 0x00])], "n.md") }

    await stageVaultImages(new Map([["Vault/a.png", image("a.png")]]), [utf16], upload)

    expect(upload).toHaveBeenCalledTimes(1)
  })

  it("uploads nothing for files picked on their own", async () => {
    const upload = vi.fn()

    expect(await stageVaultImages(new Map([["Vault/a.png", image("a.png")]]), [], upload)).toEqual({})
    expect(upload).not.toHaveBeenCalled()
  })
})
