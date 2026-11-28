import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bus, Lock, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { authClient, apiFetch } from '../services/api';
import { useAuth } from '../context/AuthProvider';

export const Login = () => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [mustChange, setMustChange] = useState(false);
  const [nuevaClave, setNuevaClave] = useState('');
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await authClient.signIn.username({ username: username.trim(), password });
      if (error) {
        toast.error(error.message || 'Credenciales inválidas');
        return;
      }
      const profile = await apiFetch<{ mustChangePassword?: boolean }>('/cuenta/perfil');
      if (profile.mustChangePassword) {
        setMustChange(true);
        toast.info('Por seguridad, cambia tu clave temporal antes de continuar');
        return;
      }
      await refreshProfile();
      toast.success('Bienvenido a GoBuss');
      navigate('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
    } finally {
      setLoading(false);
    }
  };

  const handleChangeInitial = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await apiFetch('/cuenta/cambiar-clave-inicial', {
        method: 'POST',
        body: JSON.stringify({ claveActual: password, nuevaClave }),
      });
      await refreshProfile();
      toast.success('Clave actualizada correctamente');
      navigate('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo actualizar la clave');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-100 p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-lg border border-surface-200 p-8 space-y-6">
        <div className="text-center space-y-2">
          <Link to="/" className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-brand-600 text-white">
            <Bus className="w-6 h-6" />
          </Link>
          <h1 className="text-2xl font-black text-surface-900">
            {mustChange ? 'Cambiar clave temporal' : 'Iniciar sesión'}
          </h1>
          <p className="text-sm text-surface-600">
            {mustChange
              ? 'Tu clave temporal de 24 h requiere renovación obligatoria (mín. 12 caracteres).'
              : 'Ingresa con tu cédula, RUC o usuario administrativo'}
          </p>
        </div>

        {mustChange ? (
          <form onSubmit={handleChangeInitial} className="space-y-4">
            <div>
              <label htmlFor="login-new-password" className="block text-xs font-bold text-surface-700 uppercase mb-1">
                Nueva clave (mín. 12 caracteres)
              </label>
              <input
                id="login-new-password"
                type="password"
                required
                minLength={12}
                value={nuevaClave}
                onChange={(e) => setNuevaClave(e.target.value)}
                className="w-full rounded-xl border border-surface-300 px-3.5 py-2.5 text-sm text-surface-900"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              {loading ? 'Guardando...' : 'Confirmar nueva clave'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-xs font-bold text-surface-700 uppercase mb-1">
                Cédula / RUC / Usuario
              </label>
              <input
                id="login-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ingresa tu cédula, RUC o usuario"
                className="w-full rounded-xl border border-surface-300 px-3.5 py-2.5 text-sm text-surface-900"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-bold text-surface-700 uppercase mb-1">
                Contraseña
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-surface-300 px-3.5 py-2.5 text-sm text-surface-900"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <UserCheck className="w-4 h-4" aria-hidden="true" />
              {loading ? 'Ingresando...' : 'Entrar'}
            </button>
          </form>
        )}

        <div className="text-center text-sm text-surface-600">
          ¿Eres pasajero nuevo?{' '}
          <Link to="/register" className="text-brand-700 font-semibold hover:underline">
            Crea tu cuenta
          </Link>
        </div>
      </div>
    </div>
  );
};
