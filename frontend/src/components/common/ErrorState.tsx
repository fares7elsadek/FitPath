import { AlertCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  title?: string;
  description?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title = "Unable to load data",
  description = "Could not reach the server. Check your connection and try again.",
  onRetry,
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-[14px] border border-status-danger-border bg-status-danger-bg px-6 py-10 text-center",
        className,
      )}
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[10px] border border-status-danger-border bg-card text-status-danger">
        <AlertCircle className="h-4 w-4" strokeWidth={1.5} />
      </div>
      <h3 className="font-display text-lg font-normal text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-[13px] leading-5 text-muted-foreground">{description}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4">
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
          Try again
        </Button>
      ) : null}
    </div>
  );
}
