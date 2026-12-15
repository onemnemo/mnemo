import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"

const ROW = "flex h-[30px] flex-none items-center gap-[9px] rounded-[7px] px-[9px] text-[13.5px] text-ink-2"

function Row({ icon, label, nested = false }: { icon: string; label: string; nested?: boolean }) {
  return (
    <div className={cn(ROW, nested && "pl-[23px]")}>
      <AppIcon name={icon} size={15} strokeWidth={1.75} className="text-ink-3" />
      <span className="truncate">{label}</span>
    </div>
  )
}

// A still picture of the sidebar that shows the name as it is typed.
export function SidebarPreview({ name }: { name: string }) {
  const t = useT()
  const { colour, pictureUrl } = useProfileIdentity()
  const shown = name.trim()

  return (
    <div
      aria-hidden
      className="absolute -top-3 bottom-16 left-1/2 w-[300px] -translate-x-1/2 overflow-hidden rounded-[10px] bg-frame shadow-pop"
    >
      <div className="absolute bottom-2.5 left-2 right-2 flex flex-col gap-px">
        <div className="px-[9px] pb-1 pt-1.5 text-[12px] font-medium text-ink-3">{t("Sidebar", "SectionPages")}</div>
        <Row icon="folder-open" label={t("Onboarding", "SampleStudy")} />
        <Row icon="file-text" label={t("Onboarding", "SampleEigen")} nested />
        <Row icon="file-text" label={t("Onboarding", "SamplePhotosynthesis")} nested />
        <Row icon="file-text" label={t("Onboarding", "SampleSpanish")} nested />
        <Row icon="folder" label={t("Onboarding", "SampleReading")} />
        <Row icon="folder" label={t("Onboarding", "SampleProjects")} />
        <div className="h-3.5 flex-none" />
        <Row icon="trash-2" label={t("Sidebar", "Trash")} />
        <Row icon="sidebar/import" label={t("Sidebar", "Import")} />
        <div className="h-1.5 flex-none" />
        <div className={cn(ROW, "h-9 bg-frame-active font-semibold text-ink")}>
          <ProfileMark name={shown} colour={colour} pictureUrl={pictureUrl} size={20} />
          <span className={cn("min-w-0 flex-1 truncate", !shown && "font-normal text-ink-3")}>
            {shown || t("Onboarding", "YouPlaceholder")}
          </span>
          <AppIcon name="settings" size={15} strokeWidth={1.75} className="text-ink-3" />
        </div>
      </div>
    </div>
  )
}
