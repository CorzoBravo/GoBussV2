import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Bus, CheckCircle2 } from 'lucide-react';
import { authClient } from '../services/api';

function Shell({ titulo, subtitulo, children }: { titulo: string; subtitulo: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface-100 p-4">
      <div className="w-full max-w-md space-y-4">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-surface-700 hover:text-brand-700 transition-colors py-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Volver a iniciar sesión
        </Link>
        <main className="bg-white rounded-2xl shadow-lg border border-surface-200 p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-brand-600 text-white">
              <Bus className="w-6 h-6" aria-hidden="true" />
            </span>
            <h1 className="text-2xl font-bold text-surface-900">{titulo}</h1>
            <p className="text-sm text-surface-600">{subtitulo}</p>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-danger-200 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-900 flex items-start gap-2"
    >
      <AlertTriangle className="w-4 h-4 text-danger-600 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

/** Paso 1: el usuario pide el enlace. La respuesta es siempre la misma exista o no el correo. */
export function OlvideClave() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    const { error } = await authClient.requestPasswordReset({
      email: email.trim(),
      redirectTo: `${window.location.origin}/restablecer`,
    });
    setLoading(false);
    if (error?.status === 429) {
      setErrorMsg('Ya enviamos varios correos a esta dirección. Intenta de nuevo en una hora.');
      return;
    }
    setSent(true);
  };

  return (
    <Shell titulo="Recuperar contraseña" subtitulo="Te enviaremos un enlace al correo con el que te registraste.">
      {sent ? (
        <div role="status" className="rounded-lg border border-success-200 bg-success-50 p-4 text-sm text-success-900 flex gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <p>
            Si <strong>{email}</strong> está registrado, recibirás un enlace para restablecer tu contraseña. Vence en 1 hora. Revisa también tu carpeta de spam.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {errorMsg && <ErrorBox message={errorMsg} />}
          <div>
            <label htmlFor="rec-email" className="gb-label">
              Correo electrónico
            </label>
            <input
              id="rec-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="gb-input"
            />
          </div>
          <button type="submit" disabled={loading} className="w-full gb-btn-primary">
            {loading ? 'Enviando...' : 'Enviar enlace'}
          </button>
          <p className="text-xs text-surface-600">
            Las cuentas de conductores y cooperativas no usan este método: solicita una clave temporal a tu cooperativa.
          </p>
        </form>
      )}
    </Shell>
  );
}

/** Paso 2: llega desde el correo con ?token=... */
export function RestablecerClave() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token');
  const invalidLink = params.get('error') === 'INVALID_TOKEN' || !token;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password !== confirm) {
      setErrorMsg('Las contraseñas no coinciden.');
      return;
    }
    setLoading(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token: token! });
    setLoading(false);
    if (error) {
      setErrorMsg(
        error.code === 'INVALID_TOKEN'
          ? 'El enlace venció o ya fue usado. Solicita uno nuevo.'
          : error.message || 'No se pudo restablecer la contraseña.'
      );
      return;
    }
    setDone(true);
    setTimeout(() => navigate('/login'), 2500);
  };

  if (invalidLink) {
    return (
      <Shell titulo="Enlace no válido" subtitulo="El enlace venció, ya fue usado o está incompleto.">
        <Link to="/recuperar" className="w-full gb-btn-primary inline-flex justify-center">
          Solicitar un enlace nuevo
        </Link>
      </Shell>
    );
  }

  return (
    <Shell titulo="Nueva contraseña" subtitulo="Elige una contraseña de al menos 8 caracteres.">
      {done ? (
        <div role="status" className="rounded-lg border border-success-200 bg-success-50 p-4 text-sm text-success-900 flex gap-2">
          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
          <p>Contraseña actualizada. Te llevamos a iniciar sesión...</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {errorMsg && <ErrorBox message={errorMsg} />}
          <div>
            <label htmlFor="rst-pass" className="gb-label">
              Nueva contraseña
            </label>
            <input
              id="rst-pass"
              type="password"
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="gb-input"
            />
          </div>
          <div>
            <label htmlFor="rst-confirm" className="gb-label">
              Repite la contraseña
            </label>
            <input
              id="rst-confirm"
              type="password"
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="gb-input"
            />
          </div>
          <button type="submit" disabled={loading} className="w-full gb-btn-primary">
            {loading ? 'Guardando...' : 'Guardar contraseña'}
          </button>
        </form>
      )}
    </Shell>
  );
}
