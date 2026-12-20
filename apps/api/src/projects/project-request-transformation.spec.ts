import { ValidationPipe } from "@nestjs/common";
import { CreateProjectSchema } from "@testpilot/shared";
import { describe, expect, it } from "vitest";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";

describe("project request transformation", () => {
  it("preserves project fields for the shared schema", async () => {
    const input = {
      name: "Storefront",
      baseUrl: "https://testautomationpractice.blogspot.com/",
      githubTestRepo: "VanshWAGH-CS/TestingApp",
      githubDefectRepo: "VanshWAGH-CS/TestingApp-def",
    };
    const metadata = { type: "body" as const, metatype: Object };
    const transformed = await new ValidationPipe({ whitelist: true, transform: true }).transform(input, metadata);
    const parsed = new ZodValidationPipe(CreateProjectSchema).transform(transformed, metadata);
    expect(parsed).toMatchObject(input);
  });

  it("still reports missing required fields", async () => {
    const metadata = { type: "body" as const, metatype: Object };
    const transformed = await new ValidationPipe({ whitelist: true, transform: true }).transform({}, metadata);
    expect(() => new ZodValidationPipe(CreateProjectSchema).transform(transformed, metadata)).toThrow();
  });
});
