const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const IPV6 = /^[0-9a-fA-F:]+$/;

function isValidIp(value: string): boolean {
  return IPV4.test(value) || (value.includes(':') && IPV6.test(value));
}

/** Direcciones de la red del proxy (loopback, RFC1918, IPv6 local): solo ellas pueden fijar la IP del cliente. */
export function isTrustedProxyAddress(addr: string): boolean {
  const a = addr.replace(/^::ffff:/i, '');
  if (a === '::1' || /^f[cd][0-9a-f]{2}:/i.test(a) || /^fe80:/i.test(a)) return true;
  if (!IPV4.test(a)) return false;
  const [o1, o2] = a.split('.').map(Number);
  return o1 === 127 || o1 === 10 || (o1 === 172 && o2 >= 16 && o2 <= 31) || (o1 === 192 && o2 === 168);
}

/**
 * IP del cliente para Bun/Docker. Solo se confía en `X-Real-IP` (que nginx fija con $remote_addr)
 * cuando la conexión TCP viene de un proxy de red privada; así un cliente que llega directo
 * no puede falsear su IP. `X-Forwarded-For` se ignora: el cliente puede enviarlo.
 */
export function resolveBunClientIp(socketAddress: string | undefined, headers: Headers): string {
  if (!socketAddress) return 'local';
  if (isTrustedProxyAddress(socketAddress)) {
    const real = headers.get('x-real-ip')?.trim();
    if (real && isValidIp(real)) return real;
  }
  return socketAddress;
}

/** IP del cliente en Cloudflare Workers: `CF-Connecting-IP` lo fija el borde y reemplaza lo que envíe el cliente. */
export function resolveCloudflareClientIp(headers: Headers): string {
  const ip = headers.get('cf-connecting-ip')?.trim();
  return ip && isValidIp(ip) ? ip : 'local';
}
