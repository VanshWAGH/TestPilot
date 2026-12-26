import { Injectable, Logger } from "@nestjs/common";
import * as crypto from "crypto";
import { PrismaService } from "../prisma/prisma.service";

export interface AuthTokenPayload {
  sub: string;
  githubId?: string;
  login?: string;
  email?: string;
  name?: string;
  avatarUrl?: string;
  githubAccessToken?: string;
  purpose?: "crawl_socket";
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

@Injectable()
export class GitHubAuthService {
  private readonly logger = new Logger(GitHubAuthService.name);

  constructor(private readonly prisma: PrismaService) {
    if (!getAuthSecret()) {
      this.logger.warn(
        "AUTH_SECRET (or CREDENTIAL_ENCRYPTION_KEY) is not set. JWT verification will fail in production.",
      );
    } else {
      this.logger.log("GitHub OAuth JWT verifier initialized");
    }
  }

  /**
   * Signs an HS256 JWT token for a GitHub-authenticated user.
   */
  signToken(
    payload: Omit<AuthTokenPayload, "iat" | "exp">,
    ttlSeconds = 60 * 60 * 24 * 7,
  ): string {
    const secret = getAuthSecret();
    if (!secret) {
      throw new Error("AUTH_SECRET is not configured on the server");
    }

    const now = Math.floor(Date.now() / 1000);
    const fullPayload: AuthTokenPayload = {
      ...payload,
      iat: now,
      exp: now + ttlSeconds,
    };

    const headerB64 = Buffer.from(
      JSON.stringify({ alg: "HS256", typ: "JWT" }),
    ).toString("base64url");
    const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString(
      "base64url",
    );
    const data = `${headerB64}.${payloadB64}`;
    const signature = crypto
      .createHmac("sha256", secret)
      .update(data)
      .digest("base64url");

    return `${data}.${signature}`;
  }

  /**
   * Verifies an HS256 JWT token issued by TestPilot's GitHub OAuth flow.
   */
  async verifyToken(token: string): Promise<AuthTokenPayload> {
    const secret = getAuthSecret();
    if (!secret) {
      throw new Error("AUTH_SECRET is not configured on the server");
    }

    const parts = token.split(".");
    if (parts.length !== 3) {
      throw new Error("Invalid session token format");
    }

    const [headerB64, payloadB64, signatureB64] = parts;
    const data = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(data)
      .digest();
    const actualSig = Buffer.from(signatureB64, "base64url");

    if (
      expectedSig.length !== actualSig.length ||
      !crypto.timingSafeEqual(expectedSig, actualSig)
    ) {
      throw new Error("Invalid session token signature");
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as AuthTokenPayload;

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      throw new Error("Session token expired");
    }

    if (!payload.sub) {
      throw new Error("Invalid token payload: missing sub claim");
    }

    return payload;
  }

  /**
   * Finds or creates the User and default Workspace for a GitHub-authenticated identity.
   */
  async syncUserWithDatabase(
    externalUserId: string,
    profile?: {
      email?: string;
      name?: string;
      avatarUrl?: string;
      login?: string;
    },
  ) {
    let user = await this.prisma.user.findUnique({
      where: { clerkId: externalUserId },
      include: {
        ownedWorkspaces: true,
        memberships: {
          include: { workspace: true },
        },
      },
    });

    if (user) {
      return user;
    }

    const email =
      profile?.email || `${externalUserId}@users.noreply.github.com`;
    const displayName =
      profile?.name ||
      profile?.login ||
      email.split("@")[0] ||
      "TestPilot User";
    const slugSuffix = externalUserId
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(-8)
      .toLowerCase();
    const defaultSlug = `workspace-${slugSuffix || Date.now().toString(36)}`;

    user = await this.prisma.user.create({
      data: {
        clerkId: externalUserId,
        email,
        name: displayName,
        avatarUrl: profile?.avatarUrl,
        ownedWorkspaces: {
          create: {
            name: `${displayName}'s Workspace`,
            slug: defaultSlug,
          },
        },
      },
      include: {
        ownedWorkspaces: true,
        memberships: {
          include: { workspace: true },
        },
      },
    });

    if (user.ownedWorkspaces.length > 0) {
      await this.prisma.workspaceMember.create({
        data: {
          workspaceId: user.ownedWorkspaces[0].id,
          userId: user.id,
          role: "owner",
        },
      });
    }

    return user;
  }
}
