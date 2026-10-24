import { base64url } from "./crypto.ts";
import type { Env } from "./env.ts";
import { HttpError } from "./http.ts";

const encoder = new TextEncoder();

export type DeliveryTokenContext = {
  publicationId: string;
  diagramId: string;
};

export type DeliveryTokenEnvelope = {
  version: number;
  iv: string;
  ciphertext: string;
};

export type DeliveryKeyring = {
  activeVersion: number;
  keys: ReadonlyMap<number, CryptoKey>;
};

const CONFIG_ERROR = "Managed public publishing is not configured.";
const TOKEN_ERROR = "Publication URL is unavailable. Reissue it.";

const IV_BYTES = 12;
const IV_CHARS = 16;
const KEY_BYTES = 32;
const KEY_CHARS = 43;
const CIPHERTEXT_BYTES = 59;
const CIPHERTEXT_CHARS = 79;
const TOKEN_BYTES = 32;
const TOKEN_CHARS = 43;
const MAX_CONTEXT_CHARS = 128;
const MAX_KEYS = 8;
const MAX_JSON_CHARS = 4096;
const MAX_VERSION = 999;

function throwConfig(): never {
  throw new HttpError(503, CONFIG_ERROR);
}

function throwToken(): never {
  throw new HttpError(503, TOKEN_ERROR);
}

function canonicalDecimalVersion(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,2}$/.test(value)) return undefined;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > MAX_VERSION) return undefined;
  return number;
}

function decodeCanonicalBase64Url(value: unknown, expectedChars: number, expectedBytes: number): Uint8Array {
  if (typeof value !== "string" || value.length !== expectedChars) throwToken();
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throwToken();
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    throwToken();
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.length !== expectedBytes) throwToken();
  if (base64url(bytes) !== value) throwToken();
  return bytes;
}

function validateContext(value: unknown): DeliveryTokenContext {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throwToken();
  const record = value as { publicationId?: unknown; diagramId?: unknown };
  const publicationId = record.publicationId;
  const diagramId = record.diagramId;
  if (typeof publicationId !== "string" || typeof diagramId !== "string") throwToken();
  for (const item of [publicationId, diagramId]) {
    if (item.length === 0 || item.length > MAX_CONTEXT_CHARS) throwToken();
    if (/[\x00-\x1f\x7f-\x9f]/.test(item)) throwToken();
  }
  return { publicationId, diagramId };
}

function validateToken(value: unknown): void {
  decodeCanonicalBase64Url(value, TOKEN_CHARS, TOKEN_BYTES);
}

function validateEnvelope(value: unknown, keyring: DeliveryKeyring): DeliveryTokenEnvelope {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throwToken();
  const record = value as { version?: unknown; iv?: unknown; ciphertext?: unknown };
  const keys = Object.keys(record);
  if (keys.length !== 3 || !keys.includes("version") || !keys.includes("iv") || !keys.includes("ciphertext")) throwToken();
  const version = record.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1 || version > MAX_VERSION) throwToken();
  if (!keyring.keys.has(version)) throwToken();
  decodeCanonicalBase64Url(record.iv, IV_CHARS, IV_BYTES);
  decodeCanonicalBase64Url(record.ciphertext, CIPHERTEXT_CHARS, CIPHERTEXT_BYTES);
  return { version, iv: record.iv as string, ciphertext: record.ciphertext as string };
}

export async function readDeliveryKeyring(
  env: Pick<Env, "DELIVERY_TOKEN_KEYS" | "DELIVERY_TOKEN_KEY_VERSION">,
): Promise<DeliveryKeyring> {
  try {
    const rawKeys = env.DELIVERY_TOKEN_KEYS;
    const rawVersion = env.DELIVERY_TOKEN_KEY_VERSION;
    if (typeof rawKeys !== "string" || rawKeys.length === 0 || rawKeys.length > MAX_JSON_CHARS) throwConfig();
    if (typeof rawVersion !== "string" || rawVersion.length === 0) throwConfig();

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawKeys);
    } catch {
      throwConfig();
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throwConfig();
    const record = parsed as Record<string, unknown>;
    const entries = Object.keys(record);
    if (entries.length === 0 || entries.length > MAX_KEYS) throwConfig();

    const activeVersion = canonicalDecimalVersion(rawVersion);
    if (activeVersion === undefined) throwConfig();

    const keys = new Map<number, CryptoKey>();
    for (const versionText of entries) {
      const version = canonicalDecimalVersion(versionText);
      if (version === undefined) throwConfig();
      const keyBytes = decodeConfigKey(record[versionText]);
      if (keyBytes === null) throwConfig();
      const cryptoKey = await crypto.subtle.importKey(
        "raw",
        keyBytes,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
      keys.set(version, cryptoKey);
    }
    if (!keys.has(activeVersion)) throwConfig();

    return { activeVersion, keys };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throwConfig();
  }
}

function decodeConfigKey(value: unknown): Uint8Array | null {
  if (typeof value !== "string") return null;
  if (value.length !== KEY_CHARS) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded.replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  if (bytes.length !== KEY_BYTES) return null;
  if (base64url(bytes) !== value) return null;
  return bytes;
}

export async function encryptDeliveryToken(
  keyring: DeliveryKeyring,
  token: unknown,
  context: unknown,
): Promise<DeliveryTokenEnvelope> {
  try {
    validateToken(token);
    const validContext = validateContext(context);
    const key = keyring.keys.get(keyring.activeVersion);
    if (!key) throwToken();

    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const aadText = JSON.stringify([
      "dg-delivery-token",
      1,
      keyring.activeVersion,
      validContext.publicationId,
      validContext.diagramId,
    ]);
    const aad = encoder.encode(aadText);
    const ciphertextBuffer = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, tagLength: 128, additionalData: aad },
      key,
      encoder.encode(token as string),
    );
    const ciphertext = base64url(ciphertextBuffer);
    return {
      version: keyring.activeVersion,
      iv: base64url(iv),
      ciphertext,
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throwToken();
  }
}

export async function decryptDeliveryToken(
  keyring: DeliveryKeyring,
  envelope: unknown,
  context: unknown,
): Promise<string> {
  try {
    const validContext = validateContext(context);
    const validEnvelope = validateEnvelope(envelope, keyring);
    const key = keyring.keys.get(validEnvelope.version);
    if (!key) throwToken();

    const iv = decodeCanonicalBase64Url(validEnvelope.iv, IV_CHARS, IV_BYTES);
    const ciphertext = decodeCanonicalBase64Url(validEnvelope.ciphertext, CIPHERTEXT_CHARS, CIPHERTEXT_BYTES);
    const aadText = JSON.stringify([
      "dg-delivery-token",
      1,
      validEnvelope.version,
      validContext.publicationId,
      validContext.diagramId,
    ]);
    const aad = encoder.encode(aadText);
    let plaintextBuffer: ArrayBuffer;
    try {
      plaintextBuffer = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv, tagLength: 128, additionalData: aad },
        key,
        ciphertext,
      );
    } catch {
      throwToken();
    }
    const token = new TextDecoder().decode(plaintextBuffer);
    validateToken(token);
    return token;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throwToken();
  }
}
