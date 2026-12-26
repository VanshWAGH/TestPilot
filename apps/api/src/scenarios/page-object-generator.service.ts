import { Injectable, Logger } from "@nestjs/common";
import type { PageModel, PageElementContext } from "@testpilot/shared";
import * as ts from "typescript";

export interface GeneratedPageObject {
  pageId: string;
  className: string;
  filePath: string;
  fileName: string;
  content: string;
  locatorsCount: number;
  methodsCount: number;
}

@Injectable()
export class PageObjectGeneratorService {
  private readonly logger = new Logger(PageObjectGeneratorService.name);

  /**
   * Generates a strongly typed Playwright Page Object class from a Page Model.
   */
  generatePageObject(pageModel: PageModel): GeneratedPageObject {
    const className = this.sanitizeClassName(
      pageModel.page.title || pageModel.page.route || "Default",
    );
    const fileSlug = this.sanitizeFileSlug(
      pageModel.page.route || pageModel.page.title || "default",
    );
    const fileName = `${fileSlug}.page.ts`;
    const filePath = `pages/${fileName}`;

    const locators = this.extractLocators(pageModel.elements);
    const code = this.buildPageObjectClass(
      className,
      pageModel.page.route,
      locators,
    );

    // Verify TypeScript compilation
    this.verifyTypeScript(code, filePath);

    this.logger.debug(
      `Generated Page Object ${className} (${filePath}) with ${locators.length} locators`,
    );

    return {
      pageId: pageModel.page.id,
      className,
      filePath,
      fileName,
      content: code,
      locatorsCount: locators.length,
      methodsCount: 3 + (locators.some((l) => l.isInput) ? 1 : 0),
    };
  }

  // ─── Extraction & Code Synthesis ─────────────────────────────────────────────

  private extractLocators(elements: PageElementContext[]): Array<{
    propName: string;
    description: string;
    locatorExpr: string;
    isInput: boolean;
    isButton: boolean;
  }> {
    const usedNames = new Set<string>(["page", "path", "constructor", "goto", "expectLoaded", "waitForElement", "fillField"]);
    const result: Array<{
      propName: string;
      description: string;
      locatorExpr: string;
      isInput: boolean;
      isButton: boolean;
    }> = [];

    // Prioritize meaningful interactive elements (inputs, buttons, links, selects)
    const interactive = elements.filter(
      (el) =>
        el.testId ||
        el.accessibleName ||
        ["button", "input", "select", "a", "textarea"].includes(el.elementTag),
    );

    for (const el of interactive.slice(0, 30)) {
      const rawName =
        el.testId ||
        el.accessibleName ||
        (el.textContent && el.textContent.length < 30 ? el.textContent : "") ||
        `${el.elementTag}_${el.id.slice(0, 4)}`;

      let propName = this.toCamelCase(rawName);

      // Suffix tag if not already apparent
      const isInput =
        el.elementTag === "input" ||
        el.elementTag === "textarea" ||
        el.elementRole === "textbox";
      const isButton =
        el.elementTag === "button" || el.elementRole === "button";

      if (isInput && !propName.toLowerCase().endsWith("input")) {
        propName += "Input";
      } else if (isButton && !propName.toLowerCase().endsWith("button") && !propName.toLowerCase().endsWith("btn")) {
        propName += "Button";
      }

      // Ensure uniqueness
      let finalPropName = propName;
      let counter = 1;
      while (usedNames.has(finalPropName)) {
        finalPropName = `${propName}_${counter++}`;
      }
      usedNames.add(finalPropName);

      // Best locator expression
      let locatorExpr: string;
      if (el.testId) {
        const id = JSON.stringify(el.testId);
        const selector = ["data-testid", "data-test", "data-qa", "data-cy", "id"].map(attr => "[" + attr + "=" + id + "]").join(", ");
        locatorExpr = `page.locator(${JSON.stringify(selector)})`;
      } else if (el.elementRole && el.accessibleName) {
        const role = el.elementRole === "a" ? "link" : el.elementRole;
        locatorExpr = `page.getByRole(${JSON.stringify(role)} as any, { name: ${JSON.stringify(el.accessibleName)} })`;
      } else if (el.primaryLocator) {
        locatorExpr = `page.locator(${JSON.stringify(el.primaryLocator)})`;
      } else {
        locatorExpr = `page.locator(${JSON.stringify(el.domPath)})`;
      }

      result.push({
        propName: finalPropName,
        description: el.accessibleName || el.textContent || el.primaryLocator,
        locatorExpr,
        isInput,
        isButton,
      });
    }

    return result;
  }

  private buildPageObjectClass(
    className: string,
    route: string,
    locators: Array<{
      propName: string;
      description: string;
      locatorExpr: string;
      isInput: boolean;
      isButton: boolean;
    }>,
  ): string {
    const locatorDeclarations = locators
      .map((l) => `  readonly ${l.propName}: Locator;`)
      .join("\n");

    const locatorInitializations = locators
      .map((l) => `    this.${l.propName} = ${l.locatorExpr};`)
      .join("\n");

    const hasInputs = locators.some((l) => l.isInput);

    return `import { type Page, type Locator, expect } from '@playwright/test';

/**
 * Page Object Model for ${className}
 * Encapsulates interactive locators, page actions, and assertions.
 */
export class ${className} {
  readonly page: Page;
  readonly path: string = ${JSON.stringify(route || "/")};

  // --- Locators ---
${locatorDeclarations || "  // No static locators extracted"}

  constructor(page: Page) {
    this.page = page;
${locatorInitializations || "    // No locators initialized"}
  }

  /**
   * Navigates without waiting on every external asset, then waits for the document body.
   */
  async goto() {
    const response = await this.page.goto(this.path, { waitUntil: "commit" });
    await this.page.locator("body").waitFor({ state: "attached" });
    // Report unexpected redirects before attempting page locators.
    if (response) {
      let request = response.request();
      while (request.redirectedFrom()) request = request.redirectedFrom()!;
      const expected = new URL(request.url());
      const actual = new URL(this.page.url());
      if (/(^|\\.)google\\./i.test(actual.hostname) && actual.pathname.startsWith('/sorry/')) {
        throw new Error('Google returned a verification page to this test runner. This is not a sign-in screen. Use an accessible staging target or a permitted runner.');
      }
      const upgrade = expected.hostname === actual.hostname && expected.protocol === 'http:' && actual.protocol === 'https:';
      if ((expected.origin !== actual.origin && !upgrade) || actual.pathname.startsWith('/sorry/')) {
        throw new Error('Target redirected from ' + expected.host + ' to ' + actual.host + '. Check target access and runner network restrictions.');
      }
    }
    await this.expectLoaded();
  }

  /**
   * Asserts that the page route is active and loaded.
   */
  async expectLoaded() {
    await expect(this.page).toHaveURL(new RegExp(${JSON.stringify(this.escapeRegex(route || "/"))}));
  }

  /**
   * Waits for a specific locator to be visible.
   */
  async waitForElement(locator: Locator) {
    await expect(locator).toBeVisible();
  }
${
  hasInputs
    ? `
  /**
   * Fills an input field with the provided value.
   */
  async fillField(locator: Locator, value: string) {
    await locator.fill(value);
  }
`
    : ""
}}
`;
  }

  // ─── Helpers & Utilities ───────────────────────────────────────────────────

  sanitizeClassName(raw: string): string {
    const cleaned = raw
      .replace(/https?:\/\/[^/]+/g, "")
      .replace(/[^\w\s]/g, " ")
      .trim();

    if (!cleaned) return "DefaultPage";

    const camel = cleaned
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join("");

    const identifier = /^\d/.test(camel) ? "Page" + camel : camel;
    return identifier.endsWith("Page") ? identifier : `${identifier}Page`;
  }

  sanitizeFileSlug(raw: string): string {
    let cleaned = raw
      .replace(/https?:\/\/[^/]+/g, "")
      .replace(/\.html?$/i, "")
      .replace(/[^\w-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase();

    return cleaned || "default";
  }

  private toCamelCase(str: string): string {
    const words = str
      .replace(/[^a-zA-Z0-9]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    if (words.length === 0) return "element";

    const name = words[0].toLowerCase() + words.slice(1)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join("");
    return /^\d/.test(name) ? "element" + name : name;
  }

  private escapeQuotes(str: string): string {
    return (str || "").replace(/'/g, "\\'");
  }

  private escapeRegex(str: string): string {
    return (str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /**
   * Verifies TypeScript syntax and emits diagnostics.
   */
  verifyTypeScript(code: string, fileName = "temp.ts"): { isValid: boolean; errors: string[] } {
    const result = ts.transpileModule(code, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        strict: false,
      },
      fileName,
      reportDiagnostics: true,
    });

    const errors: string[] = [];
    if (result.diagnostics && result.diagnostics.length > 0) {
      for (const diag of result.diagnostics) {
        if (diag.category === ts.DiagnosticCategory.Error) {
          const msg = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
          errors.push(msg);
        }
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }
}
