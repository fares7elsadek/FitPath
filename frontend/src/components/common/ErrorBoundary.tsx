import { AlertCircle, RefreshCw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { FitPathWordmark } from "@/components/brand/FitPathLogo";
import { Button } from "@/components/ui/button";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || "An unexpected rendering error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("FitPath render error:", error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="fp-dot-grid flex min-h-dvh items-center justify-center bg-sidebar px-4 py-12 text-foreground">
        <div className="w-full max-w-md rounded-[18px] border border-border bg-card p-7 text-center space-y-5 shadow-[0_12px_36px_rgba(22,24,23,0.08)] dark:shadow-none">
          <div className="flex justify-center">
            <FitPathWordmark size="md" />
          </div>
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[10px] border border-status-danger-border bg-status-danger-bg text-status-danger">
            <AlertCircle className="h-4 w-4" strokeWidth={1.5} />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-normal text-foreground">
              Something interrupted this view
            </h1>
            <p className="text-xs leading-5 text-muted-foreground break-words">
              {this.state.errorMessage ?? "FitPath encountered an unexpected error."}
            </p>
          </div>
          <div className="flex justify-center pt-1">
            <Button size="sm" onClick={this.handleReload}>
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              Reload FitPath
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
