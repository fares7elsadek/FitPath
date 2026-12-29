import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

interface CompanyLogoProps {
  name: string;
  logoUrl?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZE_CLASSES: Record<"sm" | "md" | "lg", string> = {
  sm: "h-7 w-7 text-[11px] rounded-[8px]",
  md: "h-9 w-9 text-xs rounded-[10px]",
  lg: "h-11 w-11 text-sm rounded-[12px]",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function CompanyLogo({ name, logoUrl, size = "md", className }: CompanyLogoProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  const showImage = Boolean(logoUrl) && !failed;

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden border border-border bg-surface-elevated font-mono font-medium text-foreground-secondary select-none",
        SIZE_CLASSES[size],
        className,
      )}
    >
      {showImage ? (
        <img
          src={logoUrl!}
          alt={`${name} logo`}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full bg-white p-1 object-contain"
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-hidden="true">{getInitials(name)}</span>
      )}
    </div>
  );
}
