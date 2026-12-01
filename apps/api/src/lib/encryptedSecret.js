import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function readKey(key) {
  if (typeof key !== 'string' || !/^[a-f\d]{64}$/i.test(key)) {
    throw new TypeError('The SMTP settings encryption key must be 32 bytes encoded as hexadecimal.');
  }
  return Buffer.from(key, 'hex');
}

export function encryptSecret(value, key) {
  const initializationVector = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', readKey(key), initializationVector);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [
    initializationVector.toString('hex'),
    cipher.getAuthTag().toString('hex'),
    ciphertext.toString('hex')
  ].join(':');
}

export function decryptSecret(value, key) {
  const [initializationVectorHex, authTagHex, ciphertextHex, ...extra] = value.split(':');
  if (extra.length
    || !/^[a-f\d]{24}$/i.test(initializationVectorHex ?? '')
    || !/^[a-f\d]{32}$/i.test(authTagHex ?? '')
    || !/^(?:[a-f\d]{2})*$/i.test(ciphertextHex ?? '')) {
    throw new TypeError('The encrypted SMTP secret is invalid.');
  }
  const decipher = createDecipheriv('aes-256-gcm', readKey(key), Buffer.from(initializationVectorHex, 'hex'));
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextHex, 'hex')),
    decipher.final()
  ]).toString('utf8');
}
