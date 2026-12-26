import { describe, expect, it } from "vitest";
import { extractBrowserChecks } from "./browser-check-manifest";

describe("browser check manifest", () => {
  it("extracts literal selectors, chains and action requirements", () => {
    const checks = extractBrowserChecks('await page.getByRole("textbox", { name: "Email" }).fill("x"); await page.locator("button").nth(1).click();');
    expect(checks).toEqual([
      { method: "getByRole", value: "textbox", options: { name: "Email" }, action: "fill" },
      { method: "locator", value: "button", chain: [{ method: "nth", value: 1 }], action: "click", afterInteraction: true },
    ]);
  });
  it("does not execute or interpret dynamic selector expressions", () => {
    expect(extractBrowserChecks("page.locator(makeSelector());")).toEqual([]);
  });
});
