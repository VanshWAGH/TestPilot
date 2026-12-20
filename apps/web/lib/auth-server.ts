import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  SessionUser,
  verifySessionToken,
} from "./auth";

export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return null;
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export async function getAuthToken(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      const verified = await verifySessionToken(token);
      if (verified) return token;
    }
  } catch {
    // Cookie store unavailable
  }

  if (process.env.NODE_ENV !== "production") {
    return "dev_token";
  }
  return null;
}
