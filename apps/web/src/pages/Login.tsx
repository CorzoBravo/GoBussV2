import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Bus, Eye, EyeOff, Lock, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { authClient, apiFetch } from '../services/api';
import { useAuth } from '../context/AuthProvider';

export const Login = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mustChange, setMustChange] = useState(false);
  const [nuevaClave, setNuevaClave] = useState('');
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const { error } = await authClient.signIn.username({ username: username.trim(), password });
      if (error) {
        const msg = error.message || 'Credenciales inválidas. Verifica tu usuario y contraseña.';
        setErrorMsg(msg);
        toast.error(msg);
        return;
      }
      const profile = await apiFetch<{ mustChangePassword?: boolean }>('/cuenta/perfil');
      if (profile.mustChangePassword) {
        setMustChange(true);
        toast.info('Por seguridad, cambia tu clave temporal antes de continuar');
        return;
      }
      await refreshProfile();
      toast.success('Sesión iniciada');
      navigate('/dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo iniciar sesión. Intenta nuevamente.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleChangeInitial = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      await apiFetch('/cuenta/cambiar-clave-inicial', {
        method: 'POST',
        body: JSON.stringify({ claveActual: password, nuevaClave }),
      });
      await refreshProfile();
      toast.success('Clave actualizada correctamente');
      navigate('/dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo actualizar la clave';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface-100 p-4">
      <div className="w-full max-w-md space-y-4">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-surface-700 hover:text-brand-700 transition-colors py-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Volver a buscar viajes
        </Link>

        <main className="bg-white rounded-2xl shadow-lg border border-surface-200 p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <Link
              to="/"
              aria-label="GoBuss, ir al inicio"
              className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-brand-600 text-white"
            >
              <Bus className="w-6 h-6" aria-hidden="true" />
            </Link>
            <h1 className="text-2xl font-bold text-surface-900">
              {mustChange ? 'Cambiar clave temporal' : 'Iniciar sesión'}
            </h1>
            <p className="text-sm text-surface-600">
              {mustChange
                ? 'Tu clave temporal de 24 h requiere renovación obligatoria (mín. 12 caracteres).'
                : 'Ingresa con tu cédula, RUC o usuario administrativo.'}
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-900 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mustChange ? (
            <form onSubmit={handleChangeInitial} className="space-y-4">
              <div>
                <label htmlFor="login-new-password" className="gb-label">
                  Nueva clave (mínimo 12 caracteres)
                </label>
                <div className="relative">
                  <input
                    id="login-new-password"
                    name="nuevaClave"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    minLength={12}
                    value={nuevaClave}
                    onChange={(e) => setNuevaClave(e.target.value)}
                    className="gb-input pr-11"
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-surface-600 hover:text-surface-900"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={loading} className="w-full gb-btn-primary">
                <Lock className="w-4 h-4" aria-hidden="true" />
                {loading ? 'Guardando...' : 'Confirmar nueva clave'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="login-username" className="gb-label">
                  Cédula / RUC / Usuario
                </label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ej. 1712345678"
                  className="gb-input"
                />
              </div>
              <div>
                <label htmlFor="login-password" className="gb-label">
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="gb-input pr-11"
                  />
                  <button
                    type="button"
                    aria-pressed={showPassword}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md text-surface-600 hover:text-surface-900"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <button type="submit" disabled={loading} className="w-full gb-btn-primary">
                <UserCheck className="w-4 h-4" aria-hidden="true" />
                {loading ? 'Ingresando...' : 'Entrar a GoBuss'}
              </button>
            </form>
          )}

          <div className="text-center text-sm">
            <Link to="/recuperar" className="text-brand-700 font-semibold hover:underline">
              ¿Olvidaste tu contraseña?
            </Link>
          </div>

          <div className="text-center text-sm text-surface-600">
            ¿Eres pasajero nuevo?{' '}
            <Link to="/register" className="text-brand-700 font-semibold hover:underline">
              Crea tu cuenta
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
};
