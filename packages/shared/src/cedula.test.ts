import { describe, expect, test } from 'bun:test';
import { DocumentoIdentidadSchema, validarCedulaEcuatoriana } from './cedula';

describe('validarCedulaEcuatoriana', () => {
  test('acepta cédulas con dígito verificador correcto', () => {
    for (const c of ['1710000009', '1710000017', '1710000025', '0100000009']) {
      expect(validarCedulaEcuatoriana(c)).toBe(true);
    }
  });

  test('rechaza dígito verificador, provincia y tercer dígito inválidos', () => {
    expect(validarCedulaEcuatoriana('1710000008')).toBe(false);
    expect(validarCedulaEcuatoriana('9900000001')).toBe(false); // provincia 99
    expect(validarCedulaEcuatoriana('1760000009')).toBe(false); // tercer dígito 6
    expect(validarCedulaEcuatoriana('171000000')).toBe(false); // 9 dígitos
    expect(validarCedulaEcuatoriana('17100000091')).toBe(false); // 11 dígitos
    expect(validarCedulaEcuatoriana('17100000ab')).toBe(false);
  });
});

describe('DocumentoIdentidadSchema', () => {
  test('numérico exige cédula válida; alfanumérico se acepta como pasaporte', () => {
    expect(DocumentoIdentidadSchema.safeParse('1710000009').success).toBe(true);
    expect(DocumentoIdentidadSchema.safeParse('1710000008').success).toBe(false);
    expect(DocumentoIdentidadSchema.safeParse('AB12345678').success).toBe(true);
    expect(DocumentoIdentidadSchema.safeParse('AB-1234567').success).toBe(false);
  });
});
