import { ApiError, apiSend } from "@/api/client"

export type HostFolder = "logs" | "data"

export type FolderOpenFailure = "missing" | "failed"

/** Sends a name rather than using openExternally with a file URL since the shell must not receive a path. */
export async function openHostFolder(target: HostFolder): Promise<FolderOpenFailure | null> {
  try {
    await apiSend("/app/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target }),
    })
    return null
  } catch (error) {
    // Matched on the host code not on 404 alone since an older host also answers 404.
    return error instanceof ApiError && error.code === "missing_directory" ? "missing" : "failed"
  }
}
