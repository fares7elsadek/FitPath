import {
  Briefcase,
  Building2,
  ClipboardList,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  Radar,
  Search,
  SearchCode,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { FitPathMark, FitPathWordmark } from "@/components/brand/FitPathLogo";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { FitpathyStatusBadge } from "@/components/brand/FitpathyRunPanel";
import { CommandPalette } from "@/components/common/CommandPalette";
import { useTheme } from "@/components/common/ThemeProvider";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { FitpathyRunnerProvider, useFitpathyRunner } from "@/features/filters/useFitpathyRunner";
import { cn } from "@/lib/utils";

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: typeof LayoutDashboard;
  end: boolean;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/jobs", label: "Jobs", icon: Briefcase, end: false },
      {
        to: "/applications",
        label: "Applications",
        shortLabel: "Tracker",
        icon: ClipboardList,
        end: false,
      },
    ],
  },
  {
    title: "Discovery",
    items: [
      { to: "/sources", label: "Job Sources", shortLabel: "Sources", icon: Radar, end: false },
      { to: "/filters", label: "Job Filters", icon: SlidersHorizontal, end: false },
      { to: "/companies", label: "Companies", icon: Building2, end: false },
      {
        to: "/linkedin-dorks",
        label: "LinkedIn Dorks",
        shortLabel: "Dorks",
        icon: SearchCode,
        end: true,
      },
    ],
  },
  {
    title: "System",
    items: [{ to: "/settings", label: "Settings", icon: Settings, end: true }],
  },
];

const MOBILE_TAB_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", shortLabel: "Home", icon: LayoutDashboard, end: true },
  { to: "/jobs", label: "Jobs", shortLabel: "Jobs", icon: Briefcase, end: false },
  {
    to: "/applications",
    label: "Applications",
    shortLabel: "Tracker",
    icon: ClipboardList,
    end: false,
  },
  { to: "/sources", label: "Job Sources", shortLabel: "Sources", icon: Radar, end: false },
];

function getRouteContext(pathname: string): { label: string; icon: typeof LayoutDashboard } {
  if (pathname === "/") return { label: "Dashboard", icon: LayoutDashboard };
  if (pathname.startsWith("/jobs")) return { label: "Jobs", icon: Briefcase };
  if (pathname.startsWith("/applications/settings"))
    return { label: "Applications / Prompt & CV", icon: ClipboardList };
  if (pathname.startsWith("/applications")) return { label: "Applications", icon: ClipboardList };
  if (pathname.startsWith("/filters")) return { label: "Job Filters", icon: SlidersHorizontal };
  if (pathname.startsWith("/sources/new")) return { label: "Job Sources / Add", icon: Radar };
  if (pathname.startsWith("/sources")) return { label: "Job Sources", icon: Radar };
  if (pathname.startsWith("/companies")) return { label: "Companies", icon: Building2 };
  if (pathname.startsWith("/linkedin-dorks")) return { label: "LinkedIn Dorks", icon: SearchCode };
  if (pathname.startsWith("/settings")) return { label: "Settings", icon: Settings };
  return { label: "FitPath", icon: LayoutDashboard };
}

function getUserInitials(firstname?: string | null, lastname?: string | null): string {
  const f = firstname?.trim()[0] ?? "";
  const l = lastname?.trim()[0] ?? "";
  return (f + l).toUpperCase() || "FP";
}

export function AppShell() {
  return (
    <FitpathyRunnerProvider>
      <AppShellLayout />
    </FitpathyRunnerProvider>
  );
}

function AppShellLayout() {
  const { user, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const runner = useFitpathyRunner();
  const aiStatus = runner.aiStatus;

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    function onGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  async function handleLogout() {
    await logout();
    toast.success("Signed out");
    navigate("/login", { replace: true });
  }

  function toggleTheme() {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }

  const isMoreRouteActive =
    location.pathname.startsWith("/filters") ||
    location.pathname.startsWith("/companies") ||
    location.pathname.startsWith("/linkedin-dorks") ||
    location.pathname.startsWith("/settings");

  const routeContext = getRouteContext(location.pathname);
  const RouteIcon = routeContext.icon;

  const agentName = runner.agentName;
  const agentEnabled = Boolean(aiStatus?.enabled);
  const agentPending = runner.pendingJobs;
  const agentQuotaPct = runner.quotaPct;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-sidebar">
      {/* Brand header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
        <NavLink
          to="/"
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setMobileOpen(false)}
        >
          <FitPathWordmark />
        </NavLink>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </Button>
      </div>

      {/* Quick Command Jump trigger (signature keycaps) */}
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            setPaletteOpen(true);
          }}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-border bg-card px-2.5 text-xs text-muted-foreground transition-colors duration-150 hover:border-input hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>Quick jump</span>
          </span>
          <span className="hidden items-center gap-0.5 sm:inline-flex">
            <kbd className="rounded border border-border bg-surface-subtle px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
              Ctrl
            </kbd>
            <kbd className="rounded border border-border bg-surface-subtle px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
              K
            </kbd>
          </span>
        </button>
      </div>

      {/* Grouped navigation — 24px above group labels, 8px below, 36px row height, aligned 16px icons */}
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary">
        {NAV_GROUPS.map((group, groupIdx) => (
          <div key={group.title} className={cn(groupIdx > 0 && "mt-6")}>
            <p className="mb-2 px-3 text-xs font-medium text-muted-foreground">{group.title}</p>
            <div className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        "group flex min-h-11 sm:min-h-0 sm:h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-[color,background-color,border-color] duration-150",
                        isActive
                          ? "fp-nav-active border border-border font-medium text-foreground"
                          : "border border-transparent font-normal text-foreground-secondary hover:bg-surface-subtle hover:text-foreground",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          strokeWidth={1.5}
                          className={cn(
                            "h-4 w-4 shrink-0 transition-colors duration-150",
                            isActive
                              ? "text-foreground"
                              : "text-muted-foreground group-hover:text-foreground-secondary",
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Fitpathy Status Summary */}
      {aiStatus ? (
        <div className="px-3 pb-3">
          <Link
            to={
              runner.isRunning || agentPending > 0
                ? "/jobs?decision=needs_review"
                : "/jobs?decision=approved_by_fitpathy"
            }
            onClick={() => setMobileOpen(false)}
            className="block rounded-xl border border-border bg-card p-3 transition-[border-color,background-color] duration-150 hover:border-input hover:bg-surface-subtle"
          >
            <div className="flex items-center gap-2.5">
              <FitpathyAvatar
                size="sm"
                state={
                  !agentEnabled
                    ? "offline"
                    : runner.isRunning
                      ? "thinking"
                      : agentPending > 0
                        ? "active"
                        : "idle"
                }
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-foreground">{agentName}</span>
                  <FitpathyStatusBadge runner={runner} />
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {!agentEnabled ? "Configure in Job Filters" : runner.statusMessage}
                </p>
              </div>
            </div>

            {runner.isRunning ? (
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Progress</span>
                  <span className="font-mono tabular-nums text-agent">
                    {runner.evaluatedInRun > 0
                      ? `${runner.evaluatedInRun}/${runner.initialPending}`
                      : `${agentPending} left`}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-agent transition-[width] duration-300"
                    style={{
                      width: `${runner.progressPct && runner.progressPct > 0 ? Math.max(8, runner.progressPct) : 20}%`,
                    }}
                  />
                </div>
              </div>
            ) : agentEnabled && aiStatus.daily_batch_limit > 0 ? (
              <div className="mt-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Daily quota</span>
                  <span className="font-mono tabular-nums">
                    {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-agent transition-[width] duration-300"
                    style={{ width: `${agentQuotaPct}%` }}
                  />
                </div>
              </div>
            ) : null}
          </Link>
        </div>
      ) : null}

      {/* Account footer */}
      <div className="border-t border-border p-3 pb-safe">
        <div className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-xs font-medium text-foreground-secondary">
              {getUserInitials(user?.firstname, user?.lastname)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {user ? `${user.firstname} ${user.lastname}` : "Signed in"}
              </p>
              <p className="truncate text-xs text-muted-foreground">{user?.email ?? ""}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => void handleLogout()}
          >
            <LogOut className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-sidebar md:block">
        <div className="sticky top-0 h-dvh">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fp-overlay-enter fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="fp-drawer-enter relative z-10 w-[min(18rem,85vw)] border-r border-border bg-sidebar shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-border bg-background/90 backdrop-blur-md pt-safe">
          <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                aria-label="Open navigation"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="h-5 w-5" strokeWidth={1.5} />
              </Button>
              <NavLink
                to="/"
                className="flex items-center gap-2 text-sm font-semibold text-foreground md:hidden"
              >
                <FitPathMark size="sm" />
                <span>FitPath</span>
              </NavLink>
              <span className="hidden items-center gap-2 truncate text-sm font-medium text-foreground-secondary md:inline-flex">
                <RouteIcon className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                <span className="truncate">{routeContext.label}</span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {/* Show top-bar Fitpathy pill on mobile (where sidebar is collapsed) or globally when actively running */}
              {aiStatus?.enabled ? (
                <Link
                  to={
                    runner.isRunning
                      ? "/jobs?decision=approved_by_fitpathy"
                      : agentPending > 0
                        ? "/jobs?decision=needs_review"
                        : "/jobs?decision=approved_by_fitpathy"
                  }
                  className={cn(
                    "inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150",
                    !runner.isRunning && "md:hidden",
                    runner.isRunning
                      ? "border-agent-border bg-agent-bg text-agent"
                      : "border-border bg-card text-foreground-secondary hover:border-input hover:text-foreground",
                  )}
                  title={`${agentName} — ${runner.statusMessage ?? ""}`}
                >
                  {runner.isRunning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0 text-agent" />
                  ) : (
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full shrink-0",
                        agentPending > 0 ? "bg-agent" : "bg-status-success",
                      )}
                      aria-hidden="true"
                    />
                  )}
                  <span className="hidden sm:inline">{agentName}</span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {runner.isRunning
                      ? `Running · ${agentPending}`
                      : agentPending > 0
                        ? `${agentPending} queued`
                        : "Ready"}
                  </span>
                </Link>
              ) : null}

              <Button
                variant="ghost"
                size="icon"
                aria-label="Toggle theme"
                title={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} mode`}
                onClick={toggleTheme}
              >
                {resolvedTheme === "dark" ? (
                  <Sun className="h-4 w-4" strokeWidth={1.5} />
                ) : (
                  <Moon className="h-4 w-4" strokeWidth={1.5} />
                )}
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 md:pb-12">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-sidebar/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid grid-cols-5 items-center px-1 py-1.5">
          {MOBILE_TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-medium transition-colors duration-150",
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        "flex h-7 w-10 items-center justify-center rounded-md transition-colors duration-150",
                        isActive && "bg-surface-elevated",
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </span>
                    <span className="truncate">{item.shortLabel ?? item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="More navigation options"
            className={cn(
              "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer",
              isMoreRouteActive
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span
              className={cn(
                "flex h-7 w-10 items-center justify-center rounded-md transition-colors duration-150",
                isMoreRouteActive && "bg-surface-elevated",
              )}
            >
              <MoreHorizontal className="h-4 w-4" strokeWidth={1.5} />
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
