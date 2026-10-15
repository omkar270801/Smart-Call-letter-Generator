import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { LoginPage } from '@/pages/LoginPage';
import { CreateLetterPage } from '@/pages/CreateLetterPage';
import { LettersListPage } from '@/pages/LettersListPage';
import { TemplatesPage } from '@/pages/TemplatesPage';
import { CandidatesPage } from '@/pages/CandidatesPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { EmailDrafts } from '@/pages/EmailDrafts';
import { useAppStore } from '@/store/useAppStore';
import { useEffect } from 'react';
import { authApi } from '@/lib/api';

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
