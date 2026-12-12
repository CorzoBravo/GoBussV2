import { useEffect, useMemo, useState } from 'react';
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
import { VerifyEmailBanner } from '../components/VerifyEmailBanner';

export const MainLayout = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [navFilter, setNavFilter] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const allNavItems = useMemo(() => {
    if (!user) return [];
    return [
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
  }, [user]);

  const showNavFilter = allNavItems.length > 5;

  const navItems = useMemo(() => {
    const q = navFilter.trim().toLowerCase();
    return q ? allNavItems.filter((item) => item.label.toLowerCase().includes(q)) : allNavItems;
  }, [allNavItems, navFilter]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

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
            className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors border-l-4 ${
              active
                ? 'bg-brand-50 text-brand-900 border-brand-600 font-semibold'
                : 'border-transparent text-surface-700 font-medium hover:bg-surface-100 hover:text-surface-900'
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
      <a
        href="#panel-contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-brand-700 focus:text-white focus:font-semibold"
      >
        Saltar al contenido principal
      </a>

      <aside className="w-64 shrink-0 bg-white border-r border-surface-200 hidden md:flex flex-col justify-between p-4">
        <div className="space-y-5">
          <div className="space-y-1 px-1">
            <Link to="/" className="inline-flex items-center gap-2.5 font-extrabold text-xl text-brand-700">
              <div className="w-8 h-8 rounded-lg bg-brand-600 text-white flex items-center justify-center shrink-0">
                <Bus className="w-4 h-4" aria-hidden="true" />
              </div>
              <span>GoBuss</span>
            </Link>
            <p className="text-xs font-medium text-surface-600 truncate">{contextTitle}</p>
          </div>

          {showNavFilter && (
            <div className="relative">
              <label htmlFor="sidebar-search" className="sr-only">
                Buscar módulo en el panel
              </label>
              <Search
                className="w-3.5 h-3.5 text-surface-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="sidebar-search"
                type="search"
                value={navFilter}
                onChange={(e) => setNavFilter(e.target.value)}
                placeholder="Buscar módulo..."
                className="gb-input pl-8 min-h-[38px] text-xs"
              />
            </div>
          )}

          {renderNavLinks()}
        </div>

        <div className="border-t border-surface-200 pt-4 space-y-3">
          <div className="px-2">
            <div className="text-xs font-semibold text-surface-900 truncate">{user.name}</div>
            <div className="text-xs text-surface-600 truncate">
              {user.role} · {user.username}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-semibold text-danger-700 hover:bg-danger-50 transition-colors"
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
            aria-controls="mobile-panel-nav"
            className="inline-flex items-center gap-2 font-bold text-brand-700 min-h-[40px]"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            <span>GoBuss · {user.role}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="text-xs font-semibold text-danger-700 py-2 px-2.5 rounded-lg hover:bg-danger-50 transition-colors"
          >
            Cerrar sesión
          </button>
        </header>

        {mobileMenuOpen && (
          <div id="mobile-panel-nav" className="md:hidden bg-white border-b border-surface-200 p-3">
            {renderNavLinks(() => setMobileMenuOpen(false))}
          </div>
        )}

        <main id="panel-contenido" tabIndex={-1} className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0">
          <VerifyEmailBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
};
