import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { labelOf } from "@/notes/proofing/language-names"
import { useInvalidateProofing, useProofingPersonalWords, useProofingStatus } from "@/notes/proofing/status"
import { useBrokenLanguageToast } from "@/notes/proofing/useBrokenLanguageToast"
import { useLanguageNamer } from "@/notes/proofing/useLanguageNamer"
import { useSettingsStore, useSettingValue } from "@/settings/store"

import { SettingRowShell } from "../SettingRowShell"
import { Section, SettingsPageShell } from "../kit"
import { ProofingLanguagesDialog } from "./ProofingLanguagesDialog"
import { ProofingWordsDialog } from "./ProofingWordsDialog"

const NS = "Settings"

const NO_LANGUAGES: readonly string[] = []

/**
 * Spelling, in Application rather than under Notes.
 *
 * It reads at first like a notes setting, but a card front and a mind map node
 * are prose the user typed too, and the moment this lives under Notes the
 * others either go unchecked or grow a second copy of the same switch.
 *
 * The active set comes from the host's status, never from the stored key:
 * resolving it takes the stored preference and what is actually available, and
 * only the host can see both.
 */
export function ProofingPage() {
  const t = useT()
  const st = (key: string, params?: Record<string, string | number>) => t(NS, key, params)
  const namer = useLanguageNamer()

  const { data: status } = useProofingStatus()
  const { data: personal } = useProofingPersonalWords()
  const invalidate = useInvalidateProofing()
  const enabled = useSettingValue("Proofing.Enabled", true)
  const setValue = useSettingsStore((state) => state.setValue)
  const [dialog, setDialog] = useState<"languages" | "words" | null>(null)

  const catalog = status?.languages
  const active = status?.active ?? NO_LANGUAGES
  useBrokenLanguageToast(catalog, active)

  const activeLanguages = active.flatMap((id) => catalog?.find((entry) => entry.id === id) ?? [])
  const names = activeLanguages.map((language) => labelOf(language, activeLanguages, namer))

  return (
    <SettingsPageShell>
      <Section>
        <SettingRowShell title={st("ProofingEnable")} description={st("ProofingEnableDescription")}>
          <Switch
            checked={enabled}
            label={st("ProofingEnable")}
            onChange={(next) => {
              void setValue("Proofing.Enabled", next).then(invalidate)
            }}
          />
        </SettingRowShell>

        <SettingRowShell
          title={st("ProofingLanguagesTitle")}
          description={status ? (names.length > 0 ? names.join(", ") : st("ProofingLanguagesNone")) : undefined}
        >
          <Button variant="outline" disabled={!status} onClick={() => setDialog("languages")}>
            {st("ProofingLanguagesChange")}
          </Button>
        </SettingRowShell>

        <SettingRowShell
          title={st("ProofingWordsTitle")}
          description={
            personal
              ? tPlural(t, NS, "ProofingPersonalCount", personal.words.length)
              : undefined
          }
        >
          <Button variant="outline" onClick={() => setDialog("words")}>
            {st("ProofingPersonalManage")}
          </Button>
        </SettingRowShell>
      </Section>

      {dialog === "languages" && (
        <ProofingLanguagesDialog onClose={() => setDialog(null)} languages={catalog ?? []} active={active} />
      )}
      {dialog === "words" && <ProofingWordsDialog onClose={() => setDialog(null)} languages={catalog ?? []} />}
    </SettingsPageShell>
  )
}
