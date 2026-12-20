import { Global, Module } from "@nestjs/common";
import { GitHubAuthService } from "./github-auth.service";
import { AuthGuard } from "./auth.guard";
import { AuthController } from "./auth.controller";
import { PrismaModule } from "../prisma/prisma.module";

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [AuthController],
  providers: [GitHubAuthService, AuthGuard],
  exports: [GitHubAuthService, AuthGuard],
})
export class AuthModule {}
