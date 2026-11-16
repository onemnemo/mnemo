import { AppIcon } from "@/components/icon/AppIcon"
import { IconButton } from "@/components/ui/icon-button"
import { FOCUS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { RELEASES_URL } from "@/app/links"
import { openExternally } from "@/lib/external"
import { cn } from "@/lib/utils"

import type { ChangeKind, ChangelogRelease } from "./changelog"

const GROUP_LABEL: Record<Exclude<ChangeKind, "other">, string> = {
  new: "ReleaseNotesNew",
  improved: "ReleaseNotesImproved",
  fixed: "ReleaseNotesFixed",
  removed: "ReleaseNotesRemoved",
  security: "ReleaseNotesSecurity",
}

interface ReleaseNotesViewProps {
  version: string
  notes: ChangelogRelease | null
  /** Present when the notes sit inside the what's new dialog and have somewhere to go back to. */
  onBack?: () => void
  onClose: () => void
}

/** The installed release's changes by group, with older versions behind a link to GitHub. */
export function ReleaseNotesView({ version, notes, onBack, onClose }: ReleaseNotesViewProps) {
  const t = useT()

  return (
    <div className="flex min-h-0 flex-1 animate-[fade-in_var(--duration-normal)_var(--ease-out)] flex-col">
      <header className="flex h-14 flex-none items-center gap-1 px-3">
        {onBack ? <IconButton label={t("Common", "Back")} icon="arrow-left" onClick={onBack} /> : null}
        <h2 className={cn("text-[15px] font-semibold tracking-[-0.006em]", onBack ? "pl-1" : "pl-2.5")}>
          {t("App", "ReleaseNotesTitle")}
        </h2>
        <span className="flex-1" />
        <IconButton label={t("Common", "Close")} icon="x" onClick={onClose} />
      </header>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto border-t border-line px-6 pb-5 pt-4">
        <div className="mb-2 text-[18px] font-semibold tracking-[-0.012em]">{notes?.version ?? version}</div>
        {notes?.summary ? <p className="mb-4 text-[14px] leading-5 text-ink-2">{notes.summary}</p> : <div className="mb-2" />}
        {notes && notes.groups.length > 0 ? (
          <div className="flex flex-col gap-4">
            {notes.groups.map((group) => (
              <section key={group.heading ?? group.kind}>
                <h3 className="mb-1.5 text-[12px] font-medium text-ink-3">
                  {group.kind === "other" ? group.heading : t("App", GROUP_LABEL[group.kind])}
                </h3>
                {group.paragraphs.map((text) => (
                  <p key={text} className="mb-2 text-[14px] leading-5 text-ink-2">
                    {text}
                  </p>
                ))}
                <ul className="flex flex-col gap-1.5">
                  {group.items.map((item, i) => (
                    <li key={i} className="flex items-baseline gap-2.5 text-[14px] leading-5 text-ink-2">
                      <span aria-hidden className="mt-[7px] size-1 flex-none rounded-full bg-ink-4" />
                      <span>
                        {item.area ? <span className="font-medium text-ink">{item.area}. </span> : null}
                        {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className="text-[14px] leading-5 text-ink-3">{t("App", "ReleaseNotesEmpty")}</p>
        )}
      </div>

      <footer className="flex h-12 flex-none items-center border-t border-line px-6">
        <button
          type="button"
          onClick={() => openExternally(RELEASES_URL)}
          className={cn(
            "-ml-1.5 inline-flex h-8 items-center gap-1.5 rounded-md px-1.5 text-[13.5px] text-ink-2 transition-colors duration-[var(--duration-fast)] hover:text-ink",
            FOCUS,
          )}
        >
          {t("App", "ReleaseNotesOlder")}
          <AppIcon name="external-link" size={13} className="text-ink-3" />
        </button>
      </footer>
    </div>
  )
}
