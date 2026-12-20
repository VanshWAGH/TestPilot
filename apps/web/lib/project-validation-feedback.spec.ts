import { describe, expect, it } from "vitest";
import { projectFieldStep, projectValidationIssues } from "../components/projects/wizard/validation-feedback";

describe("project validation feedback", () => {
  it("reads field errors returned by the web route", () => {
    expect(projectValidationIssues({ error: "Validation failed", details: { fieldErrors: { githubTestRepo: ["Must be formatted as owner/repo"] } } }))
      .toEqual([{ field: "githubTestRepo", message: "Must be formatted as owner/repo" }]);
  });

  it("reads errors returned by the API and locates their setup steps", () => {
    const issues = projectValidationIssues({ message: "Validation failed", errors: [{ field: "baseUrl", message: "Invalid URL" }] });
    expect(issues).toEqual([{ field: "baseUrl", message: "Invalid URL" }]);
    expect(projectFieldStep(issues[0].field)).toBe(0);
    expect(projectFieldStep("githubDefectRepo")).toBe(1);
    expect(projectFieldStep("testTypes.0")).toBe(2);
    expect(projectFieldStep("unknown")).toBeNull();
  });

  it("ignores unexpected response shapes", () => {
    expect(projectValidationIssues(null)).toEqual([]);
    expect(projectValidationIssues({ errors: [null, "bad"], details: "bad" })).toEqual([]);
  });
});
