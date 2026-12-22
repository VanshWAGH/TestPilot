export const SESSION_COOKIE_NAME = "testpilot_session";
export const OAUTH_STATE_COOKIE_NAME = "testpilot_oauth_state";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionUser {
  sub: string;
  githubId: string;
  login: string;
  email: string;
  name: string;
  avatarUrl?: string;
  githubAccessToken?: string;
  iat?: number;
  exp?: number;
}

export function getAuthSecret(): string {
  const raw =
    process.env.AUTH_SECRET ||
    process.env.CREDENTIAL_ENCRYPTION_KEY ||
    (process.env.NODE_ENV !== "production"
      ? "testpilot-dev-auth-secret-change-in-production"
      : "");

  return raw.trim().replace(/^["']|["']$/g, "");
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signSessionToken(
  payload: Omit<SessionUser, "iat" | "exp">,
  ttlSeconds = SESSION_TTL_SECONDS,
): Promise<string> {
  const secret = getAuthSecret();
  if (!secret) {
    throw new Error("AUTH_SECRET (or CREDENTIAL_ENCRYPTION_KEY) is not configured.");
  }

  const now = Math.floor(Date.now() / 1000);
  const fullPayload: SessionUser = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };

  const enc = new TextEncoder();
  const headerB64 = toBase64Url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(fullPayload)));
  const data = `${headerB64}.${payloadB64}`;

  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(data));
  const sigB64 = toBase64Url(new Uint8Array(sig));

  return `${data}.${sigB64}`;
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const secret = getAuthSecret();
    if (!secret) return null;

    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, sigB64] = parts;
    const data = `${headerB64}.${payloadB64}`;

    const key = await importHmacKey(secret);
    const enc = new TextEncoder();
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      enc.encode(data),
    );
    if (!valid) return null;

    const payloadJson = new TextDecoder().decode(fromBase64Url(payloadB64));
    const payload = JSON.parse(payloadJson) as SessionUser;

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) return null;
    if (!payload.sub) return null;

    return payload;
  } catch {
    return null;
  }
}
