// A failed report must not interrupt startup.

import { apiSend, jsonBody } from "@/api/client"

export function reportClientInfo(): void {
  void apiSend("/app/client-info", jsonBody({ userAgent: navigator.userAgent })).catch((error: unknown) => {
    console.error("[client-info] could not report to the host", error)
  })
}
