import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { GitHubAuthService } from "./github-auth.service";
import { AuthGuard } from "./auth.guard";
import { CurrentUser } from "./current-user.decorator";
import { Public } from "./public.decorator";

@ApiTags("Auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: GitHubAuthService) {}

  @Get("socket-token")
  @UseGuards(AuthGuard)
  async socketToken(@CurrentUser() user: any) {
    return { token: this.authService.signToken({ sub: user.clerkId, purpose: "crawl_socket" }, 120) };
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get current authenticated user and workspaces" })
  @ApiResponse({ status: 200, description: "Current user profile with workspaces" })
  @ApiResponse({ status: 401, description: "Unauthorized" })
  async getMe(@CurrentUser() user: any) {
    return {
      user: {
        id: user.id,
        githubId: user.clerkId,
        email: user.email,
        name: user.name,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt,
      },
      workspaces: user.ownedWorkspaces,
      memberships: user.memberships,
    };
  }

  @Get("status")
  @Public()
  @ApiOperation({ summary: "Public authentication provider status" })
  @ApiResponse({ status: 200, description: "Auth provider configuration status" })
  async getStatus() {
    return {
      provider: "github",
      status: "ready",
      configured: Boolean(
        process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET,
      ),
    };
  }
}
