import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { apiFetch } from './lib/api';
import { ActivityPage } from './pages/ActivityPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthPage } from './pages/AuthPage';
import { SharedLinksPage } from './pages/SharedLinksPage';
import { TeamPage } from './pages/TeamPage';
import { VaultPage } from './pages/VaultPage';
import { TenantUsage } from './types';

function AppRoutes() {
  const { loading, user, tenant } = useAuth();
  const [usage, setUsage] = useState<TenantUsage | null>(null);

  const handleUsageChange = useCallback((u: TenantUsage) => {
    setUsage(u);
  }, []);

  useEffect(() => {
    if (!tenant?.id) {
      setUsage(null);
      return;
    }
    apiFetch<{ usage: TenantUsage }>(`/api/tenants/${tenant.id}/usage`)
      .then((res) => setUsage(res.usage))
      .catch(() => {
        // Usage refreshes on next page call
      });
  }, [tenant?.id]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
          <p className="mt-3 text-xs font-medium text-slate-500">
            Loading CampusDrive...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="*" element={<Navigate to="/auth" replace />} />
      </Routes>
    );
  }

  if (!tenant) {
    return <AuthPage forceTenantSetup />;
  }

  return (
    <Routes>
      <Route
        path="/"
        element={<VaultPage usage={usage} onUsageChange={handleUsageChange} />}
      />
      <Route path="/shares" element={<SharedLinksPage usage={usage} />} />
      <Route path="/activity" element={<ActivityPage usage={usage} />} />
      <Route
        path="/analytics"
        element={<AnalyticsPage usage={usage} onUsageChange={handleUsageChange} />}
      />
      <Route path="/team" element={<TeamPage usage={usage} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
