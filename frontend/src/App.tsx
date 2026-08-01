import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { AuthPage } from './pages/AuthPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { UsersPage } from './pages/UsersPage';
import { DashboardPage } from './pages/DashboardPage';
import { ConnectionsPage } from './pages/ConnectionsPage';
import { DataPage } from './pages/DataPage';
import { SourcesPage } from './pages/SourcesPage';
import { ManualEntryPage } from './pages/ManualEntryPage';
import { SettingsPage } from './pages/SettingsPage';
import { SignalsPage } from './pages/SignalsPage';
import { EntitiesPage } from './pages/EntitiesPage';
import { UnitsPage } from './pages/UnitsPage';
import { WorkflowsPage } from './pages/WorkflowsPage';
import { Layout } from './components/Layout';

function ProtectedRoute({ children }: { children: JSX.Element }) {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children;
}

export function App() {
  const { isAuthenticated } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <AuthPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/connections" element={<ConnectionsPage />} />
        <Route path="/sources" element={<SourcesPage />} />
        <Route path="/manual-entry" element={<ManualEntryPage />} />
        <Route path="/data" element={<DataPage />} />
        <Route path="/data/:viewId" element={<DataPage />} />
        <Route path="/signals" element={<SignalsPage />} />
        <Route path="/entities" element={<EntitiesPage />} />
        <Route path="/units" element={<UnitsPage />} />
        <Route path="/workflows" element={<WorkflowsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/users" element={<UsersPage />} />
      </Route>
      <Route path="*" element={<Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />} />
    </Routes>
  );
}
