import { Loader2 } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

import { FitPathMark } from "@/components/brand/FitPathLogo";
import { useAuth } from "@/features/auth/AuthContext";

export function ProtectedRoute() {
  const { status, sessionExpired } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-4">
        <FitPathMark size="lg" />
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" strokeWidth={1.5} />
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
