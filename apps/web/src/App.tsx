import { useEffect } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthProvider';
import { MainLayout } from './layouts/MainLayout';
import { Landing } from './pages/public/Landing';
import { LegalPage } from './pages/public/LegalPage';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { OlvideClave, RestablecerClave } from './pages/RecuperarClave';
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

const ROUTE_TITLES: Record<string, string> = {
  '/': 'GoBuss · Boletos de Bus Interprovincial en Ecuador',
  '/privacidad': 'Política de privacidad | GoBuss',
  '/terminos': 'Términos de uso | GoBuss',
  '/login': 'Iniciar sesión | GoBuss',
  '/register': 'Registro de pasajero | GoBuss',
  '/recuperar': 'Recuperar contraseña | GoBuss',
  '/restablecer': 'Nueva contraseña | GoBuss',
  '/dashboard': 'Panel de control | GoBuss',
  '/dashboard/cooperativas': 'Cooperativas | GoBuss',
  '/dashboard/boletos': 'Comprar boletos | GoBuss',
  '/dashboard/mis-boletos': 'Mis boletos | GoBuss',
  '/dashboard/conductor': 'Escáner de abordaje | GoBuss',
  '/dashboard/rutas': 'Rutas y tarifas | GoBuss',
  '/dashboard/horarios': 'Horarios de salida | GoBuss',
  '/dashboard/unidades': 'Unidades | GoBuss',
  '/dashboard/conductores': 'Conductores | GoBuss',
  '/dashboard/ayudantes': 'Ayudantes | GoBuss',
  '/dashboard/reportes': 'Reportes operativos | GoBuss',
};

function RouteTitleSync() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = ROUTE_TITLES[pathname] ?? 'GoBuss · Boletería Digital Interprovincial';
  }, [pathname]);
  return null;
}

function ProtectedRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div role="status" aria-live="polite" className="min-h-screen flex items-center justify-center text-surface-700 text-sm font-medium">
        Cargando sesión...
      </div>
    );
  }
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
        <RouteTitleSync />
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/recuperar" element={<OlvideClave />} />
          <Route path="/restablecer" element={<RestablecerClave />} />
          <Route path="/privacidad" element={<LegalPage tipo="privacidad" />} />
          <Route path="/terminos" element={<LegalPage tipo="terminos" />} />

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
