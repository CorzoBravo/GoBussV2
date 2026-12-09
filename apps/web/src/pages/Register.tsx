import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Bus, Eye, EyeOff } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthProvider';

export const Register = () => {
  const [form, setForm] = useState({ cedula: '', nombres: '', email: '', celular: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [aceptaPoliticas, setAceptaPoliticas] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      await apiFetch('/registro/pasajero', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await refreshProfile();
      toast.success('Cuenta creada');
      navigate('/dashboard');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo completar el registro. Verifica tus datos.';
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
            <h1 className="text-2xl font-bold text-surface-900">Registro de pasajero</h1>
            <p className="text-sm text-surface-600">Compra tus boletos con pase QR verificable</p>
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

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="reg-cedula" className="gb-label">
                Cédula o documento de identidad
              </label>
              <input
                id="reg-cedula"
                name="cedula"
                type="text"
                inputMode="numeric"
                required
                minLength={10}
                maxLength={15}
                value={form.cedula}
                onChange={(e) => setForm({ ...form, cedula: e.target.value })}
                className="gb-input tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="reg-nombres" className="gb-label">
                Nombres completos
              </label>
              <input
                id="reg-nombres"
                name="nombres"
                type="text"
                autoComplete="name"
                required
                value={form.nombres}
                onChange={(e) => setForm({ ...form, nombres: e.target.value })}
                className="gb-input"
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="gb-label">
                Correo electrónico
              </label>
              <input
                id="reg-email"
                name="email"
                type="email"
                autoComplete="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="gb-input"
              />
            </div>

            <div>
              <label htmlFor="reg-celular" className="gb-label">
                Celular (opcional)
              </label>
              <input
                id="reg-celular"
                name="celular"
                type="tel"
                autoComplete="tel"
                value={form.celular}
                onChange={(e) => setForm({ ...form, celular: e.target.value })}
                className="gb-input tabular-nums"
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="gb-label">
                Contraseña
              </label>
              <span id="reg-password-hint" className="block text-xs text-surface-600 mb-1">
                Debe tener al menos 8 caracteres.
              </span>
              <div className="relative">
                <input
                  id="reg-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  aria-describedby="reg-password-hint"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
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

            <div className="flex items-start gap-2">
              <input
                id="reg-politicas"
                type="checkbox"
                required
                checked={aceptaPoliticas}
                onChange={(e) => setAceptaPoliticas(e.target.checked)}
                className="mt-1 h-4 w-4 shrink-0"
              />
              <label htmlFor="reg-politicas" className="text-xs text-surface-700">
                Acepto los{' '}
                <Link to="/terminos" target="_blank" className="font-semibold text-brand-700 underline">
                  Términos de uso
                </Link>{' '}
                y la{' '}
                <Link to="/privacidad" target="_blank" className="font-semibold text-brand-700 underline">
                  Política de privacidad
                </Link>
                , incluido el tratamiento de mi ubicación aproximada para prevención de fraude.
              </label>
            </div>

            <button type="submit" disabled={loading || !aceptaPoliticas} className="w-full gb-btn-primary">
              {loading ? 'Creando cuenta...' : 'Crear cuenta'}
            </button>
          </form>

          <div className="text-center text-sm text-surface-600">
            ¿Ya tienes cuenta?{' '}
            <Link to="/login" className="text-brand-700 font-semibold hover:underline">
              Inicia sesión
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
};
