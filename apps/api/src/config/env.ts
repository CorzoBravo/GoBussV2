import { derivePublicKeyHex, generateSigningKeyPair } from '@gobuss/shared';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  redisUrl?: string;
  betterAuthSecret: string;
  betterAuthUrl: string;
  corsOrigins: string[];
  ed25519PrivateKey: string;
  ed25519PublicKey: string;
  /** Clave AES-256 (64 hex) para cifrar datos personales en reposo; opcional. */
  dataEncryptionKey?: string;
  brevoApiKey: string;
  brevoSenderEmail: string;
  brevoSenderName: string;
  bootstrapAdmin: boolean;
  adminPassword: string;
  adminAllowedEmails: string[];
  cfAccessTeamDomain?: string;
  cfAccessAud?: string;
  googleWalletIssuerId?: string;
  googleWalletClientEmail?: string;
  googleWalletPrivateKey?: string;
  applePassTypeId?: string;
  appleTeamId?: string;
  appleOrgName: string;
}

export interface LoadConfigOptions {
  requirePersistentSigningKey?: boolean;
}

export function loadConfig(
  env: Record<string, string | undefined> = process.env,
  options: LoadConfigOptions = {}
): AppConfig {
  const isTest = env.NODE_ENV === 'test' || env.BUN_ENV === 'test';
  const betterAuthSecret =
    env.BETTER_AUTH_SECRET ||
    (isTest ? 'test-only-better-auth-secret-minimum-32-chars!!' : '');

  if (!betterAuthSecret || betterAuthSecret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET debe definirse con al menos 32 caracteres');
  }

  const { ED25519_PRIVATE_KEY: configuredPrivate, ED25519_PUBLIC_KEY: configuredPublic } = env;
  if (options.requirePersistentSigningKey && !configuredPrivate) {
    throw new Error('ED25519_PRIVATE_KEY debe definirse en producción para emitir boletos verificables');
  }

  const edPair = configuredPrivate
    ? {
        privateKeyHex: configuredPrivate,
        publicKeyHex: configuredPublic || derivePublicKeyHex(configuredPrivate),
      }
    : generateSigningKeyPair();

  if (!configuredPrivate && !isTest) {
    console.warn(
      '[GoBuss] ED25519_PRIVATE_KEY no configurada: se generó un par efímero para esta sesión. Configúrala en .env para persistir firmas entre reinicios.'
    );
  }

  const corsRaw = env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000,http://127.0.0.1:58081';
  const adminAllowedEmails = (env.ADMIN_ALLOWED_EMAILS || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return {
    port: Number(env.PORT || 3000),
    databaseUrl: env.DATABASE_URL || 'pglite://./.data/pgdata',
    redisUrl: env.REDIS_URL || undefined,
    betterAuthSecret,
    betterAuthUrl: env.BETTER_AUTH_URL || 'http://localhost:3000',
    corsOrigins: corsRaw.split(',').map((s) => s.trim()).filter(Boolean),
    ed25519PrivateKey: edPair.privateKeyHex,
    ed25519PublicKey: edPair.publicKeyHex,
    brevoApiKey: env.BREVO_API_KEY || '',
    brevoSenderEmail: env.BREVO_SENDER_EMAIL || 'info@gobuss.com',
    brevoSenderName: env.BREVO_SENDER_NAME || 'GoBuss',
    bootstrapAdmin: env.GOBUSS_BOOTSTRAP_ADMIN === 'true',
    adminPassword: env.GOBUSS_ADMIN_PASSWORD || '',
    adminAllowedEmails,
    dataEncryptionKey: env.DATA_ENCRYPTION_KEY?.trim() || undefined,
    cfAccessTeamDomain: env.CF_ACCESS_TEAM_DOMAIN?.trim() || undefined,
    cfAccessAud: env.CF_ACCESS_AUD?.trim() || undefined,
    googleWalletIssuerId: env.GOOGLE_WALLET_ISSUER_ID || undefined,
    googleWalletClientEmail: env.GOOGLE_WALLET_CLIENT_EMAIL || undefined,
    googleWalletPrivateKey: env.GOOGLE_WALLET_PRIVATE_KEY || undefined,
    applePassTypeId: env.APPLE_PASS_TYPE_ID || undefined,
    appleTeamId: env.APPLE_TEAM_ID || undefined,
    appleOrgName: env.APPLE_ORG_NAME || 'GoBuss Transporte',
  };
}
