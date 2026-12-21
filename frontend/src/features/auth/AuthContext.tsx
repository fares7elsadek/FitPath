import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";

import {
  clearSessionTokens,
  getRefreshToken,
  onSessionExpired,
  setSessionTokens,
} from "@/api/auth-storage";
import { refreshAccessTokenOnce } from "@/api/client";
import { fetchMeApi, loginApi, logoutApi } from "@/api/queries/auth";
import type { CurrentUser } from "@/api/types";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  user: CurrentUser | null;
  status: AuthStatus;
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: (options?: { allDevices?: boolean }) => Promise<void>;
  clearExpiredFlag: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    let active = true;

    async function hydrateSession(): Promise<void> {
      const refreshToken = getRefreshToken();
      if (!refreshToken) {
        if (active) {
          setUser(null);
          setStatus("unauthenticated");
        }
        return;
      }

      const accessToken = await refreshAccessTokenOnce();
      if (!accessToken) {
        if (active) {
          setUser(null);
          setStatus("unauthenticated");
        }
        return;
      }

      try {
        const me = await fetchMeApi();
        if (active) {
          setUser(me);
          setStatus("authenticated");
        }
      } catch {
        clearSessionTokens();
        if (active) {
          setUser(null);
          setStatus("unauthenticated");
        }
      }
    }

    void hydrateSession();

    const unsubscribe = onSessionExpired(() => {
      if (!active) return;
      queryClient.clear();
      setUser(null);
      setStatus("unauthenticated");
      setSessionExpired(true);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [queryClient]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await loginApi({ email, password });
    setSessionTokens(data.access_token, data.refresh_token);
    setSessionExpired(false);
    setUser(data.user);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(
    async (options?: { allDevices?: boolean }) => {
      const refreshToken = options?.allDevices ? null : getRefreshToken();
      try {
        await logoutApi(refreshToken);
      } catch {
        // Always clear local session even if the server token was already revoked
      } finally {
        clearSessionTokens();
        queryClient.clear();
        setUser(null);
        setStatus("unauthenticated");
      }
    },
    [queryClient],
  );

  const clearExpiredFlag = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      sessionExpired,
      login,
      logout,
      clearExpiredFlag,
    }),
    [user, status, sessionExpired, login, logout, clearExpiredFlag],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside <AuthProvider>.");
  }
  return ctx;
}
