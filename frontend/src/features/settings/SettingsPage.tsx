import { CheckCircle2, LogOut, Monitor, Moon, Server, Sun, XCircle } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { useAIStatusQuery } from "@/api/queries/filters";
import { useLivenessQuery, useReadinessQuery } from "@/api/queries/health";
import { FitPathWordmark } from "@/components/brand/FitPathLogo";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { PageHeader } from "@/components/common/PageHeader";
import { useTheme, type Theme } from "@/components/common/ThemeProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/AuthContext";
import { cn } from "@/lib/utils";

const THEME_OPTIONS: Array<{
  value: Theme;
  label: string;
  caption: string;
  icon: typeof Moon;
  frameBg: string;
  sheetBg: string;
  accentBg: string;
}> = [
  {
    value: "dark",
    label: "Dark",
    caption: "Eye-care slate",
    icon: Moon,
    frameBg: "bg-[#14171F]",
    sheetBg: "bg-[#1B1F29] border-white/12",
    accentBg: "bg-[#738FE0]",
  },
  {
    value: "light",
    label: "Light",
    caption: "Clean cool slate",
    icon: Sun,
    frameBg: "bg-[#F5F7FA]",
    sheetBg: "bg-[#FFFFFF] border-black/10",
    accentBg: "bg-[#4361CE]",
  },
  {
    value: "system",
    label: "System",
    caption: "Match OS setting",
    icon: Monitor,
    frameBg: "bg-gradient-to-r from-[#14171F] from-50% to-[#F5F7FA] to-50%",
    sheetBg: "bg-card border-border",
    accentBg: "bg-brand",
  },
];

export function SettingsPage() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const liveness = useLivenessQuery();
  const readiness = useReadinessQuery();
  const aiStatus = useAIStatusQuery();
  const [signingOut, setSigningOut] = useState(false);

  async function handleLogout(allDevices: boolean) {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout({ allDevices });
      toast.success(allDevices ? "Signed out of all sessions" : "Signed out");
      navigate("/login", { replace: true });
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Account identity, workspace appearance, session control, and backend telemetry"
      />

      <div className="grid items-start gap-5 md:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Appearance</CardTitle>
            <CardDescription>Choose your preferred FitPath theme</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTheme(opt.value)}
                    className={cn(
                      "flex flex-col items-start rounded-[12px] border p-2.5 text-left transition-[border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                      active
                        ? "border-brand bg-brand-subtle"
                        : "border-border bg-surface-subtle hover:border-input hover:bg-surface-elevated",
                    )}
                  >
                    <div
                      aria-hidden="true"
                      className={cn(
                        "mb-2.5 flex h-12 w-full items-end justify-end overflow-hidden rounded-[8px] border border-border p-1.5",
                        opt.frameBg,
                      )}
                    >
                      <div
                        className={cn(
                          "flex h-9 w-4/5 flex-col justify-between rounded-[6px] border p-1.5",
                          opt.sheetBg,
                        )}
                      >
                        <span className={cn("h-1 w-5 rounded-full", opt.accentBg)} />
                        <span className="h-1 w-8 rounded-full bg-muted-foreground/35" />
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                      <Icon
                        className={cn(
                          "h-3.5 w-3.5",
                          active ? "text-brand" : "text-muted-foreground",
                        )}
                        strokeWidth={1.5}
                      />
                      {opt.label}
                    </span>
                    <span className="mt-0.5 text-[11px] text-muted-foreground">{opt.caption}</span>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Account</CardTitle>
            <CardDescription>
              Authenticated workspace identity (
              <code className="font-mono text-xs">/api/v1/auth/me</code>)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-5 text-sm">
            <div className="flex flex-col gap-0.5 border-b border-border pb-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <span className="text-muted-foreground">Name</span>
              <span className="font-medium break-words">
                {user ? `${user.firstname} ${user.lastname}` : "—"}
              </span>
            </div>
            <div className="flex flex-col gap-0.5 border-b border-border pb-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <span className="text-muted-foreground">Username</span>
              <span className="font-mono text-xs break-all">{user?.username ?? "—"}</span>
            </div>
            <div className="flex flex-col gap-0.5 border-b border-border pb-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <span className="text-muted-foreground">Email</span>
              <span className="font-medium break-all">{user?.email ?? "—"}</span>
            </div>
            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <span className="text-muted-foreground">User ID</span>
              <span className="font-mono text-xs text-muted-foreground break-all">
                {user?.id ?? "—"}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Sessions</CardTitle>
            <CardDescription>
              Revoke the current device&apos;s token family or sign out everywhere
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 pt-5 sm:flex-row sm:flex-wrap">
            <Button
              variant="outline"
              disabled={signingOut}
              onClick={() => void handleLogout(false)}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
              Sign out this device
            </Button>
            <Button
              variant="destructive"
              disabled={signingOut}
              onClick={() => void handleLogout(true)}
            >
              <LogOut className="h-4 w-4" strokeWidth={1.5} />
              Sign out all devices
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2">
                <Server className="h-4 w-4 text-brand" strokeWidth={1.5} />
                Backend &amp; Fitpathy status
              </CardTitle>
              <CardDescription>
                Live API liveness, PostgreSQL readiness, and Fitpathy engine telemetry
              </CardDescription>
            </div>
            <FitPathWordmark size="sm" />
          </CardHeader>
          <CardContent className="space-y-3 pt-5 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">API liveness</span>
              {liveness.isLoading ? (
                <Skeleton className="h-6 w-20" />
              ) : liveness.data?.status === "healthy" ? (
                <Badge variant="success">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Healthy
                </Badge>
              ) : (
                <Badge variant="danger">
                  <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Unavailable
                </Badge>
              )}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Database &amp; pgvector</span>
              {readiness.isLoading ? (
                <Skeleton className="h-6 w-20" />
              ) : readiness.data?.ok ? (
                <Badge variant="success">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Ready
                </Badge>
              ) : (
                <Badge variant="danger">
                  <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
                  {readiness.data?.detail ?? "Unready"}
                </Badge>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
              <span className="inline-flex items-center gap-2 text-muted-foreground">
                <FitpathyAvatar size="xs" state={aiStatus.data?.enabled ? "active" : "offline"} />
                {aiStatus.data?.agent_name ?? "Fitpathy"} engine
              </span>
              {aiStatus.isLoading ? (
                <Skeleton className="h-6 w-24" />
              ) : aiStatus.data?.enabled ? (
                <Badge variant="fitpathy" className="font-mono tabular-nums">
                  Active · {aiStatus.data.batches_used_today}/{aiStatus.data.daily_batch_limit}
                </Badge>
              ) : (
                <Badge variant="muted">Inactive</Badge>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
