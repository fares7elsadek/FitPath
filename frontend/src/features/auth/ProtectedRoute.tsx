import { Compass, Loader2 } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/features/auth/AuthContext";

export function ProtectedRoute() {
  const { status, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
          <Compass className="h-5 w-5" />
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Restoring session…</span>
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
