import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertCircle,
  Briefcase,
  ClipboardList,
  Compass,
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
    title: "Automated ATS discovery",
    description:
      "Monitors Greenhouse, Lever, Ashby, Workable, Recruitee, Teamtailor, SmartRecruiters, and Personio boards on your schedule.",
  },
  {
    icon: Briefcase,
    title: "Deterministic job filtering",
    description: "Deduplicates postings and explains every match or rejection rule.",
  },
  {
    icon: ClipboardList,
    title: "RenderCV & application studio",
    description: "Tailor CV and cover letter PDFs and track every interview stage.",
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
        <div className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <Compass className="h-5 w-5" />
          </span>
          <span>FitPath</span>
        </div>

        <div className="space-y-8">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              Smart Hiring Assistant
            </p>
            <h2 className="font-display text-3xl font-bold leading-tight tracking-tight text-foreground">
              A focused workspace for every step of your job search.
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Discover open roles directly from company ATS boards, filter out noise automatically,
              and prepare tailored applications without spreadsheet chaos.
            </p>
          </div>

          <ul className="space-y-4">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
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
          <div className="flex flex-col items-center space-y-2 text-center lg:items-start lg:text-left">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs lg:hidden">
              <Compass className="h-5 w-5" />
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight">FitPath</h1>
            <p className="text-sm text-muted-foreground">
              Sign in to your personal hiring assistant
            </p>
          </div>

          <Card className="shadow-sm">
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
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-status-warning-border bg-status-warning-bg p-3 text-sm text-status-warning"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>Your session expired. Please sign in again.</span>
                </div>
              ) : null}

              {formError ? (
                <div
                  role="alert"
                  className="mb-4 flex items-start gap-2.5 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger"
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
