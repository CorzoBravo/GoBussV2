import { generateSigningKeyPair } from '@gobuss/shared';

const { privateKeyHex, publicKeyHex } = generateSigningKeyPair();
console.log('ED25519_PRIVATE_KEY=' + privateKeyHex);
console.log('ED25519_PUBLIC_KEY=' + publicKeyHex);
console.log('DATA_ENCRYPTION_KEY=' + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'));
