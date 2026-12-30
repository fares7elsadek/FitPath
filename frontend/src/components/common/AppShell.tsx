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
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radar,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  TextSearch,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { FitPathWordmark } from "@/components/brand/FitPathLogo";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { FitpathyStatusBadge } from "@/components/brand/FitpathyRunPanel";
import { CommandPalette } from "@/components/common/CommandPalette";
import { useTheme } from "@/components/common/ThemeProvider";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { FitpathyRunnerProvider, useFitpathyRunner } from "@/features/filters/useFitpathyRunner";
import { cn } from "@/lib/utils";

const SIDEBAR_STORAGE_KEY = "fitpath.sidebar_collapsed";

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: typeof Compass;
  end: boolean;
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Discover",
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
    title: "Sources & rules",
    items: [
      { to: "/sources", label: "Job Sources", shortLabel: "Sources", icon: Radar, end: false },
      { to: "/filters", label: "Job Filters", icon: SlidersHorizontal, end: false },
      { to: "/companies", label: "Companies", icon: Building2, end: false },
      {
        to: "/linkedin-search",
        label: "LinkedIn AI Search",
        shortLabel: "LinkedIn",
        icon: TextSearch,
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

function readCollapsedSidebar(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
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
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedSidebar);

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

  function toggleSidebarCollapse() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  }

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
    location.pathname.startsWith("/linkedin-search") ||
    location.pathname.startsWith("/settings");

  const agentName = runner.agentName;
  const agentEnabled = Boolean(aiStatus?.enabled);
  const agentPending = runner.pendingJobs;
  const agentQuotaPct = runner.quotaPct;

  function renderNavContent(isCompactRail: boolean) {
    return (
      <div className="flex h-full flex-col bg-sidebar">
        {/* Mobile Drawer Header */}
        {!isCompactRail ? (
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4 md:hidden">
            <NavLink
              to="/"
              className="rounded-[8px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setMobileOpen(false)}
            >
              <FitPathWordmark size="md" />
            </NavLink>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </Button>
          </div>
        ) : null}

        {/* Grouped navigation */}
        <nav
          className={cn(
            "flex-1 overflow-y-auto py-4",
            isCompactRail ? "px-2" : "px-3",
          )}
          aria-label="Primary"
        >
          {NAV_GROUPS.map((group, groupIdx) => (
            <div key={group.title} className={cn(groupIdx > 0 && "mt-5")}>
              {!isCompactRail ? (
                <p className="mb-1.5 px-2.5 text-xs font-medium text-muted-foreground">
                  {group.title}
                </p>
              ) : groupIdx > 0 ? (
                <div className="mx-2 mb-2.5 border-t border-border" aria-hidden="true" />
              ) : null}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={isCompactRail ? item.label : undefined}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          "group relative flex min-h-11 sm:min-h-0 sm:h-9 items-center rounded-[10px] text-sm transition-[color,background-color] duration-150",
                          isCompactRail ? "justify-center px-0" : "gap-2.5 px-2.5",
                          isActive
                            ? "fp-nav-active font-medium text-foreground"
                            : "font-normal text-foreground-secondary hover:bg-card/65 hover:text-foreground",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive ? (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-brand"
                            />
                          ) : null}
                          <Icon
                            strokeWidth={1.5}
                            className={cn(
                              "h-4 w-4 shrink-0 transition-colors duration-150",
                              isActive
                                ? "text-brand"
                                : "text-muted-foreground group-hover:text-foreground",
                            )}
                          />
                          {!isCompactRail ? (
                            <span className="truncate">{item.label}</span>
                          ) : null}
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Fitpathy Engine Status */}
        {aiStatus ? (
          <div className={cn("pb-3", isCompactRail ? "px-2" : "px-3")}>
            {isCompactRail ? (
              <Link
                to={
                  runner.isRunning || agentPending > 0
                    ? "/jobs?decision=needs_review"
                    : "/jobs?decision=approved_by_fitpathy"
                }
                title={`${agentName} — ${runner.statusMessage ?? ""}`}
                className="flex h-10 w-full items-center justify-center rounded-[10px] border border-border bg-card transition-colors duration-150 hover:border-input hover:bg-surface-elevated"
              >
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
              </Link>
            ) : (
              <Link
                to={
                  runner.isRunning || agentPending > 0
                    ? "/jobs?decision=needs_review"
                    : "/jobs?decision=approved_by_fitpathy"
                }
                onClick={() => setMobileOpen(false)}
                className="block rounded-[12px] border border-border bg-card p-3 transition-[border-color,background-color] duration-150 hover:border-input hover:bg-surface-elevated"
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
                      <span className="truncate text-xs font-medium text-foreground">
                        {agentName}
                      </span>
                      <FitpathyStatusBadge runner={runner} />
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {!agentEnabled ? "Configure in Job Filters" : runner.statusMessage}
                    </p>
                  </div>
                </div>

                {runner.isRunning ? (
                  <div className="mt-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Evaluating</span>
                      <span className="font-mono tabular-nums text-agent">
                        {runner.evaluatedInRun > 0
                          ? `${runner.evaluatedInRun}/${runner.initialPending}`
                          : `${agentPending} left`}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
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
                    <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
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
            )}
          </div>
        ) : null}

        {/* Account footer */}
        <div className={cn("border-t border-border py-2.5 pb-safe", isCompactRail ? "px-2" : "px-3")}>
          {isCompactRail ? (
            <div className="flex flex-col items-center gap-2">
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
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-[10px] px-1.5 py-1">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-brand-border bg-brand-subtle font-mono text-xs font-medium text-brand">
                  {getUserInitials(user?.firstname, user?.lastname)}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">
                    {user ? `${user.firstname} ${user.lastname}` : "Signed in"}
                  </p>
                  <p className="truncate text-[11px] text-muted-foreground">{user?.email ?? ""}</p>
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
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      {/* Global daily.dev-inspired Developer Topbar */}
      <header className="sticky top-0 z-40 border-b border-border bg-sidebar/95 backdrop-blur-md pt-safe">
        <div className="flex h-14 items-center justify-between gap-3 px-3 sm:px-4">
          {/* Left: Collapse / Mobile Drawer + Brand */}
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-5 w-5" strokeWidth={1.5} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="hidden md:inline-flex text-muted-foreground hover:text-foreground"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleSidebarCollapse}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />
              )}
            </Button>
            <NavLink
              to="/"
              className="rounded-[8px] px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="hidden sm:inline-flex">
                <FitPathWordmark size="md" />
              </span>
              <span className="inline-flex sm:hidden">
                <FitPathWordmark size="sm" />
              </span>
            </NavLink>
          </div>

          {/* Center: Prominent Raycast / daily.dev Command Search Bar */}
          <div className="hidden flex-1 justify-center px-2 sm:flex">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex h-9 w-full max-w-md items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-3 text-xs text-muted-foreground transition-[color,background-color,border-color] duration-150 hover:border-input hover:bg-surface-elevated hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                <span className="truncate">Search pages, jobs, or actions</span>
              </span>
              <span className="hidden items-center gap-1 md:inline-flex">
                <kbd className="rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                  Ctrl
                </kbd>
                <kbd className="rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
                  K
                </kbd>
              </span>
            </button>
          </div>

          {/* Right: Fitpathy Live Indicator + Quick Source + Theme */}
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="sm:hidden"
              aria-label="Open command search"
              onClick={() => setPaletteOpen(true)}
            >
              <Search className="h-4 w-4" strokeWidth={1.5} />
            </Button>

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
                <span className="hidden lg:inline">{agentName}</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {runner.isRunning
                    ? `Running · ${agentPending}`
                    : agentPending > 0
                      ? `${agentPending} queued`
                      : "Ready"}
                </span>
              </Link>
            ) : null}

            <Button asChild variant="outline" size="sm" className="hidden lg:inline-flex">
              <Link to="/sources/new">
                <Plus className="h-3.5 w-3.5 text-brand" strokeWidth={2} />
                Source
              </Link>
            </Button>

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

      {/* Main Body: Collapsible Left Rail + Fluid Workspace Canvas */}
      <div className="flex min-w-0 flex-1">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={cn(
            "hidden shrink-0 border-r border-border bg-sidebar md:block",
            collapsed ? "w-[64px]" : "w-[232px]",
          )}
        >
          <div className="sticky top-14 h-[calc(100dvh-3.5rem)]">
            {renderNavContent(collapsed)}
          </div>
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
              className="fp-overlay-enter fixed inset-0 bg-black/65 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="fp-drawer-enter relative z-10 w-[min(17.5rem,85vw)] border-r border-border bg-sidebar shadow-2xl">
              {renderNavContent(false)}
            </aside>
          </div>
        ) : null}

        {/* Content Workspace */}
        <main className="mx-auto w-full max-w-[1440px] min-w-0 flex-1 px-4 py-5 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8 md:py-6 md:pb-10">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-sidebar/95 backdrop-blur-md pb-safe md:hidden"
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
