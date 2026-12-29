import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  Moon,
  Send,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { FitPathMark, FitPathWordmark } from "@/components/brand/FitPathLogo";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { useTheme } from "@/components/common/ThemeProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/features/auth/AuthContext";
import { toUiError } from "@/lib/errors";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(1, "Password is required.").max(128),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { status, login, clearExpiredFlag } = useAuth();
  const { resolvedTheme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number | null>(null);

  const reason = searchParams.get("reason");
  const redirectTo = searchParams.get("redirect") || "/";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  useEffect(() => {
    if (reason === "session_expired") {
      clearExpiredFlag();
    }
  }, [reason, clearExpiredFlag]);

  if (status === "authenticated") {
    return <Navigate to={redirectTo} replace />;
  }

  async function onSubmit(values: LoginFormValues) {
    setFormError(null);
    setLockoutSeconds(null);
    try {
      await login(values.email, values.password);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      const ui = toUiError(err);
      if (ui.status === 429) {
        setLockoutSeconds(ui.retryAfterSeconds ?? 900);
        setFormError(ui.message);
      } else {
        setFormError(ui.message);
      }
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col bg-background lg:grid lg:grid-cols-12">
      {/* Theme toggle */}
      <div className="absolute right-4 top-4 z-20 pt-safe sm:right-6 sm:top-6">
        <Button
          variant="outline"
          size="icon"
          aria-label="Toggle theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {resolvedTheme === "dark" ? (
            <Sun className="h-4 w-4" strokeWidth={1.5} />
          ) : (
            <Moon className="h-4 w-4" strokeWidth={1.5} />
          )}
        </Button>
      </div>

      {/* Left panel: daily.dev-inspired dark developer feed preview */}
      <aside className="fp-dot-grid relative hidden lg:col-span-7 lg:flex lg:flex-col lg:justify-between border-r border-border bg-sidebar px-12 py-10 xl:px-16 xl:py-12">
        <FitPathWordmark size="lg" subtitle="Developer career feed & application studio" />

        <div className="my-auto w-full max-w-xl space-y-8 py-8">
          <div className="space-y-3.5">
            <p className="font-mono text-xs font-medium text-brand">
              Direct ATS polling · Fitpathy AI scoring · RenderCV PDF studio
            </p>
            <h2 className="text-[34px] xl:text-[40px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground">
              Where developers discover matched roles and ship applications faster
            </h2>
            <p className="max-w-lg text-[15px] leading-6 text-foreground-secondary">
              Pull open engineering postings directly from 30+ ATS boards, filter out noise
              automatically, and compile tailored CV and cover letter PDFs in one workspace.
            </p>
          </div>

          {/* Coded live product card preview — matches daily.dev feed card geometry */}
          <div aria-hidden="true" className="space-y-3">
            <div className="rounded-[14px] border border-border bg-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-border bg-surface-elevated font-mono text-xs font-semibold text-foreground">
                    LN
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-foreground-secondary">Linear</span>
                      <span className="text-xs text-muted-foreground">· 2h ago</span>
                    </div>
                    <p className="mt-0.5 text-[15px] font-semibold text-foreground">
                      Backend Engineer (Python &amp; Distributed Systems)
                    </p>
                  </div>
                </div>
                <Badge variant="fitpathy" className="font-mono tabular-nums">
                  <FitpathyAvatar size="xs" state="active" />
                  94% Excellent
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary">Python</Badge>
                <Badge variant="secondary">FastAPI</Badge>
                <Badge variant="secondary">PostgreSQL</Badge>
                <Badge variant="outline">Remote (EU)</Badge>
                <Badge variant="outline" className="font-mono tabular-nums">
                  €85k–€105k/yr
                </Badge>
              </div>

              <p className="text-xs leading-5 text-foreground-secondary">
                Strong alignment on Python microservices, PostgreSQL internals, and EU remote
                timezone coverage with 2+ years experience floor.
              </p>

              <div className="flex items-center justify-between border-t border-border pt-3 text-xs">
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Remote (EU) · Full time · Ashby ATS
                </span>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-[8px] bg-primary px-2.5 py-1 font-medium text-primary-foreground">
                    <Send className="h-3 w-3" strokeWidth={1.5} />
                    Apply
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-[8px] border border-border bg-surface-subtle px-2.5 py-1 font-medium text-foreground-secondary">
                    Dossier
                    <ArrowUpRight className="h-3 w-3" strokeWidth={1.5} />
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-agent-border bg-agent-bg px-4 py-2.5 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-agent">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                Deterministic rules + Fitpathy AI evaluation active
              </span>
              <span className="font-mono text-[11px] text-foreground-secondary">
                RenderCV YAML → PDF
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Greenhouse · Lever · Ashby · Workday · 30+ ATS feeds</span>
          <span className="font-mono">Self-hosted</span>
        </div>
      </aside>

      {/* Right column: crisp developer sign-in */}
      <div className="flex flex-1 items-center justify-center px-5 py-12 sm:px-8 lg:col-span-5">
        <div className="w-full max-w-[380px] rounded-[16px] border border-border bg-card p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="mb-3 flex items-center gap-2.5">
              <FitPathMark size="md" framed />
              <span className="text-base font-semibold tracking-[-0.025em] text-foreground lg:hidden">
                fit<span className="font-medium text-foreground-secondary">path</span>
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
              Sign in to FitPath
            </h1>
            <p className="text-sm text-muted-foreground">
              Access your job discovery feed and application workspace
            </p>
          </div>

          {reason === "session_expired" && !formError ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[10px] border border-status-warning-border bg-status-warning-bg p-3 text-sm text-status-warning"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>Your session expired. Please sign in again.</span>
            </div>
          ) : null}

          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[10px] border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger"
            >
              {lockoutSeconds !== null ? (
                <Lock className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              )}
              <div>
                <p>{formError}</p>
                {lockoutSeconds !== null ? (
                  <p className="mt-1 text-xs opacity-90">
                    Try again in ~{Math.max(1, Math.ceil(lockoutSeconds / 60))} minute(s).
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                {...register("email")}
              />
              {errors.email ? (
                <p className="text-xs text-destructive">{errors.email.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                {...register("password")}
              />
              {errors.password ? (
                <p className="text-xs text-destructive">{errors.password.message}</p>
              ) : null}
            </div>

            <div className="pt-1">
              <Button type="submit" variant="brand" size="lg" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in…
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
