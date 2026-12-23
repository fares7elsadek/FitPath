import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";

interface PaginationBarProps {
  page: number;
  pages: number;
  total: number;
  onPageChange: (page: number) => void;
}

export function PaginationBar({ page, pages, total, onPageChange }: PaginationBarProps) {
  if (total === 0) return null;
  const safePages = Math.max(1, pages);

  return (
    <div className="flex flex-col gap-3 border-t border-border/80 bg-surface-subtle/35 px-4 py-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <span className="text-center text-xs sm:text-left sm:text-sm tabular-nums">
        Page <strong className="font-semibold text-foreground">{page}</strong> of{" "}
        <strong className="font-semibold text-foreground">{safePages}</strong>{" "}
        <span className="text-muted-foreground">({total} total)</span>
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          className="flex-1 sm:flex-initial"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1 sm:flex-initial"
          disabled={page >= safePages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
