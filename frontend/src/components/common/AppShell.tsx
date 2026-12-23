import {
  Briefcase,
  Building2,
  ClipboardList,
  Compass,
  LayoutDashboard,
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
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { useTheme } from "@/components/common/ThemeProvider";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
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
      { to: "/applications", label: "Applications", shortLabel: "Tracker", icon: ClipboardList, end: false },
    ],
  },
  {
    title: "Discovery Engine",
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
  { to: "/applications", label: "Applications", shortLabel: "Tracker", icon: ClipboardList, end: false },
  { to: "/sources", label: "Job Sources", shortLabel: "Sources", icon: Radar, end: false },
];

function getRouteContextLabel(pathname: string): string {
  if (pathname === "/") return "Overview";
  if (pathname.startsWith("/jobs")) return "Discovered Jobs";
  if (pathname.startsWith("/applications/settings")) return "Prompt & CV Settings";
  if (pathname.startsWith("/applications")) return "Applications";
  if (pathname.startsWith("/filters")) return "Job Filters";
  if (pathname.startsWith("/sources/new")) return "Add Job Source";
  if (pathname.startsWith("/sources")) return "Job Sources";
  if (pathname.startsWith("/companies")) return "Companies";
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

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div className="flex h-15 items-center justify-between border-b border-border/80 px-4">
        <NavLink
          to="/"
          className="flex items-center gap-2.5 font-display text-base font-bold tracking-tight text-foreground"
          onClick={() => setMobileOpen(false)}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <Compass className="h-4 w-4" />
          </span>
          <span className="flex flex-col leading-none">
            <span>FitPath</span>
            <span className="mt-0.5 font-sans text-[10px] font-medium tracking-normal text-muted-foreground">
              Career Workspace
            </span>
          </span>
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
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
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
                      "group relative flex min-h-11 sm:min-h-0 sm:h-9 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-primary/12 text-primary font-semibold"
                        : "text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive ? (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-primary"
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

      {/* Account footer */}
      <div className="border-t border-border/80 p-3 pb-safe">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-subtle/60 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 font-display text-xs font-bold text-primary">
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
            <LogOut className="h-4 w-4 text-muted-foreground" />
          </Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside className="hidden w-62 shrink-0 border-r border-border/85 bg-card md:block">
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
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[min(18rem,85vw)] border-r border-border bg-card shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-15 items-center justify-between gap-3 border-b border-border/80 bg-background/90 px-3 sm:px-6 backdrop-blur-md pt-safe">
          <div className="flex min-w-0 items-center gap-2">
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
              className="flex items-center gap-2 font-display text-sm font-bold tracking-tight md:hidden"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <Compass className="h-3.5 w-3.5" />
              </span>
              <span>FitPath</span>
            </NavLink>
            <span className="hidden text-border md:inline" aria-hidden="true">
              {/* subtle context label on desktop */}
            </span>
            <span className="hidden truncate text-sm font-medium text-muted-foreground md:inline">
              {routeLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden rounded-full border border-border/80 bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground lg:inline-flex">
              Smart Hiring Assistant
            </span>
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
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-6 md:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation bar (thumb-zone access to core destinations) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border/85 bg-card/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid grid-cols-5 items-center px-1 py-1">
          {MOBILE_TAB_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-medium transition-colors",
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
                        isActive && "bg-primary/14",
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
              "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-medium transition-colors cursor-pointer",
              isMoreRouteActive
                ? "text-primary font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span
              className={cn(
                "flex h-7 w-11 items-center justify-center rounded-full transition-colors",
                isMoreRouteActive && "bg-primary/14",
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
