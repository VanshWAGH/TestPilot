import { Global, Module } from "@nestjs/common";
import { GitHubAuthService } from "./github-auth.service";
import { ProjectAccessService } from "./project-access.service";
import { AuthGuard } from "./auth.guard";
import { AuthController } from "./auth.controller";
import { PrismaModule } from "../prisma/prisma.module";

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [GitHubAuthService, AuthGuard, ProjectAccessService],
  exports: [GitHubAuthService, AuthGuard, ProjectAccessService],
})
export class AuthModule {}
