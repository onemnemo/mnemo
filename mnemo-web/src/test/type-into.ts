/**
 * Types into a controlled input the way a person would. React tracks the value it last rendered,
 * so a plain assignment is ignored. The native setter changes the value past that tracking and
 * the input event tells React to read it. Call it inside `act`.
 */
export function typeInto(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}
