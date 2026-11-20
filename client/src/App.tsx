import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { useAppStore } from '@/store/useAppStore';
import { authApi } from '@/lib/api';

const LoginPage = lazy(() => import('@/pages/LoginPage').then(({ LoginPage }) => ({ default: LoginPage })));
const CreateLetterPage = lazy(() => import('@/pages/CreateLetterPage').then(({ CreateLetterPage }) => ({ default: CreateLetterPage })));
const LettersListPage = lazy(() => import('@/pages/LettersListPage').then(({ LettersListPage }) => ({ default: LettersListPage })));
const TemplatesPage = lazy(() => import('@/pages/TemplatesPage').then(({ TemplatesPage }) => ({ default: TemplatesPage })));
const CandidatesPage = lazy(() => import('@/pages/CandidatesPage').then(({ CandidatesPage }) => ({ default: CandidatesPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(({ SettingsPage }) => ({ default: SettingsPage })));
const EmailDrafts = lazy(() => import('@/pages/EmailDrafts').then(({ EmailDrafts }) => ({ default: EmailDrafts })));

const queryClient = new QueryClient();

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const token = sessionStorage.getItem('token');
  if (!token) return <Navigate to="/login" replace />;
  return <DashboardLayout>{children}</DashboardLayout>;
}

function AppRoutes() {
  const { theme, setUser } = useAppStore();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const token = sessionStorage.getItem('token');
    if (!token) return;

    authApi.me()
      .then((res) => setUser(res.data))
      .catch((error) => {
        if (error?.response?.status === 401) {
          sessionStorage.removeItem('token');
        }
      });
  }, [setUser]);

  return (
    <Suspense fallback={<div role="status" aria-live="polite">Loading page...</div>}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<ProtectedRoute><CreateLetterPage /></ProtectedRoute>} />
        <Route path="/drafts" element={<ProtectedRoute><LettersListPage status="draft" title="Saved Drafts" /></ProtectedRoute>} />
        <Route path="/templates" element={<ProtectedRoute><TemplatesPage /></ProtectedRoute>} />
        <Route path="/candidates" element={<ProtectedRoute><CandidatesPage /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
        <Route path="/email-drafts" element={<ProtectedRoute><EmailDrafts /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
