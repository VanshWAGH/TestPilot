import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  UseGuards,
  BadRequestException,
} from "@nestjs/common";
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from "@nestjs/swagger";
import { CurrentUser } from "../auth/current-user.decorator";
import { ProjectAccessService } from "../auth/project-access.service";
import { StorageService } from "./storage.service";
import { AuthGuard } from "../auth/auth.guard";
import { Public } from "../auth/public.decorator";

class PresignedDownloadDto {
  path!: string;
  expiresInSeconds?: number;
  bucket?: string;
}

class PresignedUploadDto {
  path!: string;
  bucket?: string;
}

@ApiTags("Storage")
@Controller("storage")
@UseGuards(AuthGuard)
export class StorageController {
  constructor(
    private readonly storageService: StorageService,
    private readonly projectAccess: ProjectAccessService,
  ) {}

  private async authorizePath(path: string, bucket: string | undefined, user: any) {
    const match = typeof path === "string" && /^projects\/([a-zA-Z0-9-]+)\/(.+)$/.exec(path);
    if (!match || path.split("/").some(part => !part || part === "." || part === "..") ||
        path.includes("\\") || bucket !== undefined) {
      throw new BadRequestException("Use a project artifact path and the default bucket");
    }
    await this.projectAccess.authorize({ params: { projectId: match[1] } }, user);
  }

  @Public()
  @Get("status")
  @ApiOperation({ summary: "Get storage provider status" })
  @ApiResponse({ status: 200, description: "Storage service status" })
  getStatus() {
    return {
      provider: this.storageService.isFallbackMode() ? "local_fallback" : "supabase",
      defaultBucket: process.env.SUPABASE_STORAGE_BUCKET || "testpilot-artifacts",
      isFreeTier: true,
    };
  }

  @ApiBearerAuth()
  @Post("presigned-download-url")
  @ApiOperation({ summary: "Get presigned download URL for an artifact" })
  async getPresignedDownloadUrl(@Body() body: PresignedDownloadDto, @CurrentUser() user: any) {
    await this.authorizePath(body.path, body.bucket, user);
    if (body.expiresInSeconds !== undefined && (!Number.isInteger(body.expiresInSeconds) || body.expiresInSeconds < 1 || body.expiresInSeconds > 3600)) {
      throw new BadRequestException("Expiry must be between 1 and 3600 seconds");
    }
    return this.storageService.getPresignedDownloadUrl(
      body.path,
      body.expiresInSeconds,
      body.bucket
    );
  }

  @ApiBearerAuth()
  @Post("presigned-upload-url")
  @ApiOperation({ summary: "Get presigned upload URL for direct artifact upload" })
  async getPresignedUploadUrl(@Body() body: PresignedUploadDto, @CurrentUser() user: any) {
    await this.authorizePath(body.path, body.bucket, user);
    return this.storageService.getPresignedUploadUrl(body.path, body.bucket);
  }
}
