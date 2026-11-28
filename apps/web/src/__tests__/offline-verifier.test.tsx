import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { generateSigningKeyPair, signTicketPayload, verifyTicketToken } from '@gobuss/shared';
import { Landing } from '../pages/public/Landing';

describe('GoBuss v2 Web + Verificador Offline', () => {
  test('la landing pública permite buscar rutas sin iniciar sesión', () => {
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    );
    expect(screen.getByLabelText(/^Origen$/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Buscar viajes|Buscando/i })).toBeTruthy();
    expect(screen.getByText(/Boleto a prueba de falsificaciones/i)).toBeTruthy();
    expect(screen.getByText(/Sin asientos duplicados/i)).toBeTruthy();
  });

  test('el verificador compartido Ed25519 valida y detecta manipulación en entorno web', () => {
    const { privateKeyHex, publicKeyHex } = generateSigningKeyPair();
    const token = signTicketPayload(
      {
        v: 1,
        jti: 'web-jti-1',
        bid: 77,
        hid: 3,
        ruc: '9900000000001',
        ori: 'Quito',
        dst: 'Cuenca',
        fec: '2026-12-03',
        hor: '08:00',
        s: [5],
        ced: '9900000001',
        nom: 'Pasajero Web',
        exp: 1900000000,
      },
      privateKeyHex
    );

    const ok = verifyTicketToken(token, publicKeyHex, 1800000000);
    expect(ok.valid).toBe(true);

    const bad = verifyTicketToken(token.slice(0, -3) + 'AAA', publicKeyHex, 1800000000);
    expect(bad.valid).toBe(false);
  });
});
