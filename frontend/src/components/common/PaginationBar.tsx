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
    <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
      <span>
        Page <strong className="font-medium text-foreground">{page}</strong> of{" "}
        <strong className="font-medium text-foreground">{safePages}</strong> ({total} total)
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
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
