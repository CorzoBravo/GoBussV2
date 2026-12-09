import { Link } from 'react-router-dom';
import { ArrowLeft, Bus } from 'lucide-react';
import type { ReactNode } from 'react';

const CONTACTO = 'info@gobussec.com';
const ACTUALIZADO = '9 de diciembre de 2026';

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-bold text-surface-900">{titulo}</h2>
      <div className="space-y-2 text-sm text-surface-700 leading-relaxed">{children}</div>
    </section>
  );
}

function Lista({ items }: { items: string[] }) {
  return (
    <ul className="list-disc pl-5 space-y-1">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}

function Contacto() {
  return (
    <a href={`mailto:${CONTACTO}`} className="font-semibold text-brand-700 underline">
      {CONTACTO}
    </a>
  );
}

function Privacidad() {
  return (
    <>
      <Seccion titulo="1. Responsable del tratamiento">
        <p>
          GoBuss Ecuador (en adelante, «GoBuss») es la plataforma que trata tus datos personales conforme a la Ley
          Orgánica de Protección de Datos Personales del Ecuador (LOPDP). Contacto para cualquier consulta o ejercicio de
          derechos: <Contacto />.
        </p>
      </Seccion>

      <Seccion titulo="2. Datos que recopilamos">
        <Lista
          items={[
            'Identificación y contacto: nombres, número de cédula o documento, correo electrónico y celular (opcional).',
            'Cuenta: contraseña almacenada únicamente como hash, y datos de sesión.',
            'Boletos: viaje, asientos, monto, estado del boleto y registro de abordaje (fecha y hora de validación).',
            'Ubicación aproximada por IP (país, región, ciudad, zona horaria y proveedor de red) que la infraestructura de Cloudflare entrega con cada solicitud.',
            'Ubicación exacta (GPS) únicamente si tú la autorizas en tu navegador; puedes negarla sin perder acceso al servicio.',
            'Resultado de una evaluación automática de riesgo de la compra (puntaje, nivel y señales), que se conserva para compras de riesgo medio o alto.',
          ]}
        />
      </Seccion>

      <Seccion titulo="3. Para qué usamos tus datos">
        <Lista
          items={[
            'Crear tu cuenta, emitir boletos nominativos con código QR firmado y permitir su validación al abordar.',
            'Enviarte el boleto y mensajes del servicio por correo electrónico.',
            'Prevenir fraude y uso indebido, mediante la evaluación de riesgo de las compras. La evaluación solo sirve para auditoría por parte del administrador; no bloquea automáticamente tu compra.',
            'Personalizar tu pantalla de inicio (por ejemplo, clima y feriados cerca de tu ciudad).',
            'Generar reportes operativos para la cooperativa de transporte que emite tu boleto.',
          ]}
        />
        <p>La base de legitimación es la ejecución del contrato de transporte, tu consentimiento y el interés legítimo de seguridad.</p>
      </Seccion>

      <Seccion titulo="4. Con quién compartimos datos">
        <p>No vendemos tus datos. Los tratan, solo para prestar el servicio, estos proveedores:</p>
        <Lista
          items={[
            'Cloudflare: alojamiento de la aplicación, red de distribución y conexión a la base de datos.',
            'Supabase: base de datos PostgreSQL.',
            'Brevo: envío de correos electrónicos del servicio.',
            'Open-Meteo y Nager.Date: servicios públicos de clima y feriados; reciben únicamente coordenadas de una ciudad o un año, nunca tu identidad.',
            'La cooperativa que emite tu boleto: ve nombre, cédula y asientos de los pasajeros de sus propios viajes. El conductor ve esos datos solo para validar el abordaje.',
          ]}
        />
        <p>Algunos de estos proveedores pueden procesar datos fuera del Ecuador, con las garantías contractuales que ofrecen.</p>
      </Seccion>

      <Seccion titulo="5. Cookies y almacenamiento local">
        <p>
          Usamos una cookie de sesión estrictamente necesaria (httpOnly, no accesible desde scripts) para mantenerte
          autenticado; no usamos cookies de publicidad. La aplicación de abordaje de conductores guarda en el dispositivo
          una copia temporal de la lista de boletos para poder validar sin conexión. Cloudflare puede registrar métricas
          técnicas de rendimiento.
        </p>
      </Seccion>

      <Seccion titulo="6. Conservación">
        <p>
          Conservamos tus datos mientras tu cuenta esté activa y durante el tiempo necesario para cumplir obligaciones
          legales, resolver reclamos y mantener la trazabilidad de los boletos. Al solicitar la eliminación de tu cuenta,
          suprimimos o anonimizamos los datos que no estemos obligados a conservar.
        </p>
      </Seccion>

      <Seccion titulo="7. Tus derechos">
        <p>
          Puedes ejercer los derechos de acceso, rectificación, actualización, eliminación, oposición, portabilidad y a no
          ser objeto de decisiones basadas únicamente en tratamientos automatizados, escribiendo a <Contacto />. Responderemos
          dentro de los plazos de la LOPDP. También puedes acudir a la Superintendencia de Protección de Datos Personales.
        </p>
      </Seccion>

      <Seccion titulo="8. Seguridad">
        <p>
          Aplicamos conexión cifrada (HTTPS), contraseñas con hash, sesiones httpOnly, control de acceso por rol y
          cooperativa, límite de solicitudes y boletos con firma digital Ed25519. Ningún sistema es infalible; si ocurre una
          brecha que afecte tus datos, te lo comunicaremos conforme a la ley.
        </p>
      </Seccion>

      <Seccion titulo="9. Menores de edad">
        <p>El servicio está dirigido a personas mayores de 18 años. Los menores viajan bajo la responsabilidad de su representante legal.</p>
      </Seccion>

      <Seccion titulo="10. Cambios a esta política">
        <p>Publicaremos cualquier cambio en esta página con su fecha de actualización.</p>
      </Seccion>
    </>
  );
}

function Terminos() {
  return (
    <>
      <Seccion titulo="1. Naturaleza del servicio">
        <p>
          GoBuss es una plataforma de intermediación tecnológica que permite buscar horarios, reservar asientos y emitir
          boletos digitales de cooperativas de transporte interprovincial. El contrato de transporte se celebra entre el
          pasajero y la cooperativa que presta el servicio.
        </p>
      </Seccion>

      <Seccion titulo="2. Fase piloto y pagos simulados">
        <p>
          <strong>
            Durante la fase piloto, el pago es simulado: no se realiza ningún cobro real ni se debita dinero de tus medios
            de pago.
          </strong>{' '}
          Los boletos emitidos en esta fase tienen fines de demostración y validación del sistema, y no constituyen un
          pasaje comercial válido salvo confirmación expresa de la cooperativa emisora. Anunciaremos el paso a cobros
          reales y actualizaremos estos términos antes de activarlos.
        </p>
      </Seccion>

      <Seccion titulo="3. Cuenta de usuario">
        <Lista
          items={[
            'Debes proporcionar datos verdaderos; el boleto es nominativo y personal.',
            'Eres responsable de la confidencialidad de tu contraseña y de la actividad de tu cuenta.',
            'Podemos suspender cuentas que incumplan estos términos o se usen de forma fraudulenta.',
          ]}
        />
      </Seccion>

      <Seccion titulo="4. Reservas y compra">
        <Lista
          items={[
            'Las reservas temporales de asientos se mantienen 15 minutos y luego se liberan automáticamente.',
            'Puedes adquirir hasta 4 asientos por compra.',
            'El boleto incluye un código QR firmado digitalmente; la cooperativa lo valida al abordar y solo puede usarse una vez.',
            'Compartir o copiar el código QR es responsabilidad del titular: quien lo presente primero podrá abordar.',
          ]}
        />
      </Seccion>

      <Seccion titulo="5. Cancelaciones y reembolsos">
        <p>
          Puedes cancelar un boleto antes de la salida. Si faltan 24 horas o más para la salida, el reembolso es del 100 %
          del monto; con menos de 24 horas no hay reembolso. No se puede cancelar un viaje ya abordado ni uno cuya hora de
          salida ya pasó.
        </p>
      </Seccion>

      <Seccion titulo="6. Uso aceptable">
        <p>Queda prohibido intentar vulnerar la plataforma, falsificar boletos, automatizar compras masivas o acceder a datos de otros usuarios.</p>
      </Seccion>

      <Seccion titulo="7. Responsabilidad">
        <p>
          Los horarios, tarifas, unidades y la prestación del viaje son responsabilidad de cada cooperativa. GoBuss procura
          la disponibilidad continua de la plataforma, pero no garantiza un servicio ininterrumpido, especialmente durante
          la fase piloto.
        </p>
      </Seccion>

      <Seccion titulo="8. Datos personales">
        <p>
          El tratamiento de tus datos se rige por la{' '}
          <Link to="/privacidad" className="font-semibold text-brand-700 underline">
            Política de privacidad
          </Link>
          .
        </p>
      </Seccion>

      <Seccion titulo="9. Ley aplicable y contacto">
        <p>
          Estos términos se rigen por las leyes de la República del Ecuador. Para consultas o reclamos escribe a <Contacto />.
        </p>
      </Seccion>
    </>
  );
}

export function LegalPage({ tipo }: { tipo: 'privacidad' | 'terminos' }) {
  const esPrivacidad = tipo === 'privacidad';
  return (
    <div className="min-h-screen bg-surface-50">
      <header className="bg-white border-b border-surface-200">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 font-extrabold text-brand-700">
            <Bus className="w-5 h-5" aria-hidden="true" />
            GoBuss
          </Link>
          <Link to="/" className="inline-flex items-center gap-1 text-sm font-semibold text-surface-700 hover:text-brand-700">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Volver
          </Link>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-surface-900">
            {esPrivacidad ? 'Política de privacidad' : 'Términos de uso'}
          </h1>
          <p className="text-xs text-surface-600 mt-1">Última actualización: {ACTUALIZADO}</p>
        </div>
        {esPrivacidad ? <Privacidad /> : <Terminos />}
        <nav className="pt-4 border-t border-surface-200 text-sm font-semibold flex gap-4">
          <Link to={esPrivacidad ? '/terminos' : '/privacidad'} className="text-brand-700 hover:underline">
            {esPrivacidad ? 'Ver términos de uso' : 'Ver política de privacidad'}
          </Link>
        </nav>
      </main>
    </div>
  );
}
