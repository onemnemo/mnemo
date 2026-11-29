// Running the old and the new app on one profile is unsafe.

import { apiFetch } from "@/api/client"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { reportError } from "@/stores/report-error"

interface LegacyInstallCheckDto {
  shouldWarn: boolean
}

export function checkLegacyInstallWarning(): void {
  void apiFetch<LegacyInstallCheckDto>("/app/legacy-install-check", { method: "POST" })
    .then((result) => {
      if (!result.shouldWarn) return

      const t = createTranslate(useI18nStore.getState().bundle)
      reportError("legacy-install", t("App", "LegacyInstallWarningTitle"), {
        description: t("App", "LegacyInstallWarningBody"),
        durationMs: 0,
      })
    })
    .catch((error: unknown) => {
      console.error("[legacy-install] could not check for an old install", error)
    })
}
