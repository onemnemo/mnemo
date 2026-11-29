import { Component, type ErrorInfo, type ReactNode } from "react"

import { RouteCrashPanel } from "./RouteCrashPanel"

interface RouteErrorBoundaryProps {
  hash: string
  routeKey: string
  onCatch?: (routeKey: string, error: Error, hash: string) => void
  children: ReactNode
}

interface RouteErrorBoundaryState {
  error: Error | null
  hash: string
}

// There is no retry because a page that threw on mount throws again on the same hash. The reset is driven by the hash and not a key since a key would remount the route on every navigation inside it.
export class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: null, hash: this.props.hash }

  static getDerivedStateFromError(error: Error): Partial<RouteErrorBoundaryState> {
    return { error }
  }

  static getDerivedStateFromProps(
    props: RouteErrorBoundaryProps,
    state: RouteErrorBoundaryState,
  ): Partial<RouteErrorBoundaryState> | null {
    return props.hash === state.hash ? null : { error: null, hash: props.hash }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[app] the ${this.props.routeKey} route failed to render at ${this.props.hash}`, error, info.componentStack)
    this.props.onCatch?.(this.props.routeKey, error, this.props.hash)
  }

  render(): ReactNode {
    return this.state.error ? <RouteCrashPanel error={this.state.error} /> : this.props.children
  }
}
