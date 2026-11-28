import { useMemo, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Building2,
  Bus,
  Clock,
  Info,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  QrCode,
  Search,
  Ticket,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthProvider';

export const MainLayout = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [navFilter, setNavFilter] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = useMemo(() => {
    if (!user) return [];
    const all = [
      { to: '/dashboard', label: 'Inicio', icon: LayoutDashboard, roles: ['ADMIN', 'COOPERATIVA', 'CONDUCTOR', 'USUARIO'] },
      { to: '/dashboard/cooperativas', label: 'Cooperativas', icon: Building2, roles: ['ADMIN'] },
      { to: '/dashboard/boletos', label: 'Comprar boletos', icon: Ticket, roles: ['USUARIO'] },
      { to: '/dashboard/mis-boletos', label: 'Mis boletos', icon: QrCode, roles: ['USUARIO'] },
      { to: '/dashboard/conductor', label: 'Escáner de abordaje', icon: QrCode, roles: ['CONDUCTOR'] },
      { to: '/dashboard/rutas', label: 'Rutas', icon: MapIcon, roles: ['ADMIN', 'COOPERATIVA'] },
      { to: '/dashboard/horarios', label: 'Horarios', icon: Clock, roles: ['ADMIN', 'COOPERATIVA'] },
      { to: '/dashboard/unidades', label: 'Unidades', icon: Bus, roles: ['ADMIN', 'COOPERATIVA'] },
      { to: '/dashboard/conductores', label: 'Conductores', icon: UserCog, roles: ['ADMIN', 'COOPERATIVA'] },
      { to: '/dashboard/ayudantes', label: 'Ayudantes', icon: Users, roles: ['ADMIN', 'COOPERATIVA'] },
      { to: '/dashboard/reportes', label: 'Reportes', icon: BarChart3, roles: ['ADMIN', 'COOPERATIVA'] },
    ].filter((item) => item.roles.includes(user.role));

    const q = navFilter.trim().toLowerCase();
    return q ? all.filter((item) => item.label.toLowerCase().includes(q)) : all;
  }, [user, navFilter]);

  if (!user) return null;

  const contextTitle =
    user.role === 'COOPERATIVA'
      ? user.name
      : user.role === 'ADMIN'
        ? 'Administración General'
        : user.role === 'CONDUCTOR'
          ? 'Operación en Ruta'
          : 'Portal del Pasajero';

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderNavLinks = (onNavigate?: () => void) => (
    <nav aria-label="Menú del panel" className="space-y-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = location.pathname === item.to;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition border-l-4 ${
              active
                ? 'bg-brand-600 text-white border-brand-900 shadow-sm'
                : 'border-transparent text-surface-700 hover:bg-surface-100'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
      {navItems.length === 0 && (
        <p className="px-3 py-2 text-xs text-surface-600">Sin módulos para &ldquo;{navFilter}&rdquo;.</p>
      )}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-surface-50 text-surface-900">
      <aside className="w-64 shrink-0 bg-white border-r border-surface-200 hidden md:flex flex-col justify-between p-4">
        <div className="space-y-5">
          <div className="space-y-2 px-1">
            <Link to="/" className="flex items-center gap-2.5 font-black text-xl text-brand-700">
              <div className="w-9 h-9 rounded-xl bg-brand-600 text-white flex items-center justify-center shrink-0">
                <Bus className="w-5 h-5" aria-hidden="true" />
              </div>
              <span>GoBuss</span>
            </Link>
            <div className="rounded-xl bg-surface-100 border border-surface-200 px-2.5 py-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-brand-700 truncate">
                {contextTitle}
              </div>
              <div className="text-[11px] text-surface-600">Entorno de demostración</div>
            </div>
          </div>

          <div className="relative">
            <label htmlFor="sidebar-search" className="sr-only">
              Buscar módulo en el panel
            </label>
            <Search
              className="w-3.5 h-3.5 text-surface-600 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="sidebar-search"
              type="search"
              value={navFilter}
              onChange={(e) => setNavFilter(e.target.value)}
              placeholder="Buscar módulo..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-surface-300 bg-surface-50 text-xs font-medium text-surface-900 placeholder:text-surface-600 focus:outline-none focus:ring-2 focus:ring-brand-600 focus:bg-white"
            />
          </div>

          {renderNavLinks()}
        </div>

        <div className="border-t border-surface-200 pt-4 space-y-3">
          <div className="px-2">
            <div className="text-xs font-bold text-surface-900 truncate">{user.name}</div>
            <div className="text-xs font-semibold text-brand-700">
              {user.role} · {user.username}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold text-danger-700 hover:bg-danger-50 transition"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" /> Cerrar sesión
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <div className="bg-brand-50 border-b border-brand-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-brand-900">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4 text-brand-700 shrink-0" aria-hidden="true" />
            <span>Entorno de demostración · Los cobros y boletos emitidos son de prueba.</span>
          </div>
          <span className="hidden sm:inline font-semibold text-brand-800">{contextTitle}</span>
        </div>

        <header className="md:hidden bg-white border-b border-surface-200 px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
            aria-expanded={mobileMenuOpen}
            className="inline-flex items-center gap-2 font-black text-brand-700 min-h-[40px]"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            <span>GoBuss · {user.role}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="text-xs font-bold text-danger-700 py-2 px-2.5 rounded-lg hover:bg-danger-50"
          >
            Cerrar sesión
          </button>
        </header>

        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-b border-surface-200 p-3">
            {renderNavLinks(() => setMobileMenuOpen(false))}
          </div>
        )}

        <main className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
