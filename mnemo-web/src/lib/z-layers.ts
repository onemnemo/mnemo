/**
 * Stacking levels for the shell overlays. These values require compatible ancestor stacking
 * contexts. Drag layers are managed separately; tooltips remain above dialogs.
 */
export const Z_LAYERS = {
  /**
   * The side peek when it overlays the canvas instead of taking a column. It is a
   * reading surface over a module rather than chrome over the app, so it sits below
   * every layer here and below the window resize edges too.
   */
  peek: 90,
  /** The collapsed sidebar's edge strip, just above the peek. */
  sidebarStrip: 91,
  /** The collapsed sidebar sliding in as a sheet: over the peek, under menus. */
  sidebarSheet: 92,
  /**
   * Menus, context menus and popovers. They portal to the body, so without a tier of
   * their own they compare against the whole app from the root stacking context, and a
   * surface as low as an overlaying side peek painted over them, its own options menu
   * included. Deliberately still under the window resize edges, which is where they
   * have always been. Spelled as a utility class in components/ui/menu-styles.ts and
   * components/ui/popover.tsx; the peek z test pins those two to this number.
   */
  menu: 95,
  onboarding: 130,
  modal: 140,
  /**
   * A dialog opened from inside another: the review presets window over settings. Above
   * the dialog it came from, below the menus and select lists opened inside it.
   */
  nestedModal: 145,
  /**
   * A menu opened from inside a modal. Menus portal to the body and compare against the
   * whole app, so at their own tier one opened inside a dialog paints behind it and reads
   * as a control that does nothing. Only those opt up: leaving every menu here would put
   * them over the window resize edges, which is not where they have ever been. Spelled as
   * a utility class in components/ui/modal-menu.ts, which is pinned to this number.
   */
  modalMenu: 150,
  /**
   * The command palette, over every dialog and the menus opened inside one. Spelled as a
   * utility class in components/shell/palette/palette-layer.ts, which is pinned to this number.
   */
  palette: 160,
  /**
   * The paste staging overlay: a scrim with a cancel in it, held up for as long as
   * restaging a multi image paste takes. A takeover rather than feedback, so it sits
   * above the modal band and below the toasts and the dialog queue: a progress readout
   * must lose to a question the app asks, and the exit confirm can arrive at any moment.
   */
  progress: 170,
  toast: 220,
  dialog: 230,
} as const
