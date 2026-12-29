import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, CheckCircle2, Loader2, Lock, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { FitPathMark, FitPathWordmark } from "@/components/brand/FitPathLogo";
import { useTheme } from "@/components/common/ThemeProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
      <div className="absolute right-4 top-4 z-10 pt-safe">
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

      {/* Left panel: product copy + real-material product preview card */}
      <aside className="hidden lg:col-span-6 lg:flex lg:flex-col lg:justify-between border-r border-border bg-sidebar px-12 py-10">
        <FitPathWordmark size="md" />

        <div className="mx-auto w-full max-w-md space-y-8">
          <div className="space-y-3">
            <h2 className="text-3xl font-medium leading-[1.15] tracking-[-0.02em] text-foreground">
              Track ATS boards, verify role fit, and manage every application
            </h2>
            <p className="text-sm leading-6 text-muted-foreground">
              FitPath polls company ATS feeds directly, filters postings against your criteria, and
              compiles tailored CV and cover letter PDFs for every role you pursue.
            </p>
          </div>

          {/* Coded product preview — FitPath evaluation moment */}
          <div
            aria-hidden="true"
            className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-[0_8px_24px_rgba(0,0,0,0.06)] dark:shadow-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Backend Engineer (Python)</p>
                <p className="text-xs text-muted-foreground">
                  Linear · Remote (EU) · Ashby ATS
                </p>
              </div>
              <Badge variant="fitpathy" className="font-mono tabular-nums">
                92% match
              </Badge>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div className="h-full w-[92%] rounded-full bg-agent" />
            </div>

            <div className="divide-y divide-border text-xs">
              <div className="flex items-center justify-between py-2">
                <span className="inline-flex items-center gap-2 text-foreground-secondary">
                  <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                  Role &amp; tech stack
                </span>
                <span className="font-mono text-muted-foreground">Python · FastAPI</span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="inline-flex items-center gap-2 text-foreground-secondary">
                  <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                  Location &amp; remote scope
                </span>
                <span className="font-mono text-muted-foreground">EU remote</span>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="inline-flex items-center gap-2 text-foreground-secondary">
                  <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                  Experience ceiling
                </span>
                <span className="font-mono text-muted-foreground">2+ yrs</span>
              </div>
            </div>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">
          Self-hosted job discovery &amp; application workspace
        </p>
      </aside>

      {/* Sign-in form column */}
      <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 lg:col-span-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex flex-col items-center space-y-2 text-center lg:items-start lg:text-left">
            <div className="lg:hidden">
              <FitPathMark size="lg" />
            </div>
            <h1 className="text-2xl font-medium tracking-[-0.015em] text-foreground">FitPath</h1>
            <p className="text-sm text-muted-foreground">Access your job search workspace</p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Account credentials</CardTitle>
              <CardDescription>Enter your email and password to continue</CardDescription>
            </CardHeader>
            <CardContent>
              {reason === "session_expired" && !formError ? (
                <div
                  role="status"
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-status-warning-border bg-status-warning-bg p-3 text-sm text-status-warning"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <span>Your session expired. Please sign in again.</span>
                </div>
              ) : null}

              {formError ? (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger"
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

                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Signing in…
                    </>
                  ) : (
                    "Sign in"
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
