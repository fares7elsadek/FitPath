import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  FileText,
  Loader2,
  Lock,
  Moon,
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

      {/* Left architectural studio panel (7 cols): editorial narrative + real-material dossier moment */}
      <aside className="fp-dot-grid relative hidden lg:col-span-7 lg:flex lg:flex-col lg:justify-between border-r border-border bg-sidebar px-12 py-10 xl:px-16 xl:py-12">
        <div className="flex items-center justify-between">
          <FitPathWordmark size="lg" subtitle="Career discovery & application studio" />
        </div>

        <div className="my-auto w-full max-w-xl space-y-9 py-8">
          <div className="space-y-4">
            <p className="font-mono text-xs font-medium text-brand">
              Direct ATS feeds · Fitpathy role verification · RenderCV studio
            </p>
            <h2 className="font-display text-[38px] xl:text-[44px] font-normal leading-[1.08] tracking-[-0.025em] text-foreground">
              Chart the roles worth pursuing, and ship every application with precision
            </h2>
            <p className="max-w-lg text-[15px] leading-6 text-foreground-secondary">
              FitPath polls company career boards directly, verifies technical and relocation fit
              against your background, and compiles tailored CV and cover letter PDFs.
            </p>
          </div>

          {/* Coded real-material dossier visual — Moment #1 */}
          <div aria-hidden="true" className="space-y-3">
            <div className="rounded-[16px] border border-border bg-card p-5 space-y-4 shadow-[0_12px_32px_rgba(22,24,23,0.06)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.32)]">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-border bg-surface-subtle font-mono text-xs font-medium text-foreground">
                    LN
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-sm font-medium text-foreground">
                      Backend Engineer (Python &amp; Distributed Systems)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Linear · Remote (EU) · Ashby feed
                    </p>
                  </div>
                </div>
                <Badge variant="fitpathy" className="font-mono tabular-nums">
                  <FitpathyAvatar size="xs" state="active" />
                  94% match
                </Badge>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div className="h-full w-[94%] rounded-full bg-agent" />
              </div>

              <div className="grid gap-2 border-t border-border pt-3.5 text-xs sm:grid-cols-3">
                <div className="rounded-[8px] bg-surface-subtle/60 px-3 py-2 space-y-0.5">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                    Core stack
                  </span>
                  <p className="font-mono font-medium text-foreground">Python · FastAPI</p>
                </div>
                <div className="rounded-[8px] bg-surface-subtle/60 px-3 py-2 space-y-0.5">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                    Remote scope
                  </span>
                  <p className="font-mono font-medium text-foreground">EU verified</p>
                </div>
                <div className="rounded-[8px] bg-surface-subtle/60 px-3 py-2 space-y-0.5">
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                    Experience
                  </span>
                  <p className="font-mono font-medium text-foreground">2+ yrs floor</p>
                </div>
              </div>
            </div>

            {/* Secondary linked RenderCV artifact strip */}
            <div className="ml-6 flex items-center justify-between gap-3 rounded-[12px] border border-brand-border bg-card px-4 py-3 shadow-[0_6px_18px_rgba(22,24,23,0.04)] dark:shadow-none">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-brand-subtle text-brand">
                  <FileText className="h-3.5 w-3.5" strokeWidth={1.5} />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-medium text-foreground">
                    Candidate_Backend_Engineer_Linear_CV.pdf
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    RenderCV YAML compiled · Ready for portal upload
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium text-brand">
                Ready
                <ArrowUpRight className="h-3 w-3" strokeWidth={1.5} />
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>30+ native &amp; extended ATS connectors</span>
          <span className="font-mono">Self-hosted workspace</span>
        </div>
      </aside>

      {/* Right column (5 cols): calm, unboxed sign-in workspace */}
      <div className="flex flex-1 items-center justify-center px-5 py-12 sm:px-8 lg:col-span-5">
        <div className="w-full max-w-[360px] space-y-7">
          <div className="space-y-2.5">
            <div className="lg:hidden mb-4">
              <FitPathWordmark size="md" />
            </div>
            <div className="hidden lg:inline-flex">
              <FitPathMark size="md" variant="glyph" />
            </div>
            <h1 className="font-display text-3xl font-normal tracking-[-0.02em] text-foreground">
              Sign in to FitPath
            </h1>
            <p className="text-sm text-muted-foreground">
              Enter your workspace credentials to continue
            </p>
          </div>

          {reason === "session_expired" && !formError ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-[10px] border border-status-warning-border bg-status-warning-bg p-3.5 text-sm text-status-warning"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>Your session expired. Please sign in again.</span>
            </div>
          ) : null}

          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[10px] border border-status-danger-border bg-status-danger-bg p-3.5 text-sm text-status-danger"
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
