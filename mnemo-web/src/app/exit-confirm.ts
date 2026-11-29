// The topbar button alone would miss Alt+F4 and the taskbar close item.

import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { getSettingValue } from "@/settings/store"
import { dialog } from "@/stores/dialog"

import { onShutdownGuard } from "./shutdown"

// Must match the defaultValue in the settings schema.
const CONFIRM_EXIT_DEFAULT = true

export function installExitConfirm(): () => void {
  return onShutdownGuard(async () => {
    if (!getSettingValue<boolean>("App.ConfirmExit", CONFIRM_EXIT_DEFAULT)) return true

    // Read at call time so the prompt follows a language change made after startup.
    const t = createTranslate(useI18nStore.getState().bundle)
    return dialog.confirm({
      title: t("Topbar", "ConfirmExitTitle"),
      message: t("Topbar", "ConfirmExitMessage"),
      confirmLabel: t("Topbar", "ConfirmExitButton"),
      cancelLabel: t("Common", "Cancel"),
    })
  })
}
