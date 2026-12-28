import { CheckCircle2, LogOut, Monitor, Moon, Server, Sun, XCircle } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { useAIStatusQuery } from "@/api/queries/filters";
import { useLivenessQuery, useReadinessQuery } from "@/api/queries/health";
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

const THEME_OPTIONS: Array<{ value: Theme; label: string; icon: typeof Moon }> = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "System", icon: Monitor },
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
        description="Account profile, session management, appearance, and backend status"
      />

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Account</CardTitle>
            <CardDescription>
              Loaded from your authenticated session (
              <code className="font-mono text-xs">/api/v1/auth/me</code>)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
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
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>Choose your preferred workspace color theme</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.value;
                return (
                  <Button
                    key={opt.value}
                    variant={active ? "default" : "outline"}
                    onClick={() => setTheme(opt.value)}
                    className="justify-center"
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.5} />
                    {opt.label}
                  </Button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sessions</CardTitle>
            <CardDescription>
              Revoke the current device&apos;s token family or sign out everywhere
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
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
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Server className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
              Backend &amp; Fitpathy status
            </CardTitle>
            <CardDescription>
              Live API liveness, PostgreSQL readiness, and Fitpathy engine status
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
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
