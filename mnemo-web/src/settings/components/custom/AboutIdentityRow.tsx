import { useQuery } from "@tanstack/react-query"

import { BrandLogo } from "@/components/brand/BrandLogo"
import { useT } from "@/i18n/useT"

import { fetchAppInfo } from "../../api"
import { useDeveloperGateTap } from "../../developerGate"
import { formatVersion } from "../../version"

/** Shares the app info query with the updates row. About adds no request. */
export function AboutIdentityRow() {
  const t = useT()
  const { data } = useQuery({ queryKey: ["app", "info"], queryFn: fetchAppInfo })
  const tapVersion = useDeveloperGateTap()

  const build = [
    t("Settings", "AboutVersionFormat", { 0: formatVersion(data?.version) }),
    data?.dev ? t("Settings", "AboutDevBuild") : "",
    platformName(),
  ]
    .filter(Boolean)
    .join(" · ")

  return (
    <div className="flex items-center gap-4 py-1">
      {/* The mark is 60x50 so a square box letterboxes it. */}
      <BrandLogo variant="icon" width={48} height={40} className="shrink-0" />
      <div className="min-w-0">
        <p className="text-[15px] font-[650] text-ink">Mnemo</p>
        {/* Plain text so the developer unlock stays hidden. */}
        <button type="button" tabIndex={-1} onClick={tapVersion} className="mt-0.5 block cursor-default text-left text-[13px] text-ink-3">
          {build}
        </button>
      </div>
    </div>
  )
}

/** Only the user agent is available. An unrecognised one gives an empty name. */
function platformName(): string {
  const agent = navigator.userAgent
  if (agent.includes("Windows")) return "Windows"
  if (agent.includes("Mac OS")) return "macOS"
  if (agent.includes("Linux")) return "Linux"
  return ""
}
