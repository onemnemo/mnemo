import { MAX_IMAGE_BYTES } from "@/components/ui/image-editor/source"

const FETCH_TIMEOUT_MS = 15_000

// Below this a data URI is a tracking pixel or a lazy-load stand-in.
const PLACEHOLDER_BYTES = 64

export function mayCarryImage(types: readonly string[]): boolean {
  return types.includes("Files") || types.includes("text/uri-list") || types.includes("text/html")
}

// The img src comes first. A picture in a link holds the link URL.
export function imageUrlOf(data: Pick<DataTransfer, "getData">): string | null {
  const html = data.getData("text/html")
  const src = html
    ? (new DOMParser().parseFromString(html, "text/html").querySelector("img[src]")?.getAttribute("src")?.trim() ?? null)
    : null
  const listed =
    data
      .getData("text/uri-list")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith("#")) ?? null

  if (src && !isPlaceholderDataUri(src)) {
    return src
  }
  return listed ?? src
}

export function isPlaceholderDataUri(url: string): boolean {
  const bytes = dataUriBytes(url)
  if (!bytes) {
    return false
  }
  if (bytes.length < PLACEHOLDER_BYTES) {
    return true
  }
  const size = pixelSize(bytes)
  return size !== null && size[0] <= 2 && size[1] <= 2
}

function dataUriBytes(url: string): Uint8Array | null {
  const match = /^data:[^,]*?(;base64)?,(.*)$/is.exec(url)
  if (!match) {
    return null
  }
  try {
    const text = match[1] ? atob(match[2]) : decodeURIComponent(match[2])
    return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff)
  } catch {
    return null
  }
}

function pixelSize(bytes: Uint8Array): [number, number] | null {
  if (sniffImageType(bytes) === "image/png" && bytes.length >= 24) {
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    return [view.getUint32(16), view.getUint32(20)]
  }
  if (sniffImageType(bytes) === "image/gif" && bytes.length >= 10) {
    const view = new DataView(bytes.buffer, bytes.byteOffset)
    return [view.getUint16(6, true), view.getUint16(8, true)]
  }
  return null
}

export function sniffImageType(bytes: Uint8Array): string | null {
  const starts = (...signature: number[]) => signature.every((value, index) => bytes[index] === value)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png"
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg"
  if (starts(0x47, 0x49, 0x46, 0x38)) return "image/gif"
  if (starts(0x42, 0x4d)) return "image/bmp"
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp"
  }
  return null
}

export function isFetchableImageUrl(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol === "data:") {
    return /^data:image\//i.test(url)
  }
  if (parsed.protocol !== "https:") {
    return false
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (host === "localhost" || host.endsWith(".localhost")) {
    return false
  }
  if (host.includes(":")) {
    return isPublicIpv6(host)
  }
  const ipv4 = parseIpv4(host)
  if (ipv4) {
    return isPublicIpv4(ipv4)
  }
  return host.includes(".") && !host.endsWith(".")
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".")
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) {
    return null
  }
  const octets = parts.map(Number)
  return octets.every((octet) => octet <= 255) ? octets : null
}

function isPublicIpv4([a, b]: number[]): boolean {
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  )
}

function isPublicIpv6(host: string): boolean {
  if (host === "::" || host === "::1") {
    return false
  }
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)?.[1] ?? hexMappedIpv4(host)
  if (mapped) {
    const ipv4 = parseIpv4(mapped)
    return ipv4 !== null && isPublicIpv4(ipv4)
  }
  const first = parseInt(host.split(":")[0] || "0", 16)
  return !((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80)
}

/** The URL parser writes `::ffff:127.0.0.1` as `::ffff:7f00:1`. */
function hexMappedIpv4(host: string): string | null {
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (!match) {
    return null
  }
  const high = parseInt(match[1], 16)
  const low = parseInt(match[2], 16)
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
}

export async function fileFromImageUrl(url: string, fallbackName: string): Promise<File> {
  if (!isFetchableImageUrl(url)) {
    throw new Error("The address is not one the map fetches pictures from.")
  }
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`The picture could not be fetched (${response.status}).`)
  }
  const declared = Number(response.headers.get("content-length"))
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
    throw new Error("The picture is larger than the upload limit.")
  }
  const bytes = await readCapped(response, MAX_IMAGE_BYTES)
  const type = sniffImageType(bytes)
  if (!type) {
    throw new Error("The address is not a picture the map can hold.")
  }
  return new File([bytes], nameOf(url) ?? fallbackName, { type })
}

async function readCapped(response: Response, cap: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader()
  if (!reader) {
    const whole = new Uint8Array(await response.arrayBuffer())
    if (whole.length > cap) {
      throw new Error("The picture is larger than the upload limit.")
    }
    return whole
  }
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    total += value.length
    if (total > cap) {
      await reader.cancel()
      throw new Error("The picture is larger than the upload limit.")
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function nameOf(url: string): string | null {
  if (url.startsWith("data:")) {
    return null
  }
  try {
    const last = new URL(url).pathname.split("/").pop()
    return last ? decodeURIComponent(last) : null
  } catch {
    return null
  }
}
