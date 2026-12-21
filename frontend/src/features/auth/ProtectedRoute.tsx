import { Loader2 } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/features/auth/AuthContext";

export function ProtectedRoute() {
  const { status, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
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
