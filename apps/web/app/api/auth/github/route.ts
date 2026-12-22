import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { OAUTH_STATE_COOKIE_NAME } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  if (!clientId) {
    const url = new URL("/sign-in", req.url);
    url.searchParams.set("error", "github_oauth_not_configured");
    return NextResponse.redirect(url);
  }

  const origin =
    process.env.APP_BASE_URL?.trim().replace(/\/+$/, "") ||
    req.nextUrl.origin;
  const redirectUri = `${origin}/api/auth/github/callback`;
  const state = crypto.randomBytes(24).toString("hex");

  const githubAuthUrl = new URL("https://github.com/login/oauth/authorize");
  githubAuthUrl.searchParams.set("client_id", clientId);
  githubAuthUrl.searchParams.set("redirect_uri", redirectUri);
  githubAuthUrl.searchParams.set("scope", "read:user user:email repo workflow");
  githubAuthUrl.searchParams.set("state", state);

  const response = NextResponse.redirect(githubAuthUrl.toString());
  response.cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10, // 10 minutes
  });

  return response;
}
