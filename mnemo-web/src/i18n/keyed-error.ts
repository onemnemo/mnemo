// The message is a translation key so the toast shows it in the reader's language.
export class KeyedError extends Error {
  readonly ns: string
  readonly key: string

  constructor(ns: string, key: string) {
    super(`${ns}.${key}`)
    this.name = "KeyedError"
    this.ns = ns
    this.key = key
  }
}
