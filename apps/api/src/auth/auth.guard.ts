import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { IS_PUBLIC_KEY } from "./public.decorator";
import { ProjectAccessService } from "./project-access.service";
import { GitHubAuthService } from "./github-auth.service";

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: GitHubAuthService,
    private readonly projectAccess: ProjectAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader) {
      if (
        process.env.NODE_ENV === "development" &&
        process.env.SKIP_AUTH === "true"
      ) {
        const dbUser = await this.authService.syncUserWithDatabase(
          "user_demo_development",
        );
        request.auth = { sub: "user_demo_development" };
        request.user = dbUser;
        await this.projectAccess.authorize(request, dbUser);
        return true;
      }
      throw new UnauthorizedException("Missing Authorization header");
    }

    const [bearer, token] = authHeader.split(" ");
    if (bearer !== "Bearer" || !token) {
      throw new UnauthorizedException(
        "Invalid Authorization header format. Expected 'Bearer <token>'",
      );
    }

    // Support dev bypass in development
    if (
      process.env.NODE_ENV !== "production" &&
      (token === "dev_token" || token === "demo")
    ) {
      const dbUser = await this.authService.syncUserWithDatabase(
        "user_demo_development",
      );
      request.auth = { sub: "user_demo_development" };
      request.user = dbUser;
      await this.projectAccess.authorize(request, dbUser);
      return true;
    }

    try {
      const payload = await this.authService.verifyToken(token);
      if (!payload || !payload.sub || payload.purpose) {
        throw new UnauthorizedException(
          "Invalid token payload: missing sub claim",
        );
      }

      const dbUser = await this.authService.syncUserWithDatabase(payload.sub, {
        email: payload.email,
        name: payload.name,
        avatarUrl: payload.avatarUrl,
        login: payload.login,
      });

      request.auth = payload;
      request.user = dbUser;
    } catch (error) {
      throw new UnauthorizedException(
        error instanceof Error ? error.message : "Authentication failed",
      );
    }
    await this.projectAccess.authorize(request, request.user);
    return true;
  }
}
