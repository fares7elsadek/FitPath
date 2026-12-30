import {
  Briefcase,
  Building2,
  ClipboardList,
  Compass,
  ListPlus,
  Moon,
  Plus,
  Radar,
  Search,
  Settings,
  Settings2,
  SlidersHorizontal,
  Sun,
  TextSearch,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useTheme } from "@/components/common/ThemeProvider";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface CommandItem {
  id: string;
  group: "Navigate" | "Actions";
  label: string;
  hint?: string;
  keywords: string;
  icon: typeof Compass;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { resolvedTheme, setTheme } = useTheme();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const items = useMemo<CommandItem[]>(
    () => [
      {
        id: "nav-dashboard",
        group: "Navigate",
        label: "Dashboard",
        hint: "Feed pulse & scan health",
        keywords: "home overview metrics kpi dashboard",
        icon: Compass,
        run: () => navigate("/"),
      },
      {
        id: "nav-jobs",
        group: "Navigate",
        label: "Job Discovery Feed",
        hint: "Browse ranked opportunities",
        keywords: "jobs roles postings matches fitpathy feed",
        icon: Briefcase,
        run: () => navigate("/jobs"),
      },
      {
        id: "nav-jobs-fitpathy",
        group: "Navigate",
        label: "Approved by Fitpathy",
        hint: "Top AI-verified matches",
        keywords: "fitpathy approved ai matches best jobs",
        icon: Briefcase,
        run: () => navigate("/jobs?decision=approved_by_fitpathy"),
      },
      {
        id: "nav-applications",
        group: "Navigate",
        label: "Applications",
        hint: "Kanban board & tracker",
        keywords: "applications tracker board kanban interviews cv",
        icon: ClipboardList,
        run: () => navigate("/applications"),
      },
      {
        id: "nav-sources",
        group: "Navigate",
        label: "Job Sources",
        hint: "ATS feeds & schedules",
        keywords: "sources ats greenhouse lever ashby scans",
        icon: Radar,
        run: () => navigate("/sources"),
      },
      {
        id: "nav-filters",
        group: "Navigate",
        label: "Job Filters & AI Models",
        hint: "Rules, quota pool, Fitpathy",
        keywords: "filters rules ai models gemini quota profile",
        icon: SlidersHorizontal,
        run: () => navigate("/filters"),
      },
      {
        id: "nav-companies",
        group: "Navigate",
        label: "Companies",
        hint: "Organizations & aliases",
        keywords: "companies employers aliases domains",
        icon: Building2,
        run: () => navigate("/companies"),
      },
      {
        id: "nav-linkedin-search",
        group: "Navigate",
        label: "LinkedIn AI Search",
        hint: "Natural-language job prompts",
        keywords:
          "linkedin ai search semantic prompts queries remote visa relocation egypt early career dorks",
        icon: TextSearch,
        run: () => navigate("/linkedin-search"),
      },
      {
        id: "nav-settings",
        group: "Navigate",
        label: "Settings",
        hint: "Account, theme & health",
        keywords: "settings account theme logout health",
        icon: Settings,
        run: () => navigate("/settings"),
      },
      {
        id: "act-add-source",
        group: "Actions",
        label: "Add job source",
        hint: "Auto-detect or manual ATS",
        keywords: "add new source ats detect",
        icon: Plus,
        run: () => navigate("/sources/new"),
      },
      {
        id: "act-bulk-import",
        group: "Actions",
        label: "Bulk import career URLs",
        hint: "Import up to 100 boards",
        keywords: "bulk import urls sources",
        icon: ListPlus,
        run: () => navigate("/sources/new?mode=bulk"),
      },
      {
        id: "act-prompt-settings",
        group: "Actions",
        label: "Prompt & CV settings",
        hint: "RenderCV base YAML & filenames",
        keywords: "prompt template cv yaml pdf filename rendercv",
        icon: Settings2,
        run: () => navigate("/applications/settings"),
      },
      {
        id: "act-theme",
        group: "Actions",
        label: resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        hint: "Toggle workspace theme",
        keywords: "theme dark light appearance mode",
        icon: resolvedTheme === "dark" ? Sun : Moon,
        run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      },
    ],
    [navigate, resolvedTheme, setTheme],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.hint?.toLowerCase().includes(q) ?? false) ||
        item.keywords.includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function executeItem(item: CommandItem) {
    onOpenChange(false);
    item.run();
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (filtered.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = filtered[activeIndex];
      if (target) executeItem(target);
    }
  }

  const navigateItems = filtered.filter((i) => i.group === "Navigate");
  const actionItems = filtered.filter((i) => i.group === "Actions");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg gap-0 overflow-hidden p-0"
        onKeyDown={handleKeyDown}
      >
        <DialogTitle className="sr-only">Quick navigation</DialogTitle>
        <DialogDescription className="sr-only">
          Jump to any page or run a workspace action
        </DialogDescription>

        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5 pr-11">
          <Search className="h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, actions, or shortcuts"
            aria-label="Search pages and actions"
            className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        <div className="board-scroll max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-muted-foreground">
              No matching pages or actions
            </p>
          ) : (
            <div className="space-y-3">
              {[
                { title: "Navigate", list: navigateItems },
                { title: "Actions", list: actionItems },
              ]
                .filter((g) => g.list.length > 0)
                .map((group) => (
                  <div key={group.title}>
                    <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">
                      {group.title}
                    </p>
                    <div className="space-y-0.5">
                      {group.list.map((item) => {
                        const globalIdx = filtered.indexOf(item);
                        const isActive = globalIdx === activeIndex;
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setActiveIndex(globalIdx)}
                            onClick={() => executeItem(item)}
                            className={cn(
                              "relative flex w-full items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left text-sm transition-colors duration-100 cursor-pointer",
                              isActive
                                ? "bg-surface-elevated text-foreground"
                                : "text-foreground-secondary hover:bg-surface-subtle hover:text-foreground",
                            )}
                          >
                            {isActive ? (
                              <span
                                aria-hidden="true"
                                className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-brand"
                              />
                            ) : null}
                            <span className="flex min-w-0 items-center gap-2.5">
                              <Icon
                                className={cn(
                                  "h-4 w-4 shrink-0",
                                  isActive ? "text-brand" : "text-muted-foreground",
                                )}
                                strokeWidth={1.5}
                              />
                              <span className="truncate font-medium">{item.label}</span>
                            </span>
                            {item.hint ? (
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {item.hint}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-surface-subtle px-4 py-2 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded-[4px] border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
              ↑↓
            </kbd>
            Select
            <kbd className="ml-1 rounded-[4px] border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
              ↵
            </kbd>
            Open
          </span>
          <span className="inline-flex items-center gap-1.5">
            <kbd className="rounded-[4px] border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">
              Esc
            </kbd>
            Close
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
