export type ProjectValidationIssue = { field: string; message: string };

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

export function projectValidationIssues(value: unknown): ProjectValidationIssue[] {
  const body = record(value);
  if (!body) return [];
  const issues: ProjectValidationIssue[] = [];
  if (Array.isArray(body.errors)) {
    for (const entry of body.errors) {
      const issue = record(entry);
      if (typeof issue?.field === "string" && typeof issue.message === "string") {
        issues.push({ field: issue.field, message: issue.message });
      }
    }
  }
  const fields = record(record(body.details)?.fieldErrors);
  if (fields) {
    for (const [field, messages] of Object.entries(fields)) {
      if (Array.isArray(messages)) {
        for (const message of messages) {
          if (typeof message === "string") issues.push({ field, message });
        }
      }
    }
  }
  return issues;
}

export function projectFieldStep(field: string): number | null {
  const root = field.split(".")[0];
  if (["name", "baseUrl", "defaultEnvironment", "credentials"].includes(root)) return 0;
  if (["githubTestRepo", "githubDefectRepo"].includes(root)) return 1;
  if (["crawlDepth", "maxPages", "testTypes", "autoHealMode"].includes(root)) return 2;
  return null;
}
