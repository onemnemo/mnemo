import { useEffect, useRef } from "react"

import { onShutdown } from "@/app/shutdown"

import type { MindmapEditor } from "./useMindmapEditor"

export function useDrainOnExit(editor: MindmapEditor): void {
  const current = useRef(editor)
  current.current = editor

  useEffect(() => onShutdown(() => current.current.drain()), [])
}
