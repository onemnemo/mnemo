import { useQuery } from "@tanstack/react-query"

import { fetchLanguages } from "@/i18n/api"

/** The languages the host offers, shared by every place that lists them. */
export function useLanguagesQuery() {
  return useQuery({ queryKey: ["i18n", "languages"], queryFn: fetchLanguages })
}
