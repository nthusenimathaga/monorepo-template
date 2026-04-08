import crypto from 'node:crypto';
import { env } from '../config/env.js';

function getKey(): Buffer {
    const hex = env.encryption.tenantConnKey;
    if (!hex || hex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(hex)) {
        throw new Error('TENANT_CONN_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)');
    }
    return Buffer.from(hex, 'hex');
}

export function decrypt(encrypted: string, iv: string, tag: string): string {
    const key = getKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));

    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
}
