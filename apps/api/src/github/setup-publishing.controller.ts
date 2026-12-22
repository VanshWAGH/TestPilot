import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { AuthGuard } from "../auth/auth.guard";
import { SetupPublishingService } from "./setup-publishing.service";

@Controller("projects/:projectId/github/setup")
@UseGuards(AuthGuard)
export class SetupPublishingController {
  constructor(private readonly publishing: SetupPublishingService) {}

  @Get("repositories")
  repositories(@Param("projectId", ParseUUIDPipe) projectId: string, @Req() req: any) {
    return this.publishing.repositories(projectId, req.user?.id, req.auth?.githubAccessToken);
  }

  @Post("preview")
  preview(@Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown, @Req() req: any) {
    return this.publishing.preview(projectId, body, req.user?.id, req.auth?.githubAccessToken);
  }

  @Post("status")
  status(@Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown, @Req() req: any) {
    return this.publishing.pullRequestStatus(projectId, body, req.user?.id, req.auth?.githubAccessToken);
  }

  @Post("publish")
  publish(@Param("projectId", ParseUUIDPipe) projectId: string, @Body() body: unknown, @Req() req: any) {
    return this.publishing.publish(projectId, body, req.user?.id, req.auth?.githubAccessToken);
  }
}
