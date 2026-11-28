import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthProvider';
import { MainLayout } from './layouts/MainLayout';
import { Landing } from './pages/public/Landing';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Dashboard } from './pages/Dashboard';
import { BoletosList } from './pages/boletos/BoletosList';
import { MisBoletos } from './pages/boletos/MisBoletos';
import { ConductorDashboard } from './pages/conductor/ConductorDashboard';
import { CooperativasPage } from './pages/admin/CooperativasPage';
import { UnidadesPage } from './pages/operacion/UnidadesPage';
import { ConductoresPage } from './pages/operacion/ConductoresPage';
import { AyudantesPage } from './pages/operacion/AyudantesPage';
import { RutasPage } from './pages/operacion/RutasPage';
import { HorariosPage } from './pages/operacion/HorariosPage';
import { ReportesPage } from './pages/operacion/ReportesPage';
import type { Role } from '@gobuss/shared';

function ProtectedRoute() {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-surface-500">Cargando sesión...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function RoleRoute({ roles }: { roles: Role[] }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

export function App() {
  return (
    <AuthProvider>
      <Toaster position="top-right" richColors />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />

          <Route path="/dashboard" element={<ProtectedRoute />}>
            <Route element={<MainLayout />}>
              <Route index element={<Dashboard />} />

              <Route element={<RoleRoute roles={['ADMIN']} />}>
                <Route path="cooperativas" element={<CooperativasPage />} />
              </Route>

              <Route element={<RoleRoute roles={['USUARIO']} />}>
                <Route path="boletos" element={<BoletosList />} />
                <Route path="mis-boletos" element={<MisBoletos />} />
              </Route>

              <Route element={<RoleRoute roles={['CONDUCTOR']} />}>
                <Route path="conductor" element={<ConductorDashboard />} />
              </Route>

              <Route element={<RoleRoute roles={['ADMIN', 'COOPERATIVA']} />}>
                <Route path="rutas" element={<RutasPage />} />
                <Route path="horarios" element={<HorariosPage />} />
                <Route path="unidades" element={<UnidadesPage />} />
                <Route path="conductores" element={<ConductoresPage />} />
                <Route path="ayudantes" element={<AyudantesPage />} />
                <Route path="reportes" element={<ReportesPage />} />
              </Route>
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
