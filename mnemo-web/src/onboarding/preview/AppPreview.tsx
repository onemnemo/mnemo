import { BrandLogo } from "@/components/brand/BrandLogo"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"

const ROW = "flex h-[19px] flex-none items-center gap-[5px] rounded-sm px-[5px] text-[9.5px] text-ink-2"

function Row({ icon, label, nested = false, active = false }: { icon: string; label: string; nested?: boolean; active?: boolean }) {
  return (
    <div className={cn(ROW, nested && "pl-3.5", active && "bg-frame-active font-medium text-ink")}>
      <AppIcon name={icon} size={10} strokeWidth={1.75} className="text-ink-3" />
      <span className="truncate">{label}</span>
    </div>
  )
}

function Task({ label, done = false }: { label: string; done?: boolean }) {
  return (
    <div className={cn("mt-1.5 flex items-center gap-1.5 text-[10px]", done ? "text-ink-3" : "text-ink-2")}>
      {done ? (
        <span className="grid size-2.5 place-items-center rounded-[3px] bg-accent text-accent-fg">
          <AppIcon name="check" size={8} strokeWidth={3} />
        </span>
      ) : (
        <span className="size-2.5 rounded-[3px] shadow-[inset_0_0_0_1.2px_var(--ink-4)]" />
      )}
      {label}
    </div>
  )
}

// A still picture of a page that follows the name, theme and accent as they are picked.
export function AppPreview({ name }: { name: string }) {
  const t = useT()
  const { colour, pictureUrl } = useProfileIdentity()
  const shown = name.trim()
  const [before, after = ""] = t("Onboarding", "SampleBody").split("{0}")

  return (
    <div
      aria-hidden
      className="absolute left-1/2 top-1/2 h-[288px] w-[392px] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-lg bg-canvas text-ink shadow-pop"
    >
      <div className="absolute inset-y-0 left-0 flex w-[118px] flex-col gap-0.5 bg-frame px-[7px] py-[9px] shadow-[inset_-1px_0_0_var(--line)]">
        <div className="flex h-4 items-center px-1">
          <BrandLogo width={14} height={11} />
        </div>
        <div className="mb-1.5 mt-1 flex h-[19px] items-center gap-[5px] rounded-sm px-1.5 text-[9.5px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]">
          <AppIcon name="search" size={10} strokeWidth={1.75} />
          {t("Topbar", "SearchLabel")}
        </div>
        <Row icon="folder-open" label={t("Onboarding", "SampleStudy")} />
        <Row icon="file-text" label={t("Onboarding", "SamplePhotosynthesis")} nested active />
        <Row icon="file-text" label={t("Onboarding", "SampleEigen")} nested />
        <Row icon="folder" label={t("Onboarding", "SampleReading")} />
        <div className="mt-auto flex h-6 flex-none items-center gap-1.5 px-[5px] text-[9.5px] font-semibold">
          <ProfileMark name={shown} colour={colour} pictureUrl={pictureUrl} size={14} />
          <span className={cn("min-w-0 flex-1 truncate", !shown && "font-normal text-ink-3")}>
            {shown || t("Onboarding", "YouPlaceholder")}
          </span>
          <AppIcon name="chevrons-up-down" size={8} strokeWidth={2} className="text-ink-3" />
        </div>
      </div>

      <div className="absolute inset-y-0 left-[118px] right-0 px-7 py-[30px]">
        <div className="text-[20px] leading-5">🌿</div>
        <div className="mt-2 text-[17px] font-bold tracking-[-0.01em]">{t("Onboarding", "SamplePhotosynthesis")}</div>
        <p className="m-0 mt-2 text-[10px] leading-[15.5px] text-ink-2">
          {before}
          <span className="text-accent">{t("Onboarding", "SampleLink")}</span>
          {after}
        </p>
        <div className="mt-3 text-[11.5px] font-[650]">{t("Onboarding", "SampleHeading")}</div>
        <Task label={t("Onboarding", "SampleTaskEquation")} done />
        <Task label={t("Onboarding", "SampleTaskDraw")} done />
        <Task label={t("Onboarding", "SampleTaskCards")} />
      </div>
    </div>
  )
}
