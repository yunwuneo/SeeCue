/**
 * Pure JS `.newmeet` client-side encryption (`NME1` format) via Web Crypto API.
 * Zero `node:*` imports — safe for Node.js >= 22.5 and Android/iOS WebViews.
 *
 * Binary layout (40-byte Big-Endian header + AES-256-GCM ciphertext & 16B tag):
 *   [0..4)   magic: "NME1" (0x4E 0x4D 0x45 0x31)
 *   [4]      version: 0x01
 *   [5]      kdfId: 0x01 (PBKDF2-HMAC-SHA256)
 *   [6]      cipherId: 0x01 (AES-256-GCM)
 *   [7]      flags: 0x00
 *   [8..12)  iterations: uint32 BE (default 310_000, decrypt allows [100_000, 2_000_000])
 *   [12..28) salt: 16 bytes random
 *   [28..40) iv: 12 bytes random
 *   [40..)   ciphertext || 16-byte GCM authentication tag
 *
 * The entire 40-byte header is authenticated as AES-GCM Additional Authenticated Data (AAD).
 */

import { BackupError } from "./schema";

export const NME1_MAGIC = new Uint8Array([0x4e, 0x4d, 0x45, 0x31]); // "NME1"
export const NME1_VERSION = 0x01;
export const NME1_KDF_PBKDF2_SHA256 = 0x01;
export const NME1_CIPHER_AES_256_GCM = 0x01;
export const NME1_FLAGS_NONE = 0x00;
export const NME1_HEADER_BYTES = 40;
export const NME1_SALT_BYTES = 16;
export const NME1_IV_BYTES = 12;
export const NME1_TAG_BYTES = 16;
export const NME1_DEFAULT_ITERATIONS = 310_000;
export const NME1_MIN_ITERATIONS = 100_000;
export const NME1_MAX_ITERATIONS = 2_000_000;

export const BACKUP_PASSWORD_MIN_LEN = 4;
export const BACKUP_PASSWORD_MAX_LEN = 128;

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupError(
      500,
      "当前运行环境缺少 Web Crypto 加密支持",
      "unsupported_encryption"
    );
  }
  return subtle;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function validateBackupPasswordForEncrypt(password: string): string {
  if (typeof password !== "string") {
    throw new BackupError(400, "备份密码格式无效", "invalid_password");
  }
  if (password.trim().length === 0) {
    throw new BackupError(400, "备份密码不能全是空格", "invalid_password");
  }
  if (
    password.length < BACKUP_PASSWORD_MIN_LEN ||
    password.length > BACKUP_PASSWORD_MAX_LEN
  ) {
    throw new BackupError(
      400,
      `备份密码长度需在 ${BACKUP_PASSWORD_MIN_LEN}–${BACKUP_PASSWORD_MAX_LEN} 个字符之间`,
      "invalid_password"
    );
  }
  return password;
}

export function isEncryptedBackupBytes(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < NME1_MAGIC.byteLength) return false;
  return (
    bytes[0] === NME1_MAGIC[0] &&
    bytes[1] === NME1_MAGIC[1] &&
    bytes[2] === NME1_MAGIC[2] &&
    bytes[3] === NME1_MAGIC[3]
  );
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: "encrypt" | "decrypt"
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: toArrayBuffer(salt),
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    [usage]
  );
}

export async function encryptBackupBytes(
  zipBytes: Uint8Array,
  password: string,
  iterations: number = NME1_DEFAULT_ITERATIONS
): Promise<Uint8Array> {
  validateBackupPasswordForEncrypt(password);
  const subtle = getSubtleCrypto();

  const header = new Uint8Array(NME1_HEADER_BYTES);
  header.set(NME1_MAGIC, 0);
  header[4] = NME1_VERSION;
  header[5] = NME1_KDF_PBKDF2_SHA256;
  header[6] = NME1_CIPHER_AES_256_GCM;
  header[7] = NME1_FLAGS_NONE;
  const view = new DataView(header.buffer);
  view.setUint32(8, iterations, false); // big-endian

  const salt = header.subarray(12, 28);
  const iv = header.subarray(28, 40);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt, iterations, "encrypt");
  const encryptedBuf = await subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(header),
      tagLength: 128,
    },
    key,
    toArrayBuffer(zipBytes)
  );

  const out = new Uint8Array(NME1_HEADER_BYTES + encryptedBuf.byteLength);
  out.set(header, 0);
  out.set(new Uint8Array(encryptedBuf), NME1_HEADER_BYTES);
  return out;
}

export async function decryptBackupBytes(
  encryptedBytes: Uint8Array,
  password: string | undefined | null
): Promise<Uint8Array> {
  if (!isEncryptedBackupBytes(encryptedBytes)) {
    throw new BackupError(400, "文件不是 NME1 加密备份包", "invalid_archive");
  }
  if (!password || password.length === 0) {
    throw new BackupError(
      401,
      "此数据包已加密，请输入备份密码",
      "password_required"
    );
  }
  if (encryptedBytes.byteLength < NME1_HEADER_BYTES + NME1_TAG_BYTES) {
    throw new BackupError(
      401,
      "密码不正确或文件已损坏",
      "invalid_password"
    );
  }

  const header = encryptedBytes.subarray(0, NME1_HEADER_BYTES);
  const version = header[4]!;
  const kdfId = header[5]!;
  const cipherId = header[6]!;
  const flags = header[7]!;

  if (
    version !== NME1_VERSION ||
    kdfId !== NME1_KDF_PBKDF2_SHA256 ||
    cipherId !== NME1_CIPHER_AES_256_GCM ||
    flags !== NME1_FLAGS_NONE
  ) {
    throw new BackupError(
      400,
      "不支持此加密备份格式版本，请升级应用后重试",
      "unsupported_encryption"
    );
  }

  const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const iterations = view.getUint32(8, false);
  if (iterations < NME1_MIN_ITERATIONS || iterations > NME1_MAX_ITERATIONS) {
    throw new BackupError(
      400,
      "加密参数超出安全范围或文件已损坏",
      "unsupported_encryption"
    );
  }

  const salt = header.subarray(12, 28);
  const iv = header.subarray(28, 40);
  const ciphertext = encryptedBytes.subarray(NME1_HEADER_BYTES);

  const subtle = getSubtleCrypto();
  const key = await deriveAesKey(password, salt, iterations, "decrypt");
  try {
    const plainBuf = await subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(header),
        tagLength: 128,
      },
      key,
      toArrayBuffer(ciphertext)
    );
    return new Uint8Array(plainBuf);
  } catch {
    throw new BackupError(401, "密码不正确或文件已损坏", "invalid_password");
  }
}
