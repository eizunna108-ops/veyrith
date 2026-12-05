import crypto from 'node:crypto';
import argon2 from 'argon2';
import { ulid } from 'ulidx';

export function generateVeyrithId(): string {
  return `vey_${ulid()}`;
}

export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hashIpAddress(ip: string | undefined, secret: string): string | null {
  if (ip === undefined || ip.trim().length === 0) return null;
  return crypto.createHmac('sha256', secret).update(ip.trim(), 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function hashPasswordArgon2id(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });
}

export async function verifyPasswordArgon2id(hash: string, plain: string): Promise<boolean> {
  return argon2.verify(hash, plain);
}
