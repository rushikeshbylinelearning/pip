import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

const PREFIX = "enc:v1:";

function keyFromEnv(): Buffer {
  const raw = process.env.SETTINGS_ENCRYPTION_KEY ?? "";
  if (!raw) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SETTINGS_ENCRYPTION_KEY is required");
    }
    return scryptSync("pip-dev-settings-key", "pip-settings", 32);
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  try {
    const b64 = Buffer.from(raw, "base64");
    if (b64.length === 32) return b64;
  } catch {
    // fall through
  }
  return scryptSync(raw, "pip-settings", 32);
}

export function encryptSecret(plain: string): string {
  if (!plain) return "";
  const key = keyFromEnv();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSecret(stored: string): string {
  if (!stored) return "";
  if (!stored.startsWith(PREFIX)) {
    return stored;
  }
  const payload = stored.slice(PREFIX.length);
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted secret");
  }
  const key = keyFromEnv();
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskSecret(stored: string): { configured: boolean; hint: string } {
  if (!stored) return { configured: false, hint: "" };
  try {
    const plain = decryptSecret(stored);
    if (plain.length < 4) return { configured: true, hint: "••••" };
    return { configured: true, hint: `••••${plain.slice(-4)}` };
  } catch {
    return { configured: true, hint: "••••" };
  }
}
