import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";

import { AppShell } from "@/components/common/AppShell";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { ThemeProvider, useTheme } from "@/components/common/ThemeProvider";
import { ApplicationDetailPage } from "@/features/applications/ApplicationDetailPage";
import { ApplicationSettingsPage } from "@/features/applications/ApplicationSettingsPage";
import { ApplicationsPage } from "@/features/applications/ApplicationsPage";
import { AuthProvider } from "@/features/auth/AuthContext";
import { LoginPage } from "@/features/auth/LoginPage";
import { ProtectedRoute } from "@/features/auth/ProtectedRoute";
import { CompaniesPage } from "@/features/companies/CompaniesPage";
import { CompanyDetailPage } from "@/features/companies/CompanyDetailPage";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { FilterSettingsPage } from "@/features/filters/FilterSettingsPage";
import { JobDetailPage } from "@/features/jobs/JobDetailPage";
import { JobsPage } from "@/features/jobs/JobsPage";
import { LinkedInSearchPage } from "@/features/linkedin-search/LinkedInSearchPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { NewSourcePage } from "@/features/sources/NewSourcePage";
import { SourceDetailPage } from "@/features/sources/SourceDetailPage";
import { SourcesPage } from "@/features/sources/SourcesPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      theme={resolvedTheme}
      richColors
      position="bottom-right"
      mobileOffset={{ bottom: "5rem", left: "1rem", right: "1rem" }}
    />
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="jobs" element={<JobsPage />} />
          <Route path="jobs/:jobId" element={<JobDetailPage />} />
          <Route path="applications" element={<ApplicationsPage />} />
          <Route path="applications/settings" element={<ApplicationSettingsPage />} />
          <Route path="applications/:applicationId" element={<ApplicationDetailPage />} />
          <Route path="filters" element={<FilterSettingsPage />} />
          <Route path="companies" element={<CompaniesPage />} />
          <Route path="companies/:companyId" element={<CompanyDetailPage />} />
          <Route path="sources" element={<SourcesPage />} />
          <Route path="sources/new" element={<NewSourcePage />} />
          <Route path="sources/:sourceId" element={<SourceDetailPage />} />
          <Route path="linkedin-search" element={<LinkedInSearchPage />} />
          <Route path="linkedin-dorks" element={<Navigate to="/linkedin-search" replace />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ErrorBoundary>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </ErrorBoundary>
          <ThemedToaster />
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
