import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bus } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '../services/api';
import { useAuth } from '../context/AuthProvider';

export const Register = () => {
  const [form, setForm] = useState({ cedula: '', nombres: '', email: '', celular: '', password: '' });
  const [loading, setLoading] = useState(false);
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await apiFetch('/registro/pasajero', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await refreshProfile();
      toast.success('Cuenta creada exitosamente');
      navigate('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al registrarse');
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
          <h1 className="text-2xl font-black text-surface-900">Registro de Pasajero</h1>
          <p className="text-sm text-surface-500">Compra tus boletos con QR verificable</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-surface-600 uppercase mb-1">Cédula</label>
            <input
              required
              minLength={10}
              maxLength={15}
              value={form.cedula}
              onChange={(e) => setForm({ ...form, cedula: e.target.value })}
              className="w-full rounded-xl border border-surface-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-600 uppercase mb-1">Nombres Completos</label>
            <input
              required
              value={form.nombres}
              onChange={(e) => setForm({ ...form, nombres: e.target.value })}
              className="w-full rounded-xl border border-surface-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-600 uppercase mb-1">Correo Electrónico</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full rounded-xl border border-surface-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-600 uppercase mb-1">Celular (opcional)</label>
            <input
              value={form.celular}
              onChange={(e) => setForm({ ...form, celular: e.target.value })}
              className="w-full rounded-xl border border-surface-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-surface-600 uppercase mb-1">Contraseña (mín. 8 caracteres)</label>
            <input
              type="password"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full rounded-xl border border-surface-300 px-3.5 py-2 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm"
          >
            {loading ? 'Creando cuenta...' : 'Registrarme'}
          </button>
        </form>

        <div className="text-center text-sm text-surface-500">
          ¿Ya tienes cuenta?{' '}
          <Link to="/login" className="text-brand-600 font-semibold hover:underline">
            Inicia sesión
          </Link>
        </div>
      </div>
    </div>
  );
};
