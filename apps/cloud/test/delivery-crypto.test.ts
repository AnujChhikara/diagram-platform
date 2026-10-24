import { describe, expect, it } from "vitest";

import { base64url } from "../src/crypto.ts";
import { HttpError } from "../src/http.ts";
import type { Env } from "../src/env.ts";
import {
  decryptDeliveryToken,
  encryptDeliveryToken,
  readDeliveryKeyring,
} from "../src/delivery-crypto.ts";

type KeyringEnv = Pick<Env, "DELIVERY_TOKEN_KEYS" | "DELIVERY_TOKEN_KEY_VERSION">;

const CONFIG_ERROR = "Managed public publishing is not configured.";
const TOKEN_ERROR = "Publication URL is unavailable. Reissue it.";

function envOf(keys: unknown, active: unknown): KeyringEnv {
  return { DELIVERY_TOKEN_KEYS: keys, DELIVERY_TOKEN_KEY_VERSION: active } as unknown as KeyringEnv;
}

function key32(fill: number): string {
  return base64url(new Uint8Array(32).fill(fill));
}

function token32(fill: number): string {
  return base64url(new Uint8Array(32).fill(fill));
}

function makeKeys(count: number): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < count; i += 1) result[String(i + 1)] = key32(i + 1);
  return result;
}

async function expectConfigError(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    throw new Error("expected rejection");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(503);
    expect((error as HttpError).message).toBe(CONFIG_ERROR);
  }
}

async function expectTokenError(run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
    throw new Error("expected rejection");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(503);
    expect((error as HttpError).message).toBe(TOKEN_ERROR);
  }
}

describe("delivery crypto keyring configuration", () => {
  it("rejects an absent keyring", async () => {
    await expectConfigError(() => readDeliveryKeyring({} as KeyringEnv));
  });

  it("rejects empty keys or active version", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf("", "1")));
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "")));
  });

  it("rejects malformed JSON", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf("{", "1")));
  });

  it("rejects arrays instead of objects", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf("[1,2,3]", "1")));
  });

  it("rejects too many keys", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify(makeKeys(9)), "1")));
  });

  it("rejects oversized key material", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf("x".repeat(4097), "1")));
  });

  it("rejects unknown or noncanonical versions", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "0": key32(1) }), "0")));
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "01": key32(1) }), "01")));
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "1000": key32(1) }), "1000")));
  });

  it("rejects bad padding, noncanonical encoding, and wrong key length", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "1": `${key32(1)}=` }), "1")));
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "1": `${key32(1).slice(0, 42)}+` }), "1")));
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1).slice(0, 42) }), "1")));
  });

  it("rejects an active version that is not present", async () => {
    await expectConfigError(() => readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "2")));
  });

  it("imports a valid keyring with nonextractable AES-GCM keys", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1), "2": key32(2) }), "2"));
    expect(keyring.activeVersion).toBe(2);
    expect(keyring.keys.size).toBe(2);
    const key = keyring.keys.get(1)!;
    expect(key.extractable).toBe(false);
    expect(key.type).toBe("secret");
    expect(key.usages).toEqual(["encrypt", "decrypt"]);
    expect((key.algorithm as AesKeyAlgorithm).name).toBe("AES-GCM");
    expect((key.algorithm as AesKeyAlgorithm).length).toBe(256);
  });
});

describe("delivery crypto round trip", () => {
  it("round trips a valid token", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    expect(envelope.version).toBe(1);
    expect(envelope.iv).toHaveLength(16);
    expect(envelope.ciphertext).toHaveLength(79);
    expect(await decryptDeliveryToken(keyring, envelope, context)).toBe(token);
  });

  it("uses a fresh IV and ciphertext for the same plaintext", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const first = await encryptDeliveryToken(keyring, token, context);
    const second = await encryptDeliveryToken(keyring, token, context);
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("does not embed the plaintext token in the envelope", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    expect(JSON.stringify(envelope)).not.toContain(token);
  });
});

describe("delivery crypto tampering and context", () => {
  it("rejects a tampered ciphertext", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    const last = envelope.ciphertext.at(-1)!;
    const replacement = last === "A" ? "B" : "A";
    const tampered = { ...envelope, ciphertext: `${envelope.ciphertext.slice(0, -1)}${replacement}` };
    await expectTokenError(() => decryptDeliveryToken(keyring, tampered, context));
  });

  it("rejects a tampered IV", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    const last = envelope.iv.at(-1)!;
    const replacement = last === "A" ? "B" : "A";
    const tampered = { ...envelope, iv: `${envelope.iv.slice(0, -1)}${replacement}` };
    await expectTokenError(() => decryptDeliveryToken(keyring, tampered, context));
  });

  it("rejects a tampered version", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1), "2": key32(2) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    await expectTokenError(() => decryptDeliveryToken(keyring, { ...envelope, version: 2 }, context));
  });

  it("rejects a changed publication id", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    await expectTokenError(() => decryptDeliveryToken(keyring, envelope, { publicationId: "pub-2", diagramId: "diagram-1" }));
  });

  it("rejects a changed diagram id", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    await expectTokenError(() => decryptDeliveryToken(keyring, envelope, { publicationId: "pub-1", diagramId: "diagram-2" }));
  });

  it("rejects an adversarial delimiter pair in the AAD", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const first = { publicationId: "a,b", diagramId: "c" };
    const second = { publicationId: "a", diagramId: "b,c" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, first);
    await expectTokenError(() => decryptDeliveryToken(keyring, envelope, second));
  });

  it("rejects the wrong key", async () => {
    const firstRing = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const secondRing = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(2) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(firstRing, token, context);
    await expectTokenError(() => decryptDeliveryToken(secondRing, envelope, context));
  });
});

describe("delivery crypto key rotation", () => {
  it("decrypts an old version after the active key rotates", async () => {
    const oldRing = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(oldRing, token, context);
    const rotatedRing = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1), "2": key32(2) }), "2"));
    expect(await decryptDeliveryToken(rotatedRing, envelope, context)).toBe(token);
  });

  it("refuses a removed old key", async () => {
    const oldRing = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(oldRing, token, context);
    const rotatedRing = await readDeliveryKeyring(envOf(JSON.stringify({ "2": key32(2) }), "2"));
    await expectTokenError(() => decryptDeliveryToken(rotatedRing, envelope, context));
  });
});

describe("delivery crypto malformed inputs", () => {
  it("rejects malformed envelopes", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const validIv = (await encryptDeliveryToken(keyring, token32(9), context)).iv;
    const validCipher = (await encryptDeliveryToken(keyring, token32(9), context)).ciphertext;
    await expectTokenError(() => decryptDeliveryToken(keyring, { version: 2, iv: validIv, ciphertext: validCipher } as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, { version: 1, iv: "A".repeat(17), ciphertext: validCipher } as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, { version: 1, iv: validIv, ciphertext: "A".repeat(80) } as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, { version: 1, iv: "+".repeat(16), ciphertext: validCipher } as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, null as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, [] as any, context));
  });

  it("rejects an envelope with an unknown field", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    await expectTokenError(() => decryptDeliveryToken(keyring, { ...envelope, audience: "x" } as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, { ...envelope, source: "x" } as any, context));
    await expectTokenError(() => decryptDeliveryToken(keyring, { ...envelope, url: "x" } as any, context));
  });

  it("rejects invalid tokens and contexts", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    await expectTokenError(() => encryptDeliveryToken(keyring, "short", context));
    await expectTokenError(() => encryptDeliveryToken(keyring, token32(9), { publicationId: "", diagramId: "diagram-1" }));
    await expectTokenError(() => encryptDeliveryToken(keyring, token32(9), { publicationId: "pub-1", diagramId: "x".repeat(129) }));
    await expectTokenError(() => encryptDeliveryToken(keyring, token32(9), { publicationId: "pub\n1", diagramId: "diagram-1" }));
    await expectTokenError(() => decryptDeliveryToken(keyring, { version: 1, iv: "A".repeat(16), ciphertext: "A".repeat(79) } as any, { publicationId: "", diagramId: "diagram-1" }));
  });

  it("does not leak fixture values in errors", async () => {
    const keyring = await readDeliveryKeyring(envOf(JSON.stringify({ "1": key32(1) }), "1"));
    const context = { publicationId: "pub-1", diagramId: "diagram-1" };
    const token = token32(9);
    const envelope = await encryptDeliveryToken(keyring, token, context);
    const tampered = { ...envelope, ciphertext: `${envelope.ciphertext.slice(0, -1)}${envelope.ciphertext.endsWith("A") ? "B" : "A"}` };
    try {
      await decryptDeliveryToken(keyring, tampered, context);
      throw new Error("expected rejection");
    } catch (error) {
      expect(String(error)).not.toContain(token);
      expect(String(error)).not.toContain(key32(1));
      expect(String(error)).not.toContain(envelope.ciphertext);
    }
  });
});
