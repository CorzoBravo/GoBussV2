import { useState } from 'react';
import { MailWarning } from 'lucide-react';
import { toast } from 'sonner';
import { authClient } from '../services/api';
import { useAuth } from '../context/AuthProvider';

/** Aviso para pasajeros con correo sin verificar: no pueden reservar ni comprar hasta confirmarlo. */
export function VerifyEmailBanner() {
  const { user, refreshProfile } = useAuth();
  const [sending, setSending] = useState(false);

  if (!user || user.role !== 'USUARIO' || user.emailVerified !== false) return null;

  const resend = async () => {
    setSending(true);
    try {
      const { error } = await authClient.sendVerificationEmail({ email: user.email, callbackURL: '/dashboard' });
      if (error) {
        toast.error(error.message || 'No se pudo enviar el correo. Intenta más tarde.');
      } else {
        toast.success('Enviamos un nuevo enlace a tu correo');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="status"
      className="mb-4 rounded-lg border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-900 flex flex-col sm:flex-row sm:items-center gap-3"
    >
      <MailWarning className="w-5 h-5 shrink-0" aria-hidden="true" />
      <p className="flex-1">
        Verifica tu correo <strong>{user.email}</strong> para poder reservar y comprar boletos. Te enviamos un enlace al registrarte.
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={() => void resend()} disabled={sending} className="gb-btn-secondary text-xs">
          {sending ? 'Enviando...' : 'Reenviar enlace'}
        </button>
        <button type="button" onClick={() => void refreshProfile()} className="gb-btn-secondary text-xs">
          Ya verifiqué
        </button>
      </div>
    </div>
  );
}
