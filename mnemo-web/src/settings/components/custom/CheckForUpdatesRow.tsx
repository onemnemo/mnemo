import { RELEASES_URL } from "@/app/links"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { openExternally } from "@/lib/external"
import { isUpdateWorking, nextUpdateAction, offersSkip, updateNote, type UpdateActionKind } from "@/updates/presentation"
import { useUpdateStore } from "@/updates/store"

import { formatVersion } from "../../version"
import { SettingRowShell } from "../SettingRowShell"

export function CheckForUpdatesRow({ title }: { title: string }) {
  const t = useT()
  const status = useUpdateStore((s) => s.status)
  const busy = useUpdateStore((s) => s.busy)

  const note = updateNote(status)
  const action = nextUpdateAction(status)

  return (
    <SettingRowShell
      title={title}
      description={
        <>
          {t("Settings", "CurrentVersionLabelFormat", { 0: formatVersion(status?.version) })}
          {note ? <span className="mt-0.5 block">{t("Settings", note.key, note.params)}</span> : null}
        </>
      }
    >
      {offersSkip(status) && (
        <Button
          variant="ghost"
          size="sm"
          disabled={status?.skipped}
          onClick={() => void useUpdateStore.getState().skip()}
        >
          {t("Settings", "SkipThisVersion")}
        </Button>
      )}
      <Button variant="outline" size="sm" disabled={isUpdateWorking(status, busy)} onClick={() => run(action.kind)}>
        {t("Settings", action.label)}
      </Button>
    </SettingRowShell>
  )
}

function run(kind: UpdateActionKind): void {
  const store = useUpdateStore.getState()
  switch (kind) {
    case "apply":
      void store.apply()
      return
    case "download":
      void store.download()
      return
    case "open-releases":
      openExternally(RELEASES_URL)
      return
    case "check":
      void store.check(false)
      return
  }
}
