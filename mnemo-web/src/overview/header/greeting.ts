import type { TranslateFn } from "@/i18n/types"

export type GreetingKey = "GreetingMorning" | "GreetingAfternoon" | "GreetingEvening"

// Local hour. The statistics windows use UTC.
export function greetingKeyForHour(hour: number): GreetingKey {
  if (hour >= 5 && hour < 12) return "GreetingMorning"
  if (hour >= 12 && hour < 18) return "GreetingAfternoon"
  return "GreetingEvening"
}

export function greetingText(now: Date, userName: string, t: TranslateFn): string {
  const key = greetingKeyForHour(now.getHours())
  const name = userName.trim()
  // A blank name uses a Short key. A greeting with nothing after the name is ungrammatical in some languages.
  return name === "" ? t("Overview", `${key}Short`) : t("Overview", key, { 0: name })
}
