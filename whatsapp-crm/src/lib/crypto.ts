import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// AES-256-GCM for secrets at rest (WhatsApp access tokens).
// Format: v1:<iv>:<tag>:<ciphertext>, base64url. The account id is bound in
// as additional authenticated data, so a ciphertext copied onto another
// account's row fails to decrypt.

const VERSION = "v1";
const KEY_PATTERN = /^[0-9a-fA-F]{64}$/;

export function loadKey(hex: string | undefined = process.env.ENCRYPTION_KEY): Buffer {
  if (!hex || !KEY_PATTERN.test(hex)) {
    throw new Error("ENCRYPTION_KEY must be 64 hex characters. Generate one with: openssl rand -hex 32");
  }
  return Buffer.from(hex, "hex");
}

export function encryptSecret(plaintext: string, aad: string, key: Buffer = loadKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ciphertext].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(":");
}

export function decryptSecret(payload: string, aad: string, key: Buffer = loadKey()): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== VERSION) throw new Error("Unrecognised secret format");
  const [, iv, tag, ciphertext] = parts.map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
