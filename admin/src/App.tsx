import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Apps from './pages/Apps';
import Cards from './pages/Cards';
import CardDetail from './pages/CardDetail';
import Accounts from './pages/Accounts';
import Points from './pages/Points';
import LogsOperations from './pages/LogsOperations';
import LogsLogins from './pages/LogsLogins';
import ApiDocs from './pages/ApiDocs';
import Examples from './pages/Examples';
import CloudFunctions from './pages/CloudFunctions';
import UserConfigs from './pages/UserConfigs';

function AuthGuard({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { admin, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-primary/20 border-t-primary" />
          <p className="mt-4 text-sm text-gray-400">加载中...</p>
        </div>
      </div>
    );
  }
  if (!admin || !localStorage.getItem('admin_token')) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  return <>{children}</>;
}

function LevelGuard({ max, children }: { max: number; children: React.ReactNode }) {
  const { admin } = useAuth();
  if (!admin || admin.level > max) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <Layout>{children}</Layout>
    </AuthGuard>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Page><Dashboard /></Page>} />
        <Route path="/apps" element={<Page><Apps /></Page>} />
        <Route path="/cards" element={<Page><Cards /></Page>} />
        <Route path="/cards/:id" element={<Page><CardDetail /></Page>} />
        <Route
          path="/accounts"
          element={
            <AuthGuard>
              <LevelGuard max={1}>
                <Layout><Accounts /></Layout>
              </LevelGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/points"
          element={
            <AuthGuard>
              <LevelGuard max={1}>
                <Layout><Points /></Layout>
              </LevelGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/logs/operations"
          element={
            <AuthGuard>
              <LevelGuard max={2}>
                <Layout><LogsOperations /></Layout>
              </LevelGuard>
            </AuthGuard>
          }
        />
        <Route
          path="/logs/logins"
          element={
            <AuthGuard>
              <LevelGuard max={2}>
                <Layout><LogsLogins /></Layout>
              </LevelGuard>
            </AuthGuard>
          }
        />
        <Route path="/docs" element={<Page><ApiDocs /></Page>} />
        <Route path="/examples" element={<Page><Examples /></Page>} />
        <Route path="/cloud-functions" element={<Page><CloudFunctions /></Page>} />
        <Route
          path="/user-configs"
          element={
            <AuthGuard>
              <LevelGuard max={2}>
                <Layout><UserConfigs /></Layout>
              </LevelGuard>
            </AuthGuard>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
