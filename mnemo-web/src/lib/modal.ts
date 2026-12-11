// Window shortcuts check this before acting so Space cannot grade a card behind a dialog.
// Radix sets role and data-state on every open dialog. The DOM check covers them all.
export function isModalOpen(): boolean {
  return document.querySelector('[role="dialog"][data-state="open"]') !== null
}
