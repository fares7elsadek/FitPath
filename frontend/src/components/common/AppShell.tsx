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
import { useTheme } from "@/components/common/ThemeProvider";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { useFitpathyRunner } from "@/features/filters/useFitpathyRunner";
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
    title: "Command",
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
    title: "Agent & Discovery",
    items: [
      { to: "/sources", label: "Job Sources", shortLabel: "Sources", icon: Radar, end: false },
      { to: "/filters", label: "Job Filters", icon: SlidersHorizontal, end: false },
      { to: "/companies", label: "Companies", icon: Building2, end: false },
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

function getRouteContextLabel(pathname: string): string {
  if (pathname === "/") return "Command Center";
  if (pathname.startsWith("/jobs")) return "Discovered Jobs";
  if (pathname.startsWith("/applications/settings")) return "Prompt & CV Studio";
  if (pathname.startsWith("/applications")) return "Application Tracker";
  if (pathname.startsWith("/filters")) return "Agent & Filter Rules";
  if (pathname.startsWith("/sources/new")) return "Add Job Source";
  if (pathname.startsWith("/sources")) return "ATS Job Sources";
  if (pathname.startsWith("/companies")) return "Company Directory";
  if (pathname.startsWith("/settings")) return "Settings";
  return "FitPath";
}

function getUserInitials(firstname?: string | null, lastname?: string | null): string {
  const f = firstname?.trim()[0] ?? "";
  const l = lastname?.trim()[0] ?? "";
  return (f + l).toUpperCase() || "FP";
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const runner = useFitpathyRunner({ emitToasts: true });
  const aiStatus = runner.aiStatus;

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Escape key & body scroll lock for mobile drawer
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
    location.pathname.startsWith("/settings");

  const routeLabel = getRouteContextLabel(location.pathname);

  const agentName = runner.agentName;
  const agentEnabled = Boolean(aiStatus?.enabled);
  const agentPending = runner.pendingJobs;
  const agentQuotaPct = runner.quotaPct;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-card">
      {/* Brand header */}
      <div className="flex h-15 shrink-0 items-center justify-between border-b border-border/80 px-4">
        <NavLink
          to="/"
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          onClick={() => setMobileOpen(false)}
        >
          <FitPathWordmark subtitle="AI Career Agent" />
        </NavLink>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Grouped navigation */}
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Primary">
        {NAV_GROUPS.map((group) => (
          <div key={group.title} className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/75">
              {group.title}
            </p>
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
                      "group relative flex min-h-11 sm:min-h-0 sm:h-9.5 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-all",
                      isActive
                        ? "bg-primary/14 text-primary font-semibold shadow-2xs"
                        : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive ? (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-primary"
                        />
                      ) : null}
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          isActive
                            ? "text-primary"
                            : "text-muted-foreground group-hover:text-foreground",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Live Fitpathy Agent Presence Card */}
      {aiStatus ? (
        <div className="px-3 pb-3">
          <Link
            to={
              runner.isRunning || agentPending > 0
                ? "/jobs?decision=needs_review"
                : "/jobs?decision=approved_by_fitpathy"
            }
            onClick={() => setMobileOpen(false)}
            className="block rounded-xl border border-agent-border/70 bg-agent-bg/45 p-3 transition-colors hover:border-agent hover:bg-agent-bg/70"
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
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-display text-xs font-bold text-foreground">
                    {agentName} AI
                  </span>
                  <FitpathyStatusBadge runner={runner} />
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {!agentEnabled
                    ? "Configure in Filter Settings"
                    : runner.statusMessage}
                </p>
              </div>
            </div>
            {runner.isRunning ? (
              <div className="mt-2.5 space-y-1">
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>Live progress</span>
                  <span className="font-mono tabular-nums text-agent">
                    {runner.evaluatedInRun > 0
                      ? `${runner.evaluatedInRun}/${runner.initialPending}`
                      : `${agentPending} left`}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-background/60">
                  <div
                    className={cn(
                      "h-full rounded-full bg-agent transition-all duration-500",
                      !runner.progressPct && "w-1/4 animate-pulse",
                    )}
                    style={
                      runner.progressPct && runner.progressPct > 0
                        ? { width: `${Math.max(8, runner.progressPct)}%` }
                        : undefined
                    }
                  />
                </div>
              </div>
            ) : agentEnabled && aiStatus.daily_batch_limit > 0 ? (
              <div className="mt-2.5 space-y-1">
                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>Daily batch quota</span>
                  <span className="font-mono tabular-nums">
                    {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-background/60">
                  <div
                    className="h-full rounded-full bg-agent transition-all"
                    style={{ width: `${agentQuotaPct}%` }}
                  />
                </div>
              </div>
            ) : null}
          </Link>
        </div>
      ) : null}

      {/* Account footer */}
      <div className="border-t border-border/80 p-3 pb-safe">
        <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-subtle/65 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/15 font-display text-xs font-bold text-primary">
              {getUserInitials(user?.firstname, user?.lastname)}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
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
            <LogOut className="h-4 w-4 text-muted-foreground" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border/85 bg-card md:block">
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
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[min(18.5rem,86vw)] border-r border-border bg-card shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar — pt-safe wraps a dedicated fixed-height bar so notched screens never squish content */}
        <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md pt-safe">
          <div className="flex h-14 sm:h-15 items-center justify-between gap-3 px-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                aria-label="Open navigation"
                onClick={() => setMobileOpen(true)}
              >
                <Menu className="h-5 w-5" />
              </Button>
              <NavLink
                to="/"
                className="flex items-center gap-2 font-display text-sm font-extrabold tracking-tight md:hidden"
              >
                <FitPathMark size="sm" />
                <span>
                  Fit<span className="text-primary">Path</span>
                </span>
              </NavLink>
              <div className="hidden items-center gap-2 md:flex">
                <span className="h-2 w-2 rounded-full bg-primary/70" aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-foreground/90">
                  {routeLabel}
                </span>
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
                    "inline-flex h-8 items-center gap-2 rounded-full border px-2.5 text-xs font-medium transition-colors",
                    runner.isRunning
                      ? "border-agent bg-agent-bg text-agent"
                      : "border-agent-border/80 bg-agent-bg/60 text-agent hover:border-agent hover:bg-agent-bg",
                  )}
                  title={`${agentName} AI — ${runner.statusMessage ?? ""}`}
                >
                  {runner.isRunning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <FitpathyAvatar size="xs" state={agentPending > 0 ? "active" : "idle"} />
                  )}
                  <span className="hidden sm:inline">{agentName}</span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums">
                    {runner.isRunning
                      ? `Running · ${agentPending} left`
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
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:py-6 md:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation bar (thumb-zone access to core destinations) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/85 bg-card/95 backdrop-blur-md pb-safe md:hidden"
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
                    "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium transition-colors",
                    isActive
                      ? "text-primary font-semibold"
                      : "text-muted-foreground hover:text-foreground",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={cn(
                        "flex h-7 w-11 items-center justify-center rounded-full transition-colors",
                        isActive && "bg-primary/16",
                      )}
                    >
                      <Icon className="h-4 w-4" />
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
              "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-medium transition-colors cursor-pointer",
              isMoreRouteActive
                ? "text-primary font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span
              className={cn(
                "flex h-7 w-11 items-center justify-center rounded-full transition-colors",
                isMoreRouteActive && "bg-primary/16",
              )}
            >
              <MoreHorizontal className="h-4 w-4" />
            </span>
            <span>More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
