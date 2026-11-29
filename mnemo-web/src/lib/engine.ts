// The notes editor skips off-screen layout only on Chromium. WebKit can leave revealed blocks stale.
// The host sets window.__MNEMO_ENGINE__ from the OS it launched on.

export type RenderEngine = 'chromium' | 'webkit'

function declaredEngine(): string | undefined {
  return (window as { __MNEMO_ENGINE__?: string }).__MNEMO_ENGINE__
}

export function resolveRenderEngine(): RenderEngine {
  const declared = declaredEngine()
  if (declared === 'chromium' || declared === 'webkit') return declared

  // Dev and test fallback only. A wrong guess costs only the optimisation.
  return /\bChrome\//.test(navigator.userAgent) ? 'chromium' : 'webkit'
}

// Called before React mounts so the attribute exists on first paint.
export function applyRenderEngine(): RenderEngine {
  const engine = resolveRenderEngine()
  document.documentElement.dataset.engine = engine
  return engine
}
