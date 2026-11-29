export interface CameraSignal {
  subscribe(listener: () => void): () => void
  emit(): void
}

export function createCameraSignal(): CameraSignal {
  const listeners = new Set<() => void>()
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit() {
      for (const listener of listeners) {
        listener()
      }
    },
  }
}

export const cameraSignal: CameraSignal = createCameraSignal()
