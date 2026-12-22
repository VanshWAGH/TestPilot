import { describe, expect, it } from "vitest";
import { githubActionsUrl } from "./github-actions-url";

describe("GitHub Actions links", () => {
  it("links to a specific run or the repository Actions page", () => {
    expect(githubActionsUrl("owner/repo", "123")).toBe("https://github.com/owner/repo/actions/runs/123");
    expect(githubActionsUrl("https://github.com/owner/repo.git")).toBe("https://github.com/owner/repo/actions");
  });
  it("rejects invalid repositories and ignores invalid run IDs", () => {
    expect(githubActionsUrl("https://example.com/owner/repo", "123")).toBeNull();
    expect(githubActionsUrl("../repo", "123")).toBeNull();
    expect(githubActionsUrl("owner/repo", "../bad")).toBe("https://github.com/owner/repo/actions");
  });
});
