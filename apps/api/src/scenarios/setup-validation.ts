import { BadRequestException } from "@nestjs/common";
import * as ts from "typescript";
import { posix } from "node:path";
import type { DryRunValidationService } from "./dry-run-validation.service";

export function validateSetupFiles(input: unknown, validator: Pick<DryRunValidationService, "validateVirtualBundle">) {
  if (!Array.isArray(input) || input.length === 0 || input.length > 500) {
    throw new BadRequestException("Provide between 1 and 500 setup files.");
  }
  const paths = new Set<string>();
  const files: Array<{ filePath: string; content: string }> = [];
  let size = 0;
  for (const entry of input) {
    if (!entry || typeof entry.path !== "string" || typeof entry.content !== "string" ||
        !/^[a-zA-Z0-9_.\/-]+$/.test(entry.path) || entry.path.startsWith("/") ||
        entry.path.split("/").some((part: string) => !part || part === "." || part === "..") ||
        paths.has(entry.path)) {
      throw new BadRequestException("Setup files must have unique relative paths.");
    }
    size += Buffer.byteLength(entry.content, "utf8");
    if (size > 1024 * 1024) throw new BadRequestException("Setup files exceed the 1 MB validation limit.");
    paths.add(entry.path);
    files.push({ filePath: entry.path, content: entry.content });
  }
  const result = validator.validateVirtualBundle(files.filter(f => /\.[cm]?tsx?$/.test(f.filePath)));
  const diagnostics = [...result.diagnostics];
  for (const file of files.filter(f => f.filePath.endsWith(".json"))) {
    try { JSON.parse(file.content); }
    catch {
      diagnostics.push({ file: file.filePath, line: 1, column: 1, severity: "error", message: "Invalid JSON.", code: "INVALID_JSON" });
    }
  }
  for (const required of ["package.json", "playwright.config.ts", ".github/workflows/regression.yml"]) {
    if (!paths.has(required)) diagnostics.push({ file: required, line: 1, column: 1, severity: "error", message: "Required setup file is missing.", code: "MISSING_FILE" });
  }
  // Resolve relative imports against the proposed files without executing them.
  for (const file of files.filter(f => /\.[cm]?tsx?$/.test(f.filePath))) {
    const source = ts.createSourceFile(file.filePath, file.content, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) {
        const method = node.expression.name.text;
        const argument = node.arguments[0].text.trim();
        const message = method === "locator" && argument.startsWith("page.")
          ? "Call Playwright locator methods directly; locator() expects a selector."
          : method === "getByRole" && argument === "a"
            ? "Use the ARIA role link for anchor elements."
            : null;
        if (message) {
          const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
          diagnostics.push({ file: file.filePath, line, column: 1, severity: "error",
            message, code: "INVALID_PLAYWRIGHT_LOCATOR" });
        }
      }
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
          node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const specifier = node.moduleSpecifier.text;
        if (specifier.startsWith(".")) {
          const base = posix.normalize(posix.join(posix.dirname(file.filePath), specifier));
          const withoutJs = base.replace(/\.[cm]?js$/, "");
          const candidates = [base, base + ".ts", base + ".tsx", base + ".json",
            withoutJs + ".ts", withoutJs + ".tsx", base + "/index.ts", base + "/index.tsx"];
          if (!candidates.some(candidate => paths.has(candidate))) {
            const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
            diagnostics.push({ file: file.filePath, line, column: 1, severity: "error",
              message: "Missing imported file: " + specifier, code: "MISSING_IMPORT" });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const errorCount = diagnostics.filter(d => d.severity === "error").length;
  const warningCount = diagnostics.filter(d => d.severity === "warning").length;
  return {
    ...result, diagnostics, errorCount, warningCount,
    isValid: errorCount === 0 && result.totalTests > 0,
    summary: errorCount ? `Static validation found ${errorCount} error(s).` :
      result.totalTests ? `Static validation found ${result.totalTests} test(s).` : "No tests were found in the proposed files.",
  };
}
