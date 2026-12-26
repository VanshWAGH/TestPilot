import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsOptional,
  IsString,
  IsArray,
  IsIn,
} from "class-validator";

export class TriggerRunDto {
  @ApiPropertyOptional({
    description: "Target environment ID. Uses project default if omitted.",
  })
  @IsOptional()
  @IsString()
  environmentId?: string;

  @ApiPropertyOptional({
    description: "Playwright grep tag filter, e.g. '@smoke' or '@login'. Runs all tests if omitted.",
  })
  @IsOptional()
  @IsString()
  testTags?: string;

  @ApiPropertyOptional({
    description: "Specific scenario IDs to run. Runs all approved scenarios if omitted.",
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  scenarioIds?: string[];

  @ApiPropertyOptional({
    description: "Browser to run against. Defaults to chromium.",
    enum: ["chromium", "firefox", "webkit", "all"],
    default: "chromium",
  })
  @IsOptional()
  @IsIn(["chromium", "firefox", "webkit", "all"])
  browser?: string;

  @ApiPropertyOptional({ description: "Workflow runner. Self-hosted requires a registered GitHub Actions runner on the repository.", enum: ["github-hosted", "self-hosted"], default: "github-hosted" })
  @IsOptional()
  @IsIn(["github-hosted", "self-hosted"])
  runner?: string;

  @ApiPropertyOptional({
    description: "Specific Git branch or ref to dispatch regression workflow on.",
    example: "heal/DEF-104-update-locator",
  })
  @IsOptional()
  @IsString()
  branch?: string;

  @ApiPropertyOptional({
    description: "How the run was triggered.",
    enum: ["manual", "schedule", "webhook", "healing_ci"],
    default: "manual",
  })
  @IsOptional()
  @IsIn(["manual", "schedule", "webhook", "healing_ci"])
  triggerType?: string;
}

