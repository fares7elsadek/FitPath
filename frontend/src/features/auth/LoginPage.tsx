import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Briefcase,
  ClipboardList,
  Loader2,
  Lock,
  Moon,
  Radar,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";

import { FitPathMark, FitPathWordmark } from "@/components/brand/FitPathLogo";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { useTheme } from "@/components/common/ThemeProvider";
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

const HIGHLIGHTS = [
  {
    icon: Radar,
    title: "Autonomous ATS discovery",
    description:
      "Continuously monitors 30+ ATS boards including Greenhouse, Lever, Ashby, Workday, BambooHR, and Personio.",
  },
  {
    icon: Briefcase,
    title: "Deterministic rules + Fitpathy AI",
    description:
      "Deduplicates postings, runs transparent rule checks, and evaluates role fit with your AI agent.",
  },
  {
    icon: ClipboardList,
    title: "RenderCV & application studio",
    description:
      "Generate tailored CV and cover letter PDFs independently and track every interview round.",
  },
];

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
          {resolvedTheme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </div>

      {/* Editorial left brand column (desktop) */}
      <aside className="hidden lg:col-span-5 lg:flex lg:flex-col lg:justify-between border-r border-border/80 bg-card px-10 py-10">
        <FitPathWordmark size="lg" subtitle="AI Career Agent" />

        <div className="space-y-8">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-agent-border/80 bg-agent-bg/70 px-3 py-1 text-xs font-semibold text-agent">
              <FitpathyAvatar size="xs" state="active" />
              <span>Powered by Fitpathy AI</span>
            </div>
            <h2 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-foreground">
              Your autonomous command center for smarter job discovery.
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Scan company ATS boards directly, filter out noise deterministically, let Fitpathy AI
              surface high-fit roles, and craft tailored applications in one focused workspace.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li
                  key={item.title}
                  className="flex items-start gap-3.5 rounded-xl border border-border/75 bg-surface-subtle/40 p-3.5"
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/14 text-primary">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="text-xs text-muted-foreground">
          Self-hosted personal career command center.
        </p>
      </aside>

      {/* Sign-in form column */}
      <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 lg:col-span-7">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex flex-col items-center space-y-2.5 text-center lg:items-start lg:text-left">
            <div className="lg:hidden">
              <FitPathMark size="lg" />
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight">
              Fit<span className="text-primary">Path</span>
            </h1>
            <p className="text-sm text-muted-foreground">
              Sign in to your AI-powered job-search assistant
            </p>
          </div>

          <Card className="shadow-md">
            <CardHeader>
              <CardTitle>Sign in</CardTitle>
              <CardDescription>
                Use your configured account credentials to continue.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {reason === "session_expired" && !formError ? (
                <div
                  role="status"
                  className="mb-4 flex items-start gap-2.5 rounded-xl border border-status-warning-border bg-status-warning-bg p-3 text-sm text-status-warning"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Your session expired. Please sign in again.</span>
                </div>
              ) : null}

              {formError ? (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 rounded-xl border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger"
                >
                  {lockoutSeconds !== null ? (
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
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
