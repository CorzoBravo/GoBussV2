import { generateSigningKeyPair } from '@gobuss/shared';

const { privateKeyHex, publicKeyHex } = generateSigningKeyPair();
console.log('ED25519_PRIVATE_KEY=' + privateKeyHex);
console.log('ED25519_PUBLIC_KEY=' + publicKeyHex);
