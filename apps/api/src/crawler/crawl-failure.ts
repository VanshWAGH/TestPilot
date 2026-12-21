/** Keep deployment details in server logs while returning a stable UI code. */
export function crawlFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error || "");
  if (/browserType\.launch|chromium|playwright/i.test(message) &&
      /executable doesn't exist|executable.*not found|missing.*dependencies|host system is missing/i.test(message)) {
    return "CRAWL_BROWSER_UNAVAILABLE";
  }
  return message || "Crawl job failed";
}
