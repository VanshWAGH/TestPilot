import { describe, it, expect, vi, beforeEach } from "vitest";
import { AuthGuard } from "./auth.guard";
import { Reflector } from "@nestjs/core";
import { GitHubAuthService } from "./github-auth.service";
import { ExecutionContext, UnauthorizedException } from "@nestjs/common";

describe("AuthGuard", () => {
  let guard: AuthGuard;
  let mockReflector: Partial<Reflector>;
  let mockAuthService: Partial<GitHubAuthService>;

  beforeEach(() => {
    mockReflector = {
      getAllAndOverride: vi.fn(),
    };
    mockAuthService = {
      verifyToken: vi.fn(),
      syncUserWithDatabase: vi.fn(),
    };
    guard = new AuthGuard(
      mockReflector as Reflector,
      mockAuthService as GitHubAuthService,
      { authorize: vi.fn().mockResolvedValue(undefined) } as any,
    );
  });

  const createMockContext = (authHeader?: string): ExecutionContext => {
    const request: any = {
      headers: authHeader ? { authorization: authHeader } : {},
    };
    return {
      getHandler: vi.fn(),
      getClass: vi.fn(),
      switchToHttp: vi.fn().mockReturnValue({
        getRequest: vi.fn().mockReturnValue(request),
      }),
    } as unknown as ExecutionContext;
  };

  it("should allow access if route is marked public", async () => {
    mockReflector.getAllAndOverride = vi.fn().mockReturnValue(true);
    const context = createMockContext();

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
  });

  it("should throw UnauthorizedException if authorization header is missing", async () => {
    mockReflector.getAllAndOverride = vi.fn().mockReturnValue(false);
    const context = createMockContext(undefined);

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it("should throw UnauthorizedException if header format is not Bearer", async () => {
    mockReflector.getAllAndOverride = vi.fn().mockReturnValue(false);
    const context = createMockContext("Basic user:pass");

    await expect(guard.canActivate(context)).rejects.toThrow(
      "Invalid Authorization header format. Expected 'Bearer <token>'",
    );
  });

  it("should attach auth payload and user to request on valid token", async () => {
    mockReflector.getAllAndOverride = vi.fn().mockReturnValue(false);
    const context = createMockContext("Bearer valid_jwt_token");
    const request = context.switchToHttp().getRequest();

    mockAuthService.verifyToken = vi.fn().mockResolvedValue({
      sub: "github_12345",
      email: "user@example.com",
      name: "Octocat",
    });
    mockAuthService.syncUserWithDatabase = vi.fn().mockResolvedValue({
      id: "db_user_123",
      email: "user@example.com",
    });

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(request.auth).toEqual({
      sub: "github_12345",
      email: "user@example.com",
      name: "Octocat",
    });
    expect(request.user).toEqual({
      id: "db_user_123",
      email: "user@example.com",
    });
  });

  it("should sign and verify HS256 JWT tokens cleanly", async () => {
    process.env.AUTH_SECRET = "unit-test-secret-key-32-chars-min";
    const service = new GitHubAuthService({} as any);
    const token = service.signToken({
      sub: "github_99",
      login: "octocat",
      email: "octocat@github.com",
      name: "The Octocat",
    });

    const verified = await service.verifyToken(token);
    expect(verified.sub).toBe("github_99");
    expect(verified.login).toBe("octocat");
    expect(verified.email).toBe("octocat@github.com");

    await expect(service.verifyToken(`${token}tampered`)).rejects.toThrow();
  });
});
