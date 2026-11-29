import { useQuery } from "@tanstack/react-query"

import { fetchLanguages } from "@/i18n/api"

export function useLanguagesQuery() {
  return useQuery({ queryKey: ["i18n", "languages"], queryFn: fetchLanguages })
}
