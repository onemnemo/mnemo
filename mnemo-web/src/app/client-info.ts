// A failed report must not interrupt startup.

import { apiSend } from "@/api/client"

export function reportClientInfo(): void {
  void apiSend("/app/client-info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userAgent: navigator.userAgent }),
  }).catch((error: unknown) => {
    console.error("[client-info] could not report to the host", error)
  })
}
