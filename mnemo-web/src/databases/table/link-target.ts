import { isSafeUrl } from "@/notes/editor/schema/safe-url"

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const PHONE = /^[0-9 +\-().]+$/

/** URL text is shown without `http://`, `https://` or a trailing slash. */
export function linkText(type: string | undefined, text: string): string {
  if (type !== "url") return text
  const short = text.trim().replace(/^https?:\/\//i, "").replace(/^([^/?#]+)\/$/, "$1")
  return short === "" ? text : short
}

/**
 * Null means the text stays plain. Only http, https, mailto and tel links are opened.
 * Text with no scheme gets one from the property type.
 */
export function linkTarget(type: string | undefined, text: string): string | null {
  const value = text.trim()
  if (value === "" || !isSafeUrl(value)) return null
  if (type === "email") {
    if (SCHEME.test(value)) return /^mailto:[^?\s]+$/i.test(value) ? value : null
    // An email cell holds only an address. A query would open a filled-in message.
    return value.includes("@") && !/[\s?]/.test(value) ? `mailto:${value}` : null
  }
  if (type === "phone") {
    const number = value.replace(/^tel:/i, "")
    return PHONE.test(number) && /\d/.test(number) ? `tel:${number.replace(/\s+/g, "")}` : null
  }
  if (type !== "url") return null
  if (SCHEME.test(value)) return /^https?:/i.test(value) ? value : null
  if (value.startsWith("//") || value.startsWith("/") || /\s/.test(value)) return null
  return `https://${value}`
}
