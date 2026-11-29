import { Component, type ErrorInfo, type ReactNode } from "react"

import { UnavailableTile } from "./UnavailableTile"

interface WidgetBoundaryProps {
  widgetId: string
  children: ReactNode
}

interface WidgetBoundaryState {
  failed: boolean
}

// No retry because a widget that threw on mount throws again. Keying tiles by instance id gives a remount.
export class WidgetBoundary extends Component<WidgetBoundaryProps, WidgetBoundaryState> {
  state: WidgetBoundaryState = { failed: false }

  static getDerivedStateFromError(): WidgetBoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[overview] widget "${this.props.widgetId}" failed to render`, error, info.componentStack)
  }

  render(): ReactNode {
    return this.state.failed ? <UnavailableTile /> : this.props.children
  }
}
