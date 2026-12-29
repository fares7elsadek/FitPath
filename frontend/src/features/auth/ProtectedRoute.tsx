import { Navigate, Outlet, useLocation } from "react-router-dom";

import { FitPathWordmark } from "@/components/brand/FitPathLogo";
import { useAuth } from "@/features/auth/AuthContext";

export function ProtectedRoute() {
  const { status, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <div className="fp-dot-grid flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-4">
        <FitPathWordmark size="lg" />
        <div className="w-40 space-y-2 text-center">
          <div className="fp-loading-bar h-1 w-full overflow-hidden rounded-full bg-surface-elevated" />
          <p className="font-mono text-xs text-muted-foreground">Restoring workspace…</p>
        </div>
      </div>
    );
  }

  if (status === "unauthenticated") {
    const params = new URLSearchParams();
    const target = `${location.pathname}${location.search}`;
    if (target && target !== "/") {
      params.set("redirect", target);
    }
    if (sessionExpired) {
      params.set("reason", "session_expired");
    }
    const qs = params.toString();
    return <Navigate to={qs ? `/login?${qs}` : "/login"} replace />;
  }

  return <Outlet />;
}
