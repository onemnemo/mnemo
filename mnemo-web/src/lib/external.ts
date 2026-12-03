import { apiSend, jsonBody } from "@/api/client"

// Not window.open because the chromeless window has no tabs to go back to. The host only opens http and https.
export function openExternally(url: string): void {
  void apiSend("/app/open-external", jsonBody({ url })).catch((error: unknown) => {
    console.error("[external] could not open", url, error)
  })
}
