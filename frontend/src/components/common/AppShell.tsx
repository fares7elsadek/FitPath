import {
  Briefcase,
  Building2,
  ClipboardList,
  Compass,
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
  icon: typeof Compass;
  end: boolean;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: Compass, end: true },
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
  { to: "/", label: "Dashboard", shortLabel: "Home", icon: Compass, end: true },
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

function getRouteContext(pathname: string): {
  section: string;
  label: string;
  icon: typeof Compass;
} {
  if (pathname === "/") return { section: "Workspace", label: "Dashboard", icon: Compass };
  if (pathname.startsWith("/jobs/"))
    return { section: "Workspace", label: "Jobs / Role dossier", icon: Briefcase };
  if (pathname.startsWith("/jobs"))
    return { section: "Workspace", label: "Discovered Jobs", icon: Briefcase };
  if (pathname.startsWith("/applications/settings"))
    return { section: "Workspace", label: "Applications / Prompt & CV", icon: ClipboardList };
  if (pathname.startsWith("/applications/"))
    return { section: "Workspace", label: "Applications / Studio", icon: ClipboardList };
  if (pathname.startsWith("/applications"))
    return { section: "Workspace", label: "Applications", icon: ClipboardList };
  if (pathname.startsWith("/filters"))
    return { section: "Discovery", label: "Job Filters", icon: SlidersHorizontal };
  if (pathname.startsWith("/sources/new"))
    return { section: "Discovery", label: "Job Sources / Add", icon: Radar };
  if (pathname.startsWith("/sources/"))
    return { section: "Discovery", label: "Job Sources / Feed telemetry", icon: Radar };
  if (pathname.startsWith("/sources"))
    return { section: "Discovery", label: "Job Sources", icon: Radar };
  if (pathname.startsWith("/companies/"))
    return { section: "Discovery", label: "Companies / Profile", icon: Building2 };
  if (pathname.startsWith("/companies"))
    return { section: "Discovery", label: "Companies", icon: Building2 };
  if (pathname.startsWith("/linkedin-dorks"))
    return { section: "Discovery", label: "LinkedIn Dorks", icon: SearchCode };
  if (pathname.startsWith("/settings"))
    return { section: "System", label: "Settings", icon: Settings };
  return { section: "Workspace", label: "FitPath", icon: Compass };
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

  const agentName = runner.agentName;
  const agentEnabled = Boolean(aiStatus?.enabled);
  const agentPending = runner.pendingJobs;
  const agentQuotaPct = runner.quotaPct;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-sidebar">
      {/* Brand header */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4 pt-1">
        <NavLink
          to="/"
          className="rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setMobileOpen(false)}
        >
          <FitPathWordmark subtitle="Career studio" />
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

      {/* Quick Command Jump trigger (tactile recessed slot + signature keycaps) */}
      <div className="px-3 pt-2">
        <button
          type="button"
          onClick={() => {
            setMobileOpen(false);
            setPaletteOpen(true);
          }}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-[8px] border border-border bg-background/80 px-2.5 text-xs text-muted-foreground transition-[color,background-color,border-color] duration-150 hover:border-input hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.5} />
            <span>Quick jump</span>
          </span>
          <span className="hidden items-center gap-1 sm:inline-flex">
            <kbd className="rounded-[4px] border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
              Ctrl
            </kbd>
            <kbd className="rounded-[4px] border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
              K
            </kbd>
          </span>
        </button>
      </div>

      {/* Grouped navigation — 24px above group labels, 8px below, 36px rows, terracotta waypoint marker */}
      <nav className="flex-1 overflow-y-auto px-3 py-5" aria-label="Primary">
        {NAV_GROUPS.map((group, groupIdx) => (
          <div key={group.title} className={cn(groupIdx > 0 && "mt-6")}>
            <p className="mb-2 px-3 text-xs font-medium text-muted-foreground">{group.title}</p>
            <div className="space-y-0.5">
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
                        "group relative flex min-h-11 sm:min-h-0 sm:h-9 items-center gap-2.5 rounded-[8px] px-3 text-sm transition-[color,background-color] duration-150",
                        isActive
                          ? "fp-nav-active font-medium text-foreground"
                          : "font-normal text-foreground-secondary hover:bg-background/60 hover:text-foreground",
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive ? (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-brand"
                          />
                        ) : null}
                        <Icon
                          strokeWidth={1.5}
                          className={cn(
                            "h-4 w-4 shrink-0 transition-colors duration-150",
                            isActive
                              ? "text-brand"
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

      {/* Fitpathy Status Readout */}
      {aiStatus ? (
        <div className="px-3 pb-3">
          <Link
            to={
              runner.isRunning || agentPending > 0
                ? "/jobs?decision=needs_review"
                : "/jobs?decision=approved_by_fitpathy"
            }
            onClick={() => setMobileOpen(false)}
            className="block rounded-[12px] border border-border bg-background/85 p-3 transition-[border-color,background-color] duration-150 hover:border-input hover:bg-card"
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
              <div className="mt-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Progress</span>
                  <span className="font-mono tabular-nums text-agent">
                    {runner.evaluatedInRun > 0
                      ? `${runner.evaluatedInRun}/${runner.initialPending}`
                      : `${agentPending} left`}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className="h-full w-full bg-agent transition-transform duration-300 origin-left"
                    style={{
                      transform: `scaleX(${(runner.progressPct && runner.progressPct > 0 ? Math.max(8, runner.progressPct) : 20) / 100})`,
                    }}
                  />
                </div>
              </div>
            ) : agentEnabled && aiStatus.daily_batch_limit > 0 ? (
              <div className="mt-2.5 space-y-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Daily quota</span>
                  <span className="font-mono tabular-nums">
                    {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit}
                  </span>
                </div>
                <div className="h-1 w-full overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className="h-full w-full bg-agent transition-transform duration-300 origin-left"
                    style={{
                      transform: `scaleX(${aiStatus.batches_used_today > 0 ? Math.max(0.05, agentQuotaPct / 100) : 0})`,
                    }}
                  />
                </div>
              </div>
            ) : null}
          </Link>
        </div>
      ) : null}

      {/* Account footer */}
      <div className="border-t border-border/80 px-3 py-3 pb-safe">
        <div className="flex items-center justify-between gap-2 rounded-[8px] px-1.5 py-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-brand-border bg-brand-subtle font-mono text-xs font-medium text-brand">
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
    <div className="flex min-h-dvh bg-sidebar text-foreground">
      {/* Desktop architectural navigation rail */}
      <aside className="hidden w-[252px] shrink-0 bg-sidebar md:block">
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
            className="fp-overlay-enter fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="fp-drawer-enter relative z-10 w-[min(18rem,85vw)] border-r border-border bg-sidebar shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Inset Workspace Sheet on Desktop; Full-Bleed Canvas on Mobile */}
      <div className="flex min-w-0 flex-1 flex-col bg-background md:my-2.5 md:mr-2.5 md:rounded-[18px] md:border md:border-border md:shadow-[0_2px_12px_rgba(22,24,23,0.04)] dark:md:shadow-none">
        {/* Top context bar */}
        <header className="sticky top-0 z-30 border-b border-border bg-background/92 backdrop-blur-md pt-safe md:rounded-t-[18px]">
          <div className="flex h-13 items-center justify-between gap-3 px-4 sm:px-6 lg:px-9">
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
                className="flex items-center gap-2 text-sm font-semibold tracking-[-0.02em] text-foreground md:hidden"
              >
                <FitPathMark size="sm" />
                <span>
                  Fit<span className="font-normal text-foreground-secondary">Path</span>
                </span>
              </NavLink>

              {/* Desktop editorial breadcrumb */}
              <div className="hidden min-w-0 items-center gap-2 text-xs md:inline-flex">
                <span className="text-muted-foreground">{routeContext.section}</span>
                <span aria-hidden="true" className="text-input">
                  /
                </span>
                <span className="truncate font-medium text-foreground">{routeContext.label}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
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
                    "inline-flex h-8 items-center gap-2 rounded-[8px] border px-2.5 text-xs font-medium transition-colors duration-150",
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

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-9 md:py-7 md:pb-12">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid grid-cols-5 items-center px-1.5 py-1">
          {MOBILE_TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[8px] px-1 text-[11px] font-medium transition-colors duration-150",
                    isActive
                      ? "text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-0 h-0.5 w-6 rounded-full bg-brand"
                      />
                    ) : null}
                    <span className="flex h-6 w-10 items-center justify-center">
                      <Icon
                        className={cn("h-4 w-4", isActive && "text-brand")}
                        strokeWidth={1.5}
                      />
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
              "relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-[8px] px-1 text-[11px] font-medium transition-colors duration-150 cursor-pointer",
              isMoreRouteActive
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {isMoreRouteActive ? (
              <span
                aria-hidden="true"
                className="absolute top-0 h-0.5 w-6 rounded-full bg-brand"
              />
            ) : null}
            <span className="flex h-6 w-10 items-center justify-center">
              <MoreHorizontal
                className={cn("h-4 w-4", isMoreRouteActive && "text-brand")}
                strokeWidth={1.5}
              />
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
