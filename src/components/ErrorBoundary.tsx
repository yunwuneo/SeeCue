"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { ErrorFallbackView } from "./ErrorFallbackView";

export interface ErrorBoundaryProps {
  scope?: "app" | "view";
  resetKey?: string | number | null;
  onGoHome?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: unknown;
  componentStack: string | null;
  loopDetected: boolean;
}

const LOOP_WINDOW_MS = 3000;
const LOOP_THRESHOLD = 3;

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  private crashTimestamps: number[] = [];

  state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    componentStack: null,
    loopDetected: false,
  };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    const now = Date.now();
    this.crashTimestamps = this.crashTimestamps.filter(
      (ts) => now - ts <= LOOP_WINDOW_MS
    );
    this.crashTimestamps.push(now);
    const loopDetected = this.crashTimestamps.length >= LOOP_THRESHOLD;

    this.setState({
      componentStack: info.componentStack || null,
      loopDetected,
    });
    console.error(`[ErrorBoundary:${this.props.scope ?? "app"}]`, error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (
      this.state.hasError &&
      !this.state.loopDetected &&
      this.props.resetKey !== prevProps.resetKey
    ) {
      this.resetBoundary();
    }
  }

  private resetBoundary = () => {
    this.setState({
      hasError: false,
      error: null,
      componentStack: null,
      loopDetected: false,
    });
  };

  private handleReload = () => {
    const scope = this.props.scope ?? "app";
    if (scope === "app" || this.state.loopDetected) {
      if (typeof window !== "undefined") {
        window.location.reload();
        return;
      }
    }
    this.resetBoundary();
  };

  private handleGoHome = () => {
    this.crashTimestamps = [];
    this.resetBoundary();
    this.props.onGoHome?.();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <ErrorFallbackView
          error={this.state.error}
          scope={this.props.scope ?? "app"}
          componentStack={this.state.componentStack}
          loopDetected={this.state.loopDetected}
          onReload={this.handleReload}
          onGoHome={this.props.onGoHome ? this.handleGoHome : undefined}
        />
      );
    }
    return this.props.children;
  }
}
