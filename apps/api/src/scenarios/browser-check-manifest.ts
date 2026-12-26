import * as ts from "typescript";

export interface BrowserLocatorCheck {
  method: string;
  value: string;
  options?: Record<string, string | boolean>;
  chain?: Array<{ method: "first" | "last" | "nth" | "filter"; value?: number | string }>;
  action?: string;
  afterInteraction?: boolean;
}

const methods = new Set(["locator", "getByRole", "getByLabel", "getByPlaceholder", "getByTestId", "getByText", "getByTitle", "getByAltText"]);

/** Extract literal Playwright calls without executing generated source. */
export function extractBrowserChecks(content: string): BrowserLocatorCheck[] {
  const source = ts.createSourceFile("spec.ts", content, ts.ScriptTarget.Latest, true);
  const checks: BrowserLocatorCheck[] = [];
  let interacted = false;
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "page" &&
        methods.has(node.expression.name.text) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
      const options: Record<string, string | boolean> = {};
      const arg = node.arguments[1];
      if (arg && ts.isObjectLiteralExpression(arg)) {
        for (const prop of arg.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          if (!["name", "exact", "checked", "disabled", "selected", "expanded"].includes(prop.name.text)) continue;
          if (ts.isStringLiteralLike(prop.initializer)) options[prop.name.text] = prop.initializer.text;
          else if (prop.initializer.kind === ts.SyntaxKind.TrueKeyword) options[prop.name.text] = true;
          else if (prop.initializer.kind === ts.SyntaxKind.FalseKeyword) options[prop.name.text] = false;
        }
      }
      const check: BrowserLocatorCheck = { method: node.expression.name.text, value: node.arguments[0].text, ...(Object.keys(options).length ? { options } : {}) };
      let current: ts.Node = node;
      while (ts.isPropertyAccessExpression(current.parent) && current.parent.expression === current &&
             ts.isCallExpression(current.parent.parent)) {
        const call = current.parent.parent;
        const method = current.parent.name.text;
        if (method === "first" || method === "last") (check.chain ??= []).push({ method });
        else if (method === "nth" && call.arguments[0] && ts.isNumericLiteral(call.arguments[0]))
          (check.chain ??= []).push({ method, value: Number(call.arguments[0].text) });
        else if (method === "filter" && call.arguments[0] && ts.isObjectLiteralExpression(call.arguments[0])) {
          const prop = call.arguments[0].properties[0];
          if (prop && ts.isPropertyAssignment(prop) && prop.name.getText(source) === "hasText" && ts.isStringLiteralLike(prop.initializer))
            (check.chain ??= []).push({ method, value: prop.initializer.text });
          else break;
        } else { check.action = method; break; }
        current = call;
      }
      if (interacted) check.afterInteraction = true;
      if (check.action && ["click", "fill", "type", "clear", "selectOption", "check", "uncheck", "press", "hover", "tap"].includes(check.action)) interacted = true;
      if (!checks.some(c => JSON.stringify(c) === JSON.stringify(check))) checks.push(check);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return checks;
}
