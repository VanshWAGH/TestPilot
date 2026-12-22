import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  const origin =
    process.env.APP_BASE_URL?.trim().replace(/\/+$/, "") ||
    req.nextUrl.origin;

  const failRedirect = (reason: string) => {
    const url = new URL("/sign-in", origin);
    url.searchParams.set("error", reason);
    return NextResponse.redirect(url);
  };

  if (error || !code) {
    return failRedirect(error || "missing_oauth_code");
  }

  const storedState = req.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;
  if (!storedState || !state || storedState !== state) {
    return failRedirect("invalid_oauth_state");
  }

  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    return failRedirect("github_oauth_not_configured");
  }

  try {
    // 1. Exchange authorization code for GitHub access token
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: `${origin}/api/auth/github/callback`,
      }),
    });

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      return failRedirect(tokenData.error || "token_exchange_failed");
    }

    const ghHeaders = {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "TestPilot-Platform",
    };

    // 2. Fetch GitHub user profile
    const userRes = await fetch("https://api.github.com/user", {
      headers: ghHeaders,
    });
    if (!userRes.ok) {
      return failRedirect("github_user_fetch_failed");
    }
    const ghUser = (await userRes.json()) as {
      id: number;
      login: string;
      name?: string | null;
      email?: string | null;
      avatar_url?: string | null;
    };

    // 3. Fetch primary verified email if hidden on profile
    let primaryEmail = ghUser.email || "";
    if (!primaryEmail) {
      const emailsRes = await fetch("https://api.github.com/user/emails", {
        headers: ghHeaders,
      });
      if (emailsRes.ok) {
        const emails = (await emailsRes.json()) as Array<{
          email: string;
          primary: boolean;
          verified: boolean;
        }>;
        const primary =
          emails.find((e) => e.primary && e.verified) ||
          emails.find((e) => e.verified) ||
          emails[0];
        primaryEmail = primary?.email || "";
      }
    }

    if (!primaryEmail) {
      primaryEmail = `${ghUser.login}@users.noreply.github.com`;
    }

    // 4. Sign TestPilot stateless HS256 session JWT
    const jwt = await signSessionToken({
      sub: `github_${ghUser.id}`,
      githubId: String(ghUser.id),
      login: ghUser.login,
      email: primaryEmail,
      name: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url || undefined,
      githubAccessToken: tokenData.access_token,
    });

    const response = NextResponse.redirect(new URL("/", origin));
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    response.cookies.set(SESSION_COOKIE_NAME, jwt, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });

    return response;
  } catch {
    return failRedirect("github_oauth_error");
  }
}
