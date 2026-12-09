import { z } from 'zod';

/**
 * Valida una cédula ecuatoriana de 10 dígitos:
 * provincia (01-24 o 30), tercer dígito < 6 y dígito verificador módulo 10.
 */
export function validarCedulaEcuatoriana(valor: string): boolean {
  if (!/^\d{10}$/.test(valor)) return false;
  const provincia = Number(valor.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false;
  if (Number(valor[2]) > 5) return false;

  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let v = Number(valor[i]) * (i % 2 === 0 ? 2 : 1);
    if (v > 9) v -= 9;
    suma += v;
  }
  const verificador = (10 - (suma % 10)) % 10;
  return verificador === Number(valor[9]);
}

/**
 * Documento de identidad: solo dígitos => debe ser una cédula ecuatoriana válida;
 * con letras => se acepta como pasaporte/documento extranjero alfanumérico.
 */
export const DocumentoIdentidadSchema = z
  .string()
  .trim()
  .min(10, 'Mínimo 10 caracteres')
  .max(15)
  .refine(
    (v) => (/^\d+$/.test(v) ? validarCedulaEcuatoriana(v) : /^[A-Za-z0-9]+$/.test(v)),
    'Cédula inválida: revisa los 10 dígitos (o ingresa un pasaporte alfanumérico)'
  );
