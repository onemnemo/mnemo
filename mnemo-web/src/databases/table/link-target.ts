/** Where a URL, email or phone cell's text leads when it is clicked. Pure. */

import { isSafeUrl } from "@/notes/editor/schema/safe-url"

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const PHONE = /^[0-9 +\-().]+$/

/** The text a link cell shows. A web address leaves out the scheme and a closing slash. */
export function linkText(type: string | undefined, text: string): string {
  if (type !== "url") return text
  const short = text.trim().replace(/^https?:\/\//i, "").replace(/^([^/?#]+)\/$/, "$1")
  return short === "" ? text : short
}

/**
 * The address to open for a link cell, or null when the text must stay plain: empty text, a scheme other
 * than http, https, mailto or tel, or a phone number with other characters. Text with no scheme gets
 * `https://`, `mailto:` or `tel:` by the property type.
 */
export function linkTarget(type: string | undefined, text: string): string | null {
  const value = text.trim()
  if (value === "" || !isSafeUrl(value)) return null
  if (type === "email") {
    if (SCHEME.test(value)) return /^mailto:[^?\s]+$/i.test(value) ? value : null
    // A cell holds an address, so text with a query stays plain rather than opening a filled-in message.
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
