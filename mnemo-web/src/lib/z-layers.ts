// They need compatible ancestor stacking contexts.
export const Z_LAYERS = {
  peek: 90,
  sidebarStrip: 91,
  sidebarSheet: 92,
  // Pinned by a test against components/ui/menu-styles.ts and components/ui/popover.tsx.
  menu: 95,
  onboarding: 130,
  modal: 140,
  nestedModal: 145,
  // At the menu tier it would paint behind the dialog. Pinned in components/ui/modal-menu.ts.
  modalMenu: 150,
  // Must match the palette utility class in components/shell/palette/palette-layer.ts.
  palette: 160,
  // Below the toasts and dialogs so a question the app asks shows first.
  progress: 170,
  toast: 220,
  dialog: 230,
} as const
